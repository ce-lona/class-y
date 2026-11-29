-- pgTAP-Test für offene Vertretungen (Migration 20261129100000_open_substitutions).
begin;
select plan(13);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000005a1', 'admin@open.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000005b1', 'sabine@open.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000005b2', 'marco@open.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000005b3', 'lena@open.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000005b4', 'nord@open.test', 'authenticated', 'authenticated');

insert into companies (id, name) values ('00000000-0000-0000-0000-00000000a501', 'Open GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-00000000a501');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000b501', '00000000-0000-0000-0000-00000000a501', 'Studio Süd'),
  ('00000000-0000-0000-0000-00000000b502', '00000000-0000-0000-0000-00000000a501', 'Studio Nord');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000c501', '00000000-0000-0000-0000-00000000a501', 'Pilates', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create temp table tmp_ids (k text primary key, id uuid);
grant all on tmp_ids to authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000005a1');
insert into tmp_ids select 'c1', offer_contract('00000000-0000-0000-0000-00000000a501', 'sabine@open.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids select 'c2', offer_contract('00000000-0000-0000-0000-00000000a501', 'marco@open.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids select 'c3', offer_contract('00000000-0000-0000-0000-00000000a501', 'lena@open.test', 'freelancer', 'per_course', 40, current_date - 10, null);
-- Nord darf nur im Studio Nord arbeiten
insert into tmp_ids select 'c4', offer_contract('00000000-0000-0000-0000-00000000a501', 'nord@open.test', 'freelancer', 'per_course', 40, current_date - 10, null,
  array['00000000-0000-0000-0000-00000000b502']::uuid[]);
reset role;

do $$
declare v_k text; v_u uuid;
begin
  for v_k, v_u in values ('c1', '00000000-0000-0000-0000-0000000005b1'::uuid), ('c2', '00000000-0000-0000-0000-0000000005b2'::uuid),
                      ('c3', '00000000-0000-0000-0000-0000000005b3'::uuid), ('c4', '00000000-0000-0000-0000-0000000005b4'::uuid)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
    perform accept_contract((select id from tmp_ids where tmp_ids.k = v_k));
  end loop;
end $$;

select pg_temp.login('00000000-0000-0000-0000-0000000005a1');
insert into tmp_ids
select 'plan', publish_course_plan(
  '00000000-0000-0000-0000-00000000b501',
  current_date - 7,
  jsonb_build_array(jsonb_build_object(
    'weekday', extract(isodow from current_date + 1)::int,
    'start_time', '18:00', 'end_time', '19:00',
    'course_type_id', '00000000-0000-0000-0000-00000000c501',
    'trainer_id', '00000000-0000-0000-0000-0000000005b1'))
);
insert into tmp_ids
select 'slot', id from course_plan_slots where course_plan_id = (select id from tmp_ids where k = 'plan') limit 1;
reset role;

-- 1. Sabine schreibt ihren Kurs von morgen aus
select pg_temp.login('00000000-0000-0000-0000-0000000005b1');
insert into tmp_ids select 'open', open_substitution((select id from tmp_ids where k = 'slot'), current_date + 1, 'Bin krank');
select is((select status from substitute_assignments where id = (select id from tmp_ids where k = 'open')), 'pending',
  'Ausschreibung startet als pending');
select ok((select is_open and substitute_trainer_id is null from substitute_assignments where id = (select id from tmp_ids where k = 'open')),
  'Ausschreibung hat noch keine Vertretung');
select is((select count(*)::int from get_open_substitutions()), 0, 'Eigene Ausschreibung erscheint nicht zum Übernehmen');
select is((select count(*)::int from get_my_substitutions() where substitute_trainer_id is null), 1,
  'Eigene Ausschreibung steht in den eigenen Vertretungen');
select throws_ok($$ select open_substitution((select id from tmp_ids where k = 'slot'), current_date + 1, null) $$,
  'substitution_already_exists', 'Pro Termin nur eine Ausschreibung');
reset role;

-- 2. Sichtbarkeit nur für freigegebene Kolleg:innen
select pg_temp.login('00000000-0000-0000-0000-0000000005b2');
select is((select count(*)::int from get_open_substitutions()), 1, 'Kollege sieht die Ausschreibung');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000005b4');
select is((select count(*)::int from get_open_substitutions()), 0, 'Ohne Freigabe für das Studio unsichtbar');
select throws_ok($$ select take_open_substitution((select id from tmp_ids where k = 'open')) $$,
  'substitute_not_cleared_for_studio', 'und nicht übernehmbar');
reset role;

-- 3. Admin sieht offene Ausschreibungen
select pg_temp.login('00000000-0000-0000-0000-0000000005a1');
select is((select count(*)::int from get_company_open_substitutions('00000000-0000-0000-0000-00000000a501')), 1,
  'Admin sieht die offene Ausschreibung');
reset role;

-- 4. Wer zuerst übernimmt, bekommt den Kurs
select pg_temp.login('00000000-0000-0000-0000-0000000005b2');
select lives_ok($$ select take_open_substitution((select id from tmp_ids where k = 'open')) $$, 'Marco übernimmt');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000005b3');
select throws_ok($$ select take_open_substitution((select id from tmp_ids where k = 'open')) $$,
  'substitution_already_taken', 'Zweite Person bekommt den Kurs nicht mehr');
reset role;
select is((select substitute_trainer_id from substitute_assignments where id = (select id from tmp_ids where k = 'open')),
  '00000000-0000-0000-0000-0000000005b2'::uuid, 'Kurs gehört der ersten Person');
select ok(not has_function_privilege('anon', 'public.take_open_substitution(uuid)', 'execute'),
  'anon darf nicht übernehmen');

select * from finish();
rollback;
