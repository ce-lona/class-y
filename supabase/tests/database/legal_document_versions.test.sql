-- pgTAP-Test für Phase 3: Versionierte Rechtstexte & verbindliche Klick-Annahme (Migration 20261202010000).
begin;
select plan(25);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-000000000ea1', 'plattform@legal.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ea2', 'admin1@legal.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ea3', 'admin2@legal.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ea4', 'buchhaltung@legal.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ea5', 'trainer@legal.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Klara Admin' where id = '00000000-0000-0000-0000-000000000ea2';
update profiles set full_name = 'Bernd Andere' where id = '00000000-0000-0000-0000-000000000ea3';

insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000ea1');
insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000ea90', 'Legal Studio Eins GmbH'),
  ('00000000-0000-0000-0000-00000000ea91', 'Legal Studio Zwei GmbH');
insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-000000000ea2', '00000000-0000-0000-0000-00000000ea90'),
  ('00000000-0000-0000-0000-000000000ea3', '00000000-0000-0000-0000-00000000ea91');
insert into company_bookkeepers (user_id, company_id) values
  ('00000000-0000-0000-0000-000000000ea4', '00000000-0000-0000-0000-00000000ea90');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ── 1. Funktionsrechte ──
select ok(not has_function_privilege('anon', 'public.publish_legal_document_version(text, text, text, text, text, date, uuid, boolean)', 'execute'),
  'anon darf keine Rechtstexte veröffentlichen');
select ok(not has_function_privilege('anon', 'public.accept_legal_document_version(uuid, uuid, text)', 'execute'),
  'anon darf keine Rechtstexte annehmen');
select ok(not has_function_privilege('authenticated', 'public.legal_document_versions_immutable()', 'execute'),
  'Trigger-Funktion legal_document_versions_immutable ist nicht direkt aufrufbar');
select ok(not has_function_privilege('authenticated', 'public.company_legal_acceptances_immutable()', 'execute'),
  'Trigger-Funktion company_legal_acceptances_immutable ist nicht direkt aufrufbar');

-- ── 2. Nur Plattform-Admin darf veröffentlichen ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea2');
select throws_ok(
  $$ select publish_legal_document_version('avv', '2027.1', 'AVV Update', 'Hetzner', '# AVV Text', '2027-02-01') $$,
  'P0001', 'not_authorized', 'Company-Admin darf nicht veröffentlichen');
reset role;

select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
select ok(
  length((publish_legal_document_version(
    'avv', '2027.1', 'AVV (Auftragsverarbeitung)', 'Hosting-Wechsel zu Hetzner', '# AVV 2027.1', '2027-02-01'
  )).content_sha256) = 64,
  'Plattform-Admin veröffentlicht globale AVV-Version mit SHA-256');
select ok(
  (publish_legal_document_version(
    'addendum', 'N-2027-01', 'Nachtrag Preise Studio Eins', 'Sonderkondition', '# Nachtrag', '2027-02-01',
    '00000000-0000-0000-0000-00000000ea90'
  )).company_id = '00000000-0000-0000-0000-00000000ea90',
  'Plattform-Admin veröffentlicht firmenspezifischen Nachtrag');
reset role;

-- ── 3. Sichtbarkeit / Mandantentrennung ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea2');
select is(jsonb_array_length(get_company_legal_documents('00000000-0000-0000-0000-00000000ea90')), 2,
  'Admin Studio Eins sieht globale AVV und eigenen Nachtrag');
select throws_ok(
  $$ select get_company_legal_documents('00000000-0000-0000-0000-00000000ea91') $$,
  'P0001', 'not_authorized', 'Admin Studio Eins darf Studio Zwei nicht lesen');
reset role;

select pg_temp.login('00000000-0000-0000-0000-000000000ea3');
select is(jsonb_array_length(get_company_legal_documents('00000000-0000-0000-0000-00000000ea91')), 1,
  'Admin Studio Zwei sieht nur globale AVV, nicht den Nachtrag von Studio Eins');
reset role;

select pg_temp.login('00000000-0000-0000-0000-000000000ea4');
select throws_ok(
  $$ select get_company_legal_documents('00000000-0000-0000-0000-00000000ea90') $$,
  'P0001', 'not_authorized', 'Buchhaltung darf Rechtstext-Status nicht abrufen');
reset role;

select pg_temp.login('00000000-0000-0000-0000-000000000ea5');
select is((select count(*)::int from legal_document_versions), 0,
  'Trainer sieht keine Einträge in legal_document_versions');
