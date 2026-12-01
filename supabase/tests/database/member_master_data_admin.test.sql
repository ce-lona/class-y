-- pgTAP-Test für Personal › Person › Stammdaten (Migration 20261201004000_member_master_data_admin):
-- nur Firmen-/Plattform-Admins, nur Personen mit angenommener Vereinbarung oder Rolle in der Firma,
-- Firma-Eingabe gilt als bestätigt, IBAN wird geprüft.
begin;
select plan(16);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-000000000da1', 'admin@md.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000da2', 'trainer@md.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000da3', 'angebot@md.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000da4', 'fremd-admin@md.test', 'authenticated', 'authenticated');

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000dc01', 'MD Company'),
  ('00000000-0000-0000-0000-00000000dc02', 'MD Fremd');

insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-000000000da1', '00000000-0000-0000-0000-00000000dc01'),
  ('00000000-0000-0000-0000-000000000da4', '00000000-0000-0000-0000-00000000dc02');

update profiles set full_name = 'Tina Trainer' where id = '00000000-0000-0000-0000-000000000da2';

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from,
                       status, accepted_at, credit_note_consent_at)
values
  ('00000000-0000-0000-0000-00000000de01', '00000000-0000-0000-0000-00000000dc01',
   '00000000-0000-0000-0000-000000000da2', 'freelancer', 'per_course', 40, current_date - 30,
   'active', now() - interval '20 days', now() - interval '20 days'),
  ('00000000-0000-0000-0000-00000000de02', '00000000-0000-0000-0000-00000000dc01',
   '00000000-0000-0000-0000-000000000da3', 'freelancer', 'per_course', 40, current_date + 10,
   'pending', null, null);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create function pg_temp.save(uid uuid, iban text) returns void language sql as $$
  select set_member_master_data('00000000-0000-0000-0000-00000000dc01', uid,
    'Tina Trainer', '0151 1', 'Hauptstr.', '5', '48143', 'Münster', 'DE', true, '336/5130/2207', iban);
$$;

-- ─── Wer darf ────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-000000000da2');
select throws_ok(
  $$ select * from get_member_master_data('00000000-0000-0000-0000-00000000dc01',
       '00000000-0000-0000-0000-000000000da2') $$,
  'P0001', 'not_authorized', 'Trainer:in liest keine Stammdaten über die Firmen-Funktion');

select pg_temp.login('00000000-0000-0000-0000-000000000da4');
select throws_ok(
  $$ select * from get_member_master_data('00000000-0000-0000-0000-00000000dc01',
       '00000000-0000-0000-0000-000000000da2') $$,
  'P0001', 'not_authorized', 'Admin einer anderen Firma liest nichts');
select throws_ok(
  $$ select pg_temp.save('00000000-0000-0000-0000-000000000da2', 'DE89370400440532013000') $$,
  'P0001', 'not_authorized', 'Admin einer anderen Firma schreibt nichts');

select pg_temp.login('00000000-0000-0000-0000-000000000da1');
select throws_ok(
  $$ select * from get_member_master_data('00000000-0000-0000-0000-00000000dc01',
       '00000000-0000-0000-0000-000000000da3') $$,
  'P0001', 'not_visible', 'Vor der Annahme bleiben die Stammdaten verborgen');
select throws_ok(
  $$ select pg_temp.save('00000000-0000-0000-0000-000000000da3', 'DE89370400440532013000') $$,
  'P0001', 'not_visible', 'Vor der Annahme auch nicht schreibbar');

-- ─── Lesen und Schreiben ─────────────────────────────────────────
select is(
  (select full_name from get_member_master_data('00000000-0000-0000-0000-00000000dc01',
     '00000000-0000-0000-0000-000000000da2')),
  'Tina Trainer', 'Firmen-Admin liest den Namen');
select is(
  (select iban from get_member_master_data('00000000-0000-0000-0000-00000000dc01',
     '00000000-0000-0000-0000-000000000da2')),
  null, 'Noch keine IBAN');

select throws_ok(
  $$ select pg_temp.save('00000000-0000-0000-0000-000000000da2', 'DE00123') $$,
  'P0001', 'invalid_iban', 'Ungültige IBAN wird abgelehnt');
select throws_ok(
  $$ select set_member_master_data('00000000-0000-0000-0000-00000000dc01',
       '00000000-0000-0000-0000-000000000da2', ' ', null, null, null, null, null, 'DE', false, null, null) $$,
  'P0001', 'name_required', 'Name ist Pflicht');

select lives_ok(
  $$ select pg_temp.save('00000000-0000-0000-0000-000000000da2', 'de89 3704 0044 0532 0130 00') $$,
  'Firmen-Admin speichert vollständige Stammdaten');
select is(
  (select iban from get_member_master_data('00000000-0000-0000-0000-00000000dc01',
     '00000000-0000-0000-0000-000000000da2')),
  'DE89370400440532013000', 'IBAN normalisiert gespeichert');

reset role;
select isnt(
  (select confirmed_at from contracts where id = '00000000-0000-0000-0000-00000000de01'),
  null, 'Von der Firma eingetragen gilt als bestätigt');
select is(
  (select confirmed_by from contracts where id = '00000000-0000-0000-0000-00000000de01'),
  '00000000-0000-0000-0000-000000000da1'::uuid, 'Bestätigt von der Person, die gespeichert hat');

-- ─── Firmenname (optional, Freelancer:innen) ─────────────────────
select pg_temp.login('00000000-0000-0000-0000-000000000da1');
select lives_ok(
  $$ select set_member_master_data('00000000-0000-0000-0000-00000000dc01',
       '00000000-0000-0000-0000-000000000da2', 'Tina Trainer', '0151 1', 'Hauptstr.', '5', '48143',
       'Münster', 'DE', true, '336/5130/2207', 'DE89370400440532013000', '  Tina  Fit GmbH ') $$,
  'Firmen-Admin speichert einen Firmennamen');
select is(
  (select company_name from get_member_master_data('00000000-0000-0000-0000-00000000dc01',
     '00000000-0000-0000-0000-000000000da2')),
  'Tina Fit GmbH', 'Firmenname normalisiert gespeichert');
reset role;
select is(
  (select billing_document_snapshot('00000000-0000-0000-0000-00000000dc01', '2026-11-01', null,
     '00000000-0000-0000-0000-000000000da2', 'credit_note', 'courses', 'freelancer', true,
     '[]'::jsonb, null, 0, 0, '{}'::jsonb) -> 'recipient' ->> 'company_name'),
  'Tina Fit GmbH', 'Firmenname steht im Gutschrift-Snapshot');

select * from finish();
rollback;
