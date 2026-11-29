-- pgTAP-Test: Admins erledigen überfällige Plan-Termine für Trainer:innen
-- (Migration 20261129231500_admin_resolve_overdue). Läuft in einer Transaktion und wird zurückgerollt.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(17);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-00000000e0a1', 'admin@overdue.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000e0b1', 'sabine@overdue.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000e0b2', 'marco@overdue.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000e0c1', 'outsider@overdue.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Anna Admin' where id = '00000000-0000-0000-0000-00000000e0a1';
update profiles set full_name = 'Sabine M.' where id = '00000000-0000-0000-0000-00000000e0b1';
update profiles set full_name = 'Marco M.' where id = '00000000-0000-0000-0000-00000000e0b2';

insert into companies (id, name) values ('00000000-0000-0000-0000-00000000e090', 'Overdue GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e090');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000e091', '00000000-0000-0000-0000-00000000e090', 'Studio Nord');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000e093', '00000000-0000-0000-0000-00000000e090', 'Pilates', 60);
-- Abweichungen prüfen: andere Trainer:in landet sonst in der Prüfliste.
insert into company_course_settings (company_id, review_deviations)
values ('00000000-0000-0000-0000-00000000e090', true);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create temp table tmp_ov (k text primary key, id uuid);
grant all on tmp_ov to authenticated;

select pg_temp.login('00000000-0000-0000-0000-00000000e0a1');
insert into tmp_ov
select 'c1', offer_contract('00000000-0000-0000-0000-00000000e090', 'sabine@overdue.test', 'freelancer', 'per_course', 50, current_date - 30, null);
insert into tmp_ov
select 'c2', offer_contract('00000000-0000-0000-0000-00000000e090', 'marco@overdue.test', 'freelancer', 'per_course', 40, current_date - 30, null);

reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000e0b1');
select accept_contract((select id from tmp_ov where k = 'c1'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000e0b2');
select accept_contract((select id from tmp_ov where k = 'c2'));

-- Plan ab vor 21 Tagen, ein Slot am Wochentag von gestern (Termine: -1, -8, -15 Tage)
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000e0a1');
insert into tmp_ov
select 'plan', publish_course_plan(
  '00000000-0000-0000-0000-00000000e091',
  current_date - 21,
  jsonb_build_array(jsonb_build_object(
    'weekday', extract(isodow from (current_date - 1))::int,
    'start_time', '10:00',
    'end_time', '11:00',
    'course_type_id', '00000000-0000-0000-0000-00000000e093',
    'trainer_id', '00000000-0000-0000-0000-00000000e0b1'
  ))
);
insert into tmp_ov
select 'slot', id from course_plan_slots where course_plan_id = (select id from tmp_ov where k = 'plan') limit 1;

-- 1. Berechtigungen
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000e0c1');
select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 1, 'completed') $$,
  'not_authorized', 'Fremde dürfen keine überfälligen Termine erledigen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000e0b2');
select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 1, 'completed') $$,
  'not_authorized', 'Trainer:innen nutzen weiter das normale Eintragen'
);

-- 2. Plausibilität
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000e0a1');
select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date + 6, 'completed') $$,
  'not_overdue', 'Zukünftige Termine lassen sich nicht erledigen'
);
select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 2, 'completed') $$,
  'slot_date_mismatch', 'Datum muss zum Wochentag des Slots passen'
);
select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 1, 'planned') $$,
  'invalid_status', 'Nur gegeben oder ausgefallen'
);
select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 8, 'completed',
       '00000000-0000-0000-0000-00000000e0c1') $$,
  'trainer_not_cleared', 'Trainer:in ohne Vertrag geht nicht'
);

-- 3. Gegeben mit geplanter Trainer:in
insert into tmp_ov
select 's1', resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 1, 'completed', null, null, 12, 'nachgetragen');

select results_eq(
  $$ select trainer_id, logged_by, status, participant_count, is_substitution, review_status
     from course_sessions where id = (select id from tmp_ov where k = 's1') $$,
  $$ values ('00000000-0000-0000-0000-00000000e0b1'::uuid, '00000000-0000-0000-0000-00000000e0a1'::uuid,
             'completed'::text, 12, false, null::text) $$,
  'Eintrag gehört der geplanten Trainer:in, logged_by = Admin'
);

select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 1, 'cancelled') $$,
  'already_logged', 'Ein Termin lässt sich nur einmal erledigen'
);

select results_eq(
  $$ select status, logged_by_name from get_company_monitoring('00000000-0000-0000-0000-00000000e090', current_date - 1, current_date - 1, null) $$,
  $$ values ('completed'::text, 'Anna Admin'::text) $$,
  'Monitoring: nicht mehr überfällig, mit „Eingetragen von“'
);

-- 4. Gegeben durch andere Trainer:in: Vertretung, gilt als geprüft
insert into tmp_ov
select 's2', resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 8, 'completed',
  '00000000-0000-0000-0000-00000000e0b2');

select results_eq(
  $$ select trainer_id, is_substitution, review_status, reviewed_by
     from course_sessions where id = (select id from tmp_ov where k = 's2') $$,
  $$ values ('00000000-0000-0000-0000-00000000e0b2'::uuid, true, 'approved'::text, '00000000-0000-0000-0000-00000000e0a1'::uuid) $$,
  'Andere Trainer:in: Vertretung, vom Admin direkt geprüft'
);

-- 5. Ausgefallen: keine Teilnehmerzahl
insert into tmp_ov
select 's3', resolve_overdue_course((select id from tmp_ov where k = 'slot'), current_date - 15, 'cancelled', null, null, 7);

select results_eq(
  $$ select status, participant_count, trainer_id from course_sessions where id = (select id from tmp_ov where k = 's3') $$,
  $$ values ('cancelled'::text, null::integer, '00000000-0000-0000-0000-00000000e0b1'::uuid) $$,
  'Ausgefallen wird ohne Teilnehmerzahl gespeichert'
);

-- 6. Trainer:innen sehen, wer eingetragen hat
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000e0b1');
select is(
  (select logged_by_name from get_my_course_sessions(null, null) where id = (select id from tmp_ov where k = 's1')),
  'Anna Admin',
  'Trainer:in sieht „Eingetragen von Anna Admin“'
);
select is(
  (select count(*) from get_my_course_sessions(null, null)),
  2::bigint,
  'Trainer:in sieht beide für sie eingetragenen Termine'
);

-- Eigene Einträge zeigen keinen Hinweis
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000e091', '00000000-0000-0000-0000-00000000e093',
        current_date - 1, '18:00', '19:00', '00000000-0000-0000-0000-00000000e0b1', 'completed');
select is(
  (select logged_by_name from get_my_course_sessions(null, null) where start_time = '18:00'),
  null::text,
  'Selbst eingetragene Kurse haben kein „Eingetragen von“'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000e0b2');
select is(
  (select logged_by_name from get_my_course_sessions(null, null) where id = (select id from tmp_ov where k = 's2')),
  'Anna Admin',
  'Vertretung sieht ebenfalls, wer eingetragen hat'
);

-- 7. Kein direkter Aufruf ohne Login
reset role;
set local role anon;
select throws_ok(
  $$ select resolve_overdue_course(gen_random_uuid(), current_date - 1, 'completed') $$,
  '42501', null, 'anon darf die Funktion nicht ausführen'
);
reset role;

select is(
  (select count(*) from course_sessions where course_plan_slot_id = (select id from tmp_ov where k = 'slot')),
  3::bigint,
  'Genau drei Einträge für den Slot'
);

select * from finish();
rollback;
