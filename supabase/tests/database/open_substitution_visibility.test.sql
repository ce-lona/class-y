-- pgTAP-Test: offene Vertretungen ausblenden und Studio-Auswahl (Migration 20261201030000).
-- Aufbau wie open_substitutions.test.sql (Firma, Vereinbarungen, Plan).
begin;
select plan(9);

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

-- Sabine schreibt ihren Kurs von morgen aus
select pg_temp.login('00000000-0000-0000-0000-0000000005b1');
insert into tmp_ids select 'open', open_substitution((select id from tmp_ids where k = 'slot'), current_date + 1, null);
reset role;

-- Marco blendet die Ausschreibung aus und wählt nur Studio Nord
select pg_temp.login('00000000-0000-0000-0000-0000000005b2');
select lives_ok($$
  insert into open_substitution_hidden (user_id, assignment_id)
  values ('00000000-0000-0000-0000-0000000005b2', (select id from tmp_ids where k = 'open'))
$$, 'Eigene Ausblendung anlegen');
select lives_ok($$
  insert into open_substitution_studios (user_id, studio_id)
  values ('00000000-0000-0000-0000-0000000005b2', '00000000-0000-0000-0000-00000000b502')
$$, 'Eigene Studio-Auswahl anlegen');
select throws_ok($$
  insert into open_substitution_hidden (user_id, assignment_id)
  values ('00000000-0000-0000-0000-0000000005b3', (select id from tmp_ids where k = 'open'))
$$, '42501', null, 'Für andere nichts ausblenden');
select is((select count(*)::int from open_substitution_hidden), 1, 'Marco sieht seine Ausblendung');
reset role;

-- Lena sieht Marcos Wünsche nicht und kann sie nicht löschen
select pg_temp.login('00000000-0000-0000-0000-0000000005b3');
select is((select count(*)::int from open_substitution_hidden), 0, 'Fremde Ausblendungen unsichtbar');
select is((select count(*)::int from open_substitution_studios), 0, 'Fremde Studio-Auswahl unsichtbar');
delete from open_substitution_studios where user_id = '00000000-0000-0000-0000-0000000005b2';
reset role;
select is((select count(*)::int from open_substitution_studios), 1, 'Fremde Auswahl bleibt bestehen');

-- Marco nimmt die Ausblendung zurück
select pg_temp.login('00000000-0000-0000-0000-0000000005b2');
delete from open_substitution_hidden where assignment_id = (select id from tmp_ids where k = 'open');
select is((select count(*)::int from open_substitution_hidden), 0, 'Eigene Ausblendung löschen');
reset role;

select ok(not has_table_privilege('anon', 'public.open_substitution_hidden', 'select'), 'anon liest nichts');

select * from finish();
rollback;
