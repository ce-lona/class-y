-- pgTAP-Test für den Änderungsverlauf (Migration 20261129110000_audit_log).
begin;
select plan(17);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000004a1', 'admin@audit.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000004b1', 'trainer@audit.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000004c1', 'fremd@audit.test', 'authenticated', 'authenticated');
update profiles set full_name = 'Anna Admin' where id = '00000000-0000-0000-0000-0000000004a1';

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000a401', 'Audit GmbH'),
  ('00000000-0000-0000-0000-00000000a402', 'Andere GmbH');
insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-00000000a401'),
  ('00000000-0000-0000-0000-0000000004c1', '00000000-0000-0000-0000-00000000a402');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

select pg_temp.login('00000000-0000-0000-0000-0000000004a1');
insert into studios (company_id, name) values ('00000000-0000-0000-0000-00000000a401', 'Mitte');
select offer_contract('00000000-0000-0000-0000-00000000a401', 'trainer@audit.test', 'freelancer', 'per_course', 40, current_date, null);
insert into course_types (company_id, name, default_duration_min) values ('00000000-0000-0000-0000-00000000a401', 'Yoga', 60);

select ok(exists (select 1 from get_audit_log('00000000-0000-0000-0000-00000000a401') where area = 'studio' and summary like '%Mitte%'),
  'Studio anlegen wird protokolliert');
select ok(exists (select 1 from get_audit_log('00000000-0000-0000-0000-00000000a401') where area = 'contract' and summary like 'Vertragsangebot an%'),
  'Vertragsangebot wird protokolliert');
select ok(exists (select 1 from get_audit_log('00000000-0000-0000-0000-00000000a401') where area = 'course_type' and summary like '%Yoga%'),
  'Kurstyp wird protokolliert');
select is((select actor_name from get_audit_log('00000000-0000-0000-0000-00000000a401') limit 1), 'Anna Admin',
  'Person wird mit Namen angezeigt');
select is((select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a401', 'studio')), 1,
  'Filter nach Bereich');

-- Seitenweise laden (Migration 20261201000000_audit_log_paging)
select is(
  (select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a401', null, 1000,
     (select created_at from get_audit_log('00000000-0000-0000-0000-00000000a401', null, 1)),
     (select id from get_audit_log('00000000-0000-0000-0000-00000000a401', null, 1)))),
  (select count(*)::int - 1 from get_audit_log('00000000-0000-0000-0000-00000000a401')),
  'Cursor: nächste Seite beginnt nach dem letzten Eintrag, ohne Doppelte');
select is((select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a401', p_actor => 'system')),
  (select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a401') where actor_id is null),
  'Filter nach Person: System');
select is((select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a401', p_actor => '00000000-0000-0000-0000-0000000004a1')),
  (select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a401') where actor_name = 'Anna Admin'),
  'Filter nach Person: Anna Admin');
select is((select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a401', p_search => 'mitte')), 1,
  'Suche in der Änderung');
select is((select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a401', p_from => now() + interval '1 day')), 0,
  'Filter nach Zeitraum');
select is((select n from get_audit_log_area_counts('00000000-0000-0000-0000-00000000a401') where area = 'studio'), 1,
  'Zähler pro Bereich');
select is((select actor_name from get_audit_log_actors('00000000-0000-0000-0000-00000000a401') limit 1), 'Anna Admin',
  'Personen im Verlauf');
select throws_ok($$ insert into audit_log (company_id, area, action, summary) values ('00000000-0000-0000-0000-00000000a401', 'team', 'x', 'gefälscht') $$,
  '42501', null, 'Niemand schreibt direkt in den Verlauf');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000004c1');
select throws_ok($$ select * from get_audit_log('00000000-0000-0000-0000-00000000a401') $$,
  'not_authorized', 'Admins anderer Companies dürfen nicht lesen');
select is((select count(*)::int from audit_log where company_id = '00000000-0000-0000-0000-00000000a401'), 0,
  'RLS: fremde Einträge unsichtbar');
reset role;

select ok(not has_function_privilege('authenticated', 'public.audit_log_purge()', 'execute'),
  'Aufräumen nur für service_role');

-- Company löschen: Kaskade schreibt keine Verlaufseinträge mehr (kein FK-Fehler)
select lives_ok($$ delete from companies where id = '00000000-0000-0000-0000-00000000a401' $$,
  'Company mit Verlauf lässt sich löschen');

select * from finish();
rollback;
