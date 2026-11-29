-- pgTAP-Test für SEPA-Lastschriftmandate (Migration 20261130170000).
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(20);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-000000000da1', 'plattform@sepa.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000da2', 'admin@sepa.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000da3', 'fremd@sepa.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000da4', 'buchhaltung@sepa.test', 'authenticated', 'authenticated');
update profiles set full_name = 'Anna Admin' where id = '00000000-0000-0000-0000-000000000da2';

insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000da1');
insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000da90', 'Lastschrift GmbH'),
  ('00000000-0000-0000-0000-00000000da91', 'Andere GmbH');
insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-000000000da2', '00000000-0000-0000-0000-00000000da90'),
  ('00000000-0000-0000-0000-000000000da3', '00000000-0000-0000-0000-00000000da91');
insert into company_bookkeepers (user_id, company_id)
values ('00000000-0000-0000-0000-000000000da4', '00000000-0000-0000-0000-00000000da90');

delete from platform_invoice_issuer;
insert into platform_invoice_issuer (name, business_name, street, house_number, postal_code, city, tax_number)
values ('Jana Test', 'class-y', 'Weg', '2', '48149', 'Münster', '337/5000/1234');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create function pg_temp.grant_as_admin(p_iban text default 'DE89370400440532013000') returns company_sepa_mandates
language sql as $$
  select * from grant_sepa_mandate('00000000-0000-0000-0000-00000000da90', 'Lastschrift GmbH', p_iban, 'cobadeffxxx', 'Mandatstext');
$$;

-- ── Rechte ──
select ok(not has_function_privilege('anon', 'public.grant_sepa_mandate(uuid, text, text, text, text)', 'execute'),
  'anon darf kein Mandat erteilen');
select ok(not has_function_privilege('authenticated', 'public.platform_invoice_add_sepa_payment()', 'execute'),
  'Trigger-Funktion ist nicht direkt aufrufbar');

-- ── Ohne Gläubiger-ID nicht verfügbar ──
select pg_temp.login('00000000-0000-0000-0000-000000000da2');
select is(get_sepa_creditor('00000000-0000-0000-0000-00000000da90'), null, 'ohne Gläubiger-ID kein Gläubiger');
select throws_ok($$ select pg_temp.grant_as_admin() $$, 'P0001', 'sepa_not_available',
  'ohne Gläubiger-ID kein Mandat');
reset role;

select throws_ok($$ update platform_invoice_issuer set creditor_id = 'keine-id' $$, '23514', null,
  'Gläubiger-ID wird geprüft');
update platform_invoice_issuer set creditor_id = 'DE98ZZZ09999999999';

-- ── Erteilen ──
select pg_temp.login('00000000-0000-0000-0000-000000000da2');
select is(get_sepa_creditor('00000000-0000-0000-0000-00000000da90')->>'name', 'class-y, Inh. Jana Test',
  'Gläubigername für den Mandatstext');
select throws_ok($$ select pg_temp.grant_as_admin('DE00 1234') $$, 'P0001', 'iban_invalid', 'ungültige IBAN abgelehnt');
select matches((pg_temp.grant_as_admin()).reference, '^CY-00000000-01$', 'Referenz aus Präfix, Company und Nummer');
select is((select bic from company_sepa_mandates where revoked_at is null), 'COBADEFFXXX', 'BIC normalisiert');
select is((select signer_name from company_sepa_mandates where revoked_at is null), 'Anna Admin', 'Unterzeichner gespeichert');
select is((pg_temp.grant_as_admin('DE02120300000000202051')).reference, 'CY-00000000-02', 'neues Mandat bekommt neue Nummer');
select is((select count(*)::int from company_sepa_mandates where revoked_at is null), 1, 'nur ein aktives Mandat je Company');
select throws_ok($$ insert into company_sepa_mandates (company_id, reference, account_holder, iban, creditor_name, creditor_id, consent_text)
  values ('00000000-0000-0000-0000-00000000da90', 'X-1', 'X', 'DE89370400440532013000', 'X', 'X', 'X') $$,
  '42501', null, 'kein direktes Schreiben in die Tabelle');
reset role;

-- ── Andere Rollen ──
select pg_temp.login('00000000-0000-0000-0000-000000000da3');
select throws_ok($$ select pg_temp.grant_as_admin() $$, 'P0001', 'not_authorized', 'fremder Admin darf nicht erteilen');
select is((select count(*)::int from company_sepa_mandates), 0, 'fremder Admin sieht keine Mandate');
reset role;

select pg_temp.login('00000000-0000-0000-0000-000000000da4');
select throws_ok($$ select pg_temp.grant_as_admin() $$, 'P0001', 'not_authorized', 'Buchhaltung darf nicht erteilen');
select is((select count(*)::int from company_sepa_mandates where revoked_at is null), 1, 'Buchhaltung sieht das Mandat');
reset role;

-- ── Lastschrift-Hinweis auf neuen Rechnungen ──
insert into platform_invoices (company_id, number, period_month, issue_date, due_date, net, total, snapshot)
values ('00000000-0000-0000-0000-00000000da90', 'SEPA-TEST-1', '2026-10-01', '2026-11-02', '2026-11-16', 29, 29, '{}');
select is(
  (select snapshot->'payment'->>'mandate_reference' || ' ' || (snapshot->'payment'->>'iban_masked') || ' ' || (snapshot->'payment'->>'debit_date')
   from platform_invoices where number = 'SEPA-TEST-1'),
  'CY-00000000-02 DE02 **** 2051 2026-11-16',
  'Rechnung mit Mandat bekommt den Lastschrift-Block');

-- ── Widerruf ──
select pg_temp.login('00000000-0000-0000-0000-000000000da2');
select lives_ok($$ select revoke_sepa_mandate('00000000-0000-0000-0000-00000000da90') $$, 'Admin widerruft');
reset role;

insert into platform_invoices (company_id, number, period_month, issue_date, due_date, net, total, snapshot)
values ('00000000-0000-0000-0000-00000000da90', 'SEPA-TEST-2', '2026-09-01', '2026-11-02', '2026-11-16', 29, 29, '{}');
select is((select snapshot ? 'payment' from platform_invoices where number = 'SEPA-TEST-2'), false,
  'nach dem Widerruf kein Lastschrift-Block');

select * from finish();
rollback;
