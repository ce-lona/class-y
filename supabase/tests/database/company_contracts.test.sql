-- pgTAP-Test für die Vertragsablage (Migration 20261202150000_company_contracts):
-- privater Bucket, Lese-/Schreibrechte, Ablösen, Ausblenden, Löschen nur in 24 Stunden.
begin;
select plan(24);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-00000000cc01', 'plattform@vertrag.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000cc02', 'admin@vertrag.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000cc03', 'fremd@vertrag.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000cc04', 'koordination@vertrag.test', 'authenticated', 'authenticated');

insert into platform_admins (user_id) values ('00000000-0000-0000-0000-00000000cc01');
insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000cca1', 'Vertrag GmbH'),
  ('00000000-0000-0000-0000-00000000cca2', 'Fremde GmbH');
insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-00000000cc02', '00000000-0000-0000-0000-00000000cca1'),
  ('00000000-0000-0000-0000-00000000cc03', '00000000-0000-0000-0000-00000000cca2');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000ccd1', '00000000-0000-0000-0000-00000000cca1', 'City');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-00000000cc04', '00000000-0000-0000-0000-00000000ccd1');

-- Dateien liegen schon im Bucket (Upload selbst testet die Storage-API, nicht die DB).
insert into storage.objects (bucket_id, name) values
  ('company-contracts', '00000000-0000-0000-0000-00000000cca1/11111111-1111-4111-8111-111111111111.pdf'),
  ('company-contracts', '00000000-0000-0000-0000-00000000cca1/22222222-2222-4222-8222-222222222222.pdf'),
  ('company-contracts', '00000000-0000-0000-0000-00000000cca1/33333333-3333-4333-8333-333333333333.pdf');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create temp table tmp_ids (k text primary key, id uuid);
grant all on tmp_ids to authenticated;
create function pg_temp.id(p text) returns uuid language sql stable as $$ select id from tmp_ids where k = p $$;

-- ─── Bucket ──────────────────────────────────────────────────────
select is((select public from storage.buckets where id = 'company-contracts'), false, 'Bucket ist privat');
select is((select allowed_mime_types from storage.buckets where id = 'company-contracts'), array['application/pdf'],
          'Bucket nimmt nur PDF an');
select is(company_contract_company_id('00000000-0000-0000-0000-00000000cca1/11111111-1111-4111-8111-111111111111.pdf'),
          '00000000-0000-0000-0000-00000000cca1'::uuid, 'Gültiger Pfad liefert die Company-ID');
select is(company_contract_company_id('00000000-0000-0000-0000-00000000cca1/vertrag.pdf'), null,
          'Freier Dateiname: kein Treffer');

-- ─── Firmen-Admin darf nicht hochladen ──────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000cc02');
select throws_ok(
  $$ select register_company_contract('00000000-0000-0000-0000-00000000cca1', 'service', 'DV', '2026-12-15',
       '2027-01-01', null, '00000000-0000-0000-0000-00000000cca1/11111111-1111-4111-8111-111111111111.pdf',
       'dv.pdf', 1000, repeat('a', 64)) $$,
  'P0001', 'not_authorized', 'Firmen-Admin kann keinen Vertrag anlegen');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner)
     values ('company-contracts', '00000000-0000-0000-0000-00000000cca1/44444444-4444-4444-8444-444444444444.pdf',
             '00000000-0000-0000-0000-00000000cc02') $$,
  '42501', null, 'Firmen-Admin kann keine Datei hochladen');
reset role;

-- ─── Plattform-Admin legt an ────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000cc01');
insert into tmp_ids select 'dv1', (register_company_contract('00000000-0000-0000-0000-00000000cca1', 'service',
  'Dienstleistungsvertrag', '2026-12-15', '2027-01-01', null,
  '00000000-0000-0000-0000-00000000cca1/11111111-1111-4111-8111-111111111111.pdf', 'dv.pdf', 1000, repeat('a', 64))).id;
insert into tmp_ids select 'avv', (register_company_contract('00000000-0000-0000-0000-00000000cca1', 'avv',
  'AVV (Anlage 2)', '2026-12-15', '2027-01-01', null,
  '00000000-0000-0000-0000-00000000cca1/22222222-2222-4222-8222-222222222222.pdf', 'avv.pdf', 1000, repeat('b', 64))).id;
select is((select count(*)::int from company_contracts where company_id = '00000000-0000-0000-0000-00000000cca1'), 2,
          'Plattform-Admin legt zwei Verträge an');
