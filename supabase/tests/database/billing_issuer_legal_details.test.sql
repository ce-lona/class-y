-- pgTAP-Test für Migration 20261201190000_billing_issuer_legal_details: Pflichtangaben der Firma
-- (Sitz, Register, Geschäftsführung, USt-IdNr.) im Absender des Belegs, ohne Bankdaten; die
-- Stornogutschrift bekommt den aktuellen Absender, die stornierte Gutschrift bleibt unverändert.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(9);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000034a1', 'admin@issuer.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000034b1', 'fabian@issuer.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city, legal_name, register_court,
                       register_number, managing_directors, vat_id, iban, bic, bank_name)
values ('00000000-0000-0000-0000-0000000034c0', 'Issuer', 'Musterstraße', '1', '20095', 'Hamburg',
        'Issuer GmbH', 'Amtsgericht Hamburg', 'HRB 12345', 'Erika Muster', 'de 123456789',
        'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000034a1', '00000000-0000-0000-0000-0000000034c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-0000000034d1', '00000000-0000-0000-0000-0000000034c0', 'City');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-0000000034e1', '00000000-0000-0000-0000-0000000034c0', 'YOGA', 60);

create temp table tmp_iss (k text primary key, d date);
grant all on tmp_iss to authenticated;
insert into tmp_iss values ('m', date_trunc('month', current_date - interval '1 month')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_iss where k = 'm' $$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create function pg_temp.issuer(p_kind text, p_status text) returns jsonb language sql stable as $$
  select snapshot -> 'issuer' from billing_documents
  where company_id = '00000000-0000-0000-0000-0000000034c0' and kind = p_kind and status = p_status
$$;

update profiles set full_name = 'Fabian R.', street = 'Weg', house_number = '1', postal_code = '20095', city = 'Hamburg'
where id = '00000000-0000-0000-0000-0000000034b1';
insert into trainer_billing_details (user_id, iban, tax_number)
values ('00000000-0000-0000-0000-0000000034b1', 'DE89370400440532013000', '123/456/789');
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from,
                       status, approval_status, accepted_at, confirmed_at, credit_note_consent_at)
values ('00000000-0000-0000-0000-0000000034c0', '00000000-0000-0000-0000-0000000034b1',
        'freelancer', 'per_course', 40, pg_temp.m() - 60, 'active', 'approved', now(), now(), now());
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-0000000034d1', '00000000-0000-0000-0000-0000000034e1', pg_temp.m() + 3,
        '09:00', '10:00', '00000000-0000-0000-0000-0000000034b1', 'completed');

-- ── Sitz wird normalisiert ─────────────────────────────────────
update companies set registered_office = '  ' where id = '00000000-0000-0000-0000-0000000034c0';
select is((select registered_office from companies where id = '00000000-0000-0000-0000-0000000034c0'),
          null, 'Leerer Sitz wird null');

-- ── Gutschrift trägt die Pflichtangaben ───────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000034a1');
select is(
  (issue_billing_documents('00000000-0000-0000-0000-0000000034c0', pg_temp.m(), null, 'credit_note') ->> 'created')::integer,
  1, 'Gutschrift erstellt');
reset role;

select is(
  pg_temp.issuer('credit_note', 'open') - array['street', 'house_number', 'postal_code', 'city', 'country', 'name', 'invoice_email'],
  jsonb_build_object('legal_name', 'Issuer GmbH', 'legal_form', null, 'registered_office', null,
    'register_court', 'Amtsgericht Hamburg', 'register_number', 'HRB 12345',
    'managing_directors', 'Erika Muster', 'vat_id', 'DE123456789'),
  'Absender mit Register, Geschäftsführung und USt-IdNr.');
select ok(
  not (pg_temp.issuer('credit_note', 'open') ?| array['iban', 'bic', 'bank_name', 'tax_number']),
  'Keine Bankdaten und keine Steuernummer der Firma auf dem Beleg');

-- ── Korrektur: Storno mit aktuellem Absender ──────────────────
update companies set registered_office = 'Hamburg', managing_directors = 'Erika Muster, Max Muster'
where id = '00000000-0000-0000-0000-0000000034c0';
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-0000000034d1', '00000000-0000-0000-0000-0000000034e1', pg_temp.m() + 4,
        '09:00', '10:00', '00000000-0000-0000-0000-0000000034b1', 'completed');

select pg_temp.login('00000000-0000-0000-0000-0000000034a1');
select is(
  (issue_billing_documents('00000000-0000-0000-0000-0000000034c0', pg_temp.m(), null, 'credit_note') ->> 'cancelled')::integer,
  1, 'Korrektur: eine Stornogutschrift');
reset role;

select is(pg_temp.issuer('cancellation', 'issued') ->> 'registered_office', 'Hamburg',
          'Storno: aktueller Sitz');
select is(pg_temp.issuer('cancellation', 'issued') ->> 'managing_directors', 'Erika Muster, Max Muster',
          'Storno: aktuelle Geschäftsführung');
select is(pg_temp.issuer('credit_note', 'cancelled') ->> 'managing_directors', 'Erika Muster',
          'Stornierte Gutschrift bleibt unverändert');
select is(pg_temp.issuer('credit_note', 'open') ->> 'registered_office', 'Hamburg',
          'Neue Gutschrift: aktueller Sitz');

select * from finish();
rollback;
