-- pgTAP-Test für Rollenwechsel im Team (Migration 20261130091000_team_role_change):
-- nur Company-/Plattform-Admins, keine Selbst-Eskalation, letzter Company-Admin bleibt,
-- Kurskoordination braucht Studios (bei einem Studio automatisch), fremde Companies tabu.
begin;
select plan(26);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-000000000ca1', 'admin@rc.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ca2', 'koord@rc.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ca3', 'buchhaltung@rc.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ca4', 'trainer@rc.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ca5', 'fremd@rc.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ca6', 'solo-admin@rc.test', 'authenticated', 'authenticated');

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000cc01', 'RC Company (zwei Studios)'),
  ('00000000-0000-0000-0000-00000000cc02', 'RC Solo (ein Studio)');

insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-000000000ca1', '00000000-0000-0000-0000-00000000cc01'),
  ('00000000-0000-0000-0000-000000000ca6', '00000000-0000-0000-0000-00000000cc02');

insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000cd01', '00000000-0000-0000-0000-00000000cc01', 'Studio A'),
  ('00000000-0000-0000-0000-00000000cd02', '00000000-0000-0000-0000-00000000cc01', 'Studio B'),
  ('00000000-0000-0000-0000-00000000cd03', '00000000-0000-0000-0000-00000000cc02', 'Solo-Studio');

insert into studio_coordinators (user_id, studio_id) values
  ('00000000-0000-0000-0000-000000000ca2', '00000000-0000-0000-0000-00000000cd01');

insert into company_bookkeepers (user_id, company_id) values
  ('00000000-0000-0000-0000-000000000ca3', '00000000-0000-0000-0000-00000000cc01');

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status)
values
  ('00000000-0000-0000-0000-00000000ce01', '00000000-0000-0000-0000-00000000cc01',
   '00000000-0000-0000-0000-000000000ca4', 'freelancer', 'per_course', 40, current_date - 30, 'active'),
  ('00000000-0000-0000-0000-00000000ce02', '00000000-0000-0000-0000-00000000cc02',
   '00000000-0000-0000-0000-000000000ca4', 'freelancer', 'per_course', 40, current_date - 30, 'active');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ─── Wer darf ────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-000000000ca2');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca3', 'bookkeeper', 'coordinator',
       array['00000000-0000-0000-0000-00000000cd02']::uuid[]) $$,
  'P0001', 'not_authorized', 'Kurskoordination ändert keine Rollen');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca2', 'coordinator', 'company_admin') $$,
  'P0001', 'not_authorized', 'Kurskoordination macht sich nicht selbst zum Admin');

reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ca3');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca3', 'bookkeeper', 'company_admin') $$,
  'P0001', 'not_authorized', 'Buchhaltung macht sich nicht selbst zum Admin');

reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ca5');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca2', 'coordinator', 'bookkeeper') $$,
  'P0001', 'not_authorized', 'Fremde Person ändert keine Rollen');

reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ca6');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca2', 'coordinator', 'bookkeeper') $$,
  'P0001', 'not_authorized', 'Admin einer anderen Company ändert keine Rollen');

-- ─── Eingaben ────────────────────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ca1');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca2', 'coordinator', 'platform') $$,
  'P0001', 'invalid_role', 'Unbekannte Zielrolle');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca2', 'coordinator', 'coordinator') $$,
  'P0001', 'invalid_role', 'Gleiche Rolle ist kein Wechsel');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca4', 'bookkeeper', 'coordinator') $$,
  'P0001', 'role_not_found', 'Bisherige Rolle muss bestehen');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca5', null, 'bookkeeper') $$,
  'P0001', 'not_a_member', 'Nur Personen der Company bekommen eine Rolle');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca3', 'bookkeeper', 'coordinator') $$,
  'P0001', 'studios_required', 'Kurskoordination braucht Studios, wenn es mehrere gibt');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca3', 'bookkeeper', 'coordinator',
       array['00000000-0000-0000-0000-00000000cd03']::uuid[]) $$,
  'P0001', 'studio_company_mismatch', 'Nur Studios der eigenen Company');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca1', null, 'bookkeeper') $$,
  'P0001', 'cannot_change_own_role', 'Sich selbst eine Rolle zusätzlich geben geht nicht');