select throws_ok(
  $$ select register_company_contract('00000000-0000-0000-0000-00000000cca2', 'service', 'DV', '2026-12-15',
       '2027-01-01', null, '00000000-0000-0000-0000-00000000cca1/33333333-3333-4333-8333-333333333333.pdf',
       'dv.pdf', 1000, repeat('a', 64)) $$,
  'P0001', 'invalid_file_path', 'Datei einer anderen Firma wird abgelehnt');
select throws_ok(
  $$ select register_company_contract('00000000-0000-0000-0000-00000000cca1', 'service', 'DV', '2026-12-15',
       '2027-01-01', null, '00000000-0000-0000-0000-00000000cca1/55555555-5555-4555-8555-555555555555.pdf',
       'dv.pdf', 1000, repeat('a', 64)) $$,
  'P0001', 'file_missing', 'Ohne hochgeladene Datei kein Vertrag');
select throws_ok(
  $$ select register_company_contract('00000000-0000-0000-0000-00000000cca1', 'service', 'DV', '2026-12-15',
       '2027-01-01', '2026-12-31', '00000000-0000-0000-0000-00000000cca1/33333333-3333-4333-8333-333333333333.pdf',
       'dv.pdf', 1000, repeat('a', 64)) $$,
  '23514', null, '„Gilt bis“ vor „Gilt ab“ wird abgelehnt');

-- Neue Fassung löst den Dienstleistungsvertrag ab.
insert into tmp_ids select 'dv2', (register_company_contract('00000000-0000-0000-0000-00000000cca1', 'service',
  'Dienstleistungsvertrag', '2027-03-18', '2027-04-01', null,
  '00000000-0000-0000-0000-00000000cca1/33333333-3333-4333-8333-333333333333.pdf', 'dv2.pdf', 1000, repeat('c', 64),
  pg_temp.id('dv1'))).id;
select is((select superseded_by from company_contracts where id = pg_temp.id('dv1')), pg_temp.id('dv2'),
          'Alte Fassung zeigt auf die neue');
reset role;
select is((select count(*)::int from audit_log where action = 'company_contract_uploaded'
           and company_id = '00000000-0000-0000-0000-00000000cca1'), 3, 'Hochladen steht im Protokoll');

-- ─── Lesen ───────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000cc02');
select is((select count(*)::int from company_contracts), 3, 'Firmen-Admin sieht die Verträge der eigenen Firma');
select is((select count(*)::int from storage.objects where bucket_id = 'company-contracts'), 3,
          'Firmen-Admin darf die Dateien lesen');
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000cc03');
select is((select count(*)::int from company_contracts), 0, 'Fremder Firmen-Admin sieht nichts');
select is((select count(*)::int from storage.objects where bucket_id = 'company-contracts'), 0,
          'Fremder Firmen-Admin liest keine Datei');
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000cc04');
select is((select count(*)::int from company_contracts), 0, 'Kurskoordination sieht keine Verträge');
reset role;

-- ─── Ausblenden ──────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000cc01');
select throws_ok($$ select set_company_contract_hidden(pg_temp.id('avv'), true, '  ') $$,
  'P0001', 'reason_required', 'Ausblenden nur mit Grund');
select lives_ok($$ select set_company_contract_hidden(pg_temp.id('avv'), true, 'Doppelt hochgeladen') $$,
  'Plattform-Admin blendet aus');
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000cc02');
select is((select count(*)::int from company_contracts), 2, 'Ausgeblendeter Vertrag ist für Firmen-Admin weg');
select is((select count(*)::int from storage.objects where bucket_id = 'company-contracts'), 2,
          'Und seine Datei auch');
reset role;

-- ─── Löschen nur in 24 Stunden ──────────────────────────────────
update company_contracts set uploaded_at = now() - interval '25 hours' where id = pg_temp.id('dv1');
select pg_temp.login('00000000-0000-0000-0000-00000000cc01');
select throws_ok($$ select delete_company_contract(pg_temp.id('dv1'), 'Falsche Datei') $$,
  'P0001', 'delete_window_over', 'Nach 24 Stunden kein endgültiges Löschen');
select is(delete_company_contract(pg_temp.id('dv2'), 'Falsche Datei'),
  '00000000-0000-0000-0000-00000000cca1/33333333-3333-4333-8333-333333333333.pdf',
  'In den ersten 24 Stunden löschbar, liefert den Dateipfad');
select is((select superseded_by from company_contracts where id = pg_temp.id('dv1')), null,
          'Abgelöste Fassung wird wieder aktuell');
reset role;

select * from finish();
rollback;