reset role;

-- ── 4. Verbindliche Annahme & Revisionssicherheit ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea2');
select is(
  (accept_legal_document_version(
    '00000000-0000-0000-0000-00000000ea90',
    (select id from legal_document_versions where doc_type = 'avv' and version = '2027.1'),
    'Ich bin berechtigt, diese Vereinbarung für Legal Studio Eins GmbH verbindlich anzunehmen.'
  )).signer_name,
  'Klara Admin',
  'Firmen-Admin nimmt AVV verbindlich an; Name wird serverseitig gespeichert');
select is(
  (select signer_email from company_legal_acceptances where company_id = '00000000-0000-0000-0000-00000000ea90'),
  'admin1@legal.test',
  'E-Mail wird serverseitig gespeichert');
select is(
  (select document_sha256 = (select content_sha256 from legal_document_versions where doc_type = 'avv' and version = '2027.1')
   from company_legal_acceptances where company_id = '00000000-0000-0000-0000-00000000ea90'),
  true,
  'Dokument-Hash wird in der Zustimmung mitgespeichert');
select throws_ok(
  $$ select accept_legal_document_version(
       '00000000-0000-0000-0000-00000000ea90',
       (select id from legal_document_versions where doc_type = 'avv' and version = '2027.1'),
       'Nochmal') $$,
  'P0001', 'already_accepted', 'Doppelte Annahme wird abgelehnt');
select is(
  (select count(*)::int from audit_log where company_id = '00000000-0000-0000-0000-00000000ea90' and action = 'legal_document_accepted'),
  1,
  'Annahme wird im audit_log protokolliert');
reset role;

-- Fremder Admin darf Nachtrag einer anderen Company nicht annehmen.
-- ID vorher ohne RLS holen: Admin Studio Zwei sieht den Nachtrag per Policy gar nicht.
select set_config('legal_test.addendum_id',
  (select id::text from legal_document_versions where doc_type = 'addendum' and version = 'N-2027-01'), true);
select pg_temp.login('00000000-0000-0000-0000-000000000ea3');
select throws_ok(
  $$ select accept_legal_document_version(
       '00000000-0000-0000-0000-00000000ea91',
       current_setting('legal_test.addendum_id')::uuid,
       'Fremd') $$,
  'P0001', 'not_authorized', 'Fremder Admin darf fremden Nachtrag nicht annehmen');
reset role;

-- ── 5. Immutability-Trigger (selbst Superuser/Postgres darf nicht manipulieren) ──
select throws_ok(
  $$ update legal_document_versions set content_md = 'manipuliert' where doc_type = 'avv' and version = '2027.1' $$,
  'P0001', 'legal_document_immutable', 'Inhalt einer veröffentlichten Version ist unveränderlich');
select throws_ok(
  $$ delete from legal_document_versions where doc_type = 'avv' and version = '2027.1' $$,
  'P0001', 'legal_document_immutable', 'Veröffentlichte Version ist nicht löschbar');
select throws_ok(
  $$ update company_legal_acceptances set signer_name = 'Gefälscht' where company_id = '00000000-0000-0000-0000-00000000ea90' $$,
  'P0001', 'legal_acceptance_immutable', 'Gespeicherte Zustimmung ist unveränderlich');
select throws_ok(
  $$ delete from company_legal_acceptances where company_id = '00000000-0000-0000-0000-00000000ea90' $$,
  'P0001', 'legal_acceptance_immutable', 'Gespeicherte Zustimmung ist nicht löschbar');

-- ── 6. Nachfolgeversion löst alte ab, Historie bleibt erhalten ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
select lives_ok(
  $$ select publish_legal_document_version('avv', '2027.2', 'AVV (Auftragsverarbeitung)', 'Neue Fassung', '# AVV 2027.2', '2027-04-01') $$,
  'Neue AVV-Version veröffentlichen');
select is(
  (select superseded_at is not null from legal_document_versions where doc_type = 'avv' and version = '2027.1'),
  true,
  'Vorherige AVV-Version wird automatisch als abgelöst markiert');
select ok(
  (select exists(
    select 1 from jsonb_array_elements(get_platform_legal_documents()) d
    where d->>'version' = '2027.1' and (d->>'accepted_count')::int = 1
  )),
  'Plattform-Übersicht zeigt Annahme-Zähler inkl. Historie');
reset role;

select * from finish();
rollback;