-- ─── Letzter Company-Admin ───────────────────────────────────────
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca1', 'company_admin', 'coordinator',
       array['00000000-0000-0000-0000-00000000cd01']::uuid[]) $$,
  'P0001', 'last_company_admin', 'Letzter Company-Admin kann sich nicht herabstufen');

-- ─── Wechsel ─────────────────────────────────────────────────────
select lives_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca2', 'coordinator', 'company_admin') $$,
  'Kurskoordination wird Company-Admin');
-- company_admins zeigt per RLS nur die eigene Mitgliedschaft: ohne Rolle prüfen.
reset role;
select ok(
  exists (select 1 from company_admins where company_id = '00000000-0000-0000-0000-00000000cc01'
          and user_id = '00000000-0000-0000-0000-000000000ca2')
  and not exists (select 1 from studio_coordinators where user_id = '00000000-0000-0000-0000-000000000ca2'),
  'Admin-Rolle eingetragen, Kurskoordination entfernt');
select pg_temp.login('00000000-0000-0000-0000-000000000ca1');

select lives_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca3', 'bookkeeper', 'coordinator',
       array['00000000-0000-0000-0000-00000000cd01', '00000000-0000-0000-0000-00000000cd02']::uuid[]) $$,
  'Buchhaltung wird Kurskoordination für zwei Studios');
select is(
  (select count(*)::int from studio_coordinators where user_id = '00000000-0000-0000-0000-000000000ca3'),
  2, 'Beide Studios eingetragen');
select ok(
  not exists (select 1 from company_bookkeepers where user_id = '00000000-0000-0000-0000-000000000ca3'),
  'Buchhaltung entfernt');

select lives_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca4', null, 'bookkeeper') $$,
  'Trainer:in bekommt zusätzlich Buchhaltung');
select ok(
  exists (select 1 from company_bookkeepers where user_id = '00000000-0000-0000-0000-000000000ca4'
          and company_id = '00000000-0000-0000-0000-00000000cc01')
  and exists (select 1 from contracts where id = '00000000-0000-0000-0000-00000000ce01' and status = 'active'),
  'Vertrag bleibt unberührt');
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca4', null, 'bookkeeper') $$,
  'P0001', 'already_has_role', 'Rolle doppelt vergeben geht nicht');

select ok(
  exists (select 1 from audit_log where company_id = '00000000-0000-0000-0000-00000000cc01'
          and summary like '%als Kurskoordination für Studio A eingetragen'),
  'Verlauf nennt die Rolle „Kurskoordination“');

-- Jetzt gibt es zwei Admins: herabstufen (auch sich selbst) geht.
select lives_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca1', 'company_admin', 'bookkeeper') $$,
  'Company-Admin stuft sich selbst herab, wenn noch ein Admin bleibt');

-- Nach dem Herabstufen keine Admin-Rechte mehr.
select throws_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc01',
       '00000000-0000-0000-0000-000000000ca1', 'bookkeeper', 'company_admin') $$,
  'P0001', 'not_authorized', 'Herabgestufte Person kann sich nicht zurückstufen');

-- ─── Eine Company mit einem Studio ───────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ca6');
select lives_ok(
  $$ select change_team_member_role('00000000-0000-0000-0000-00000000cc02',
       '00000000-0000-0000-0000-000000000ca4', null, 'coordinator') $$,
  'Bei einem Studio reicht die Rolle ohne Studio-Auswahl');
select is(
  (select array_agg(studio_id) from studio_coordinators where user_id = '00000000-0000-0000-0000-000000000ca4'),
  array['00000000-0000-0000-0000-00000000cd03']::uuid[],
  'Das einzige Studio wird automatisch zugewiesen');

select * from finish();
rollback;
