-- pgTAP-Test für Push nach Kursende (Migration 20261129130000_course_end_push).
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(10);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000002a1', 'admin@push.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000002b1', 'trainer@push.test', 'authenticated', 'authenticated');
insert into companies (id, name) values ('00000000-0000-0000-0000-00000000a201', 'Push GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-00000000a201');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000b201', '00000000-0000-0000-0000-00000000a201', 'Studio Push');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000c201', '00000000-0000-0000-0000-00000000a201', 'Yoga', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Plan mit einem Kurs, der vor 20 Minuten (Europe/Berlin) geendet hat
insert into course_plans (id, studio_id, valid_from, status)
values ('00000000-0000-0000-0000-00000000d201', '00000000-0000-0000-0000-00000000b201', current_date - 30, 'active');
insert into course_plan_slots (id, course_plan_id, weekday, start_time, end_time, course_type_id, trainer_id)
values (
  '00000000-0000-0000-0000-00000000e201', '00000000-0000-0000-0000-00000000d201',
  extract(isodow from now() at time zone 'Europe/Berlin')::int,
  -- Kurz nach Mitternacht würde der Beginn auf den Vortag rutschen (Beginn > Ende); dann
  -- 00:00–00:01, die zeitabhängigen Prüfungen unten werden in diesem Fall übersprungen.
  case when (now() at time zone 'Europe/Berlin')::time >= '01:40'
    then ((now() at time zone 'Europe/Berlin') - interval '80 minutes')::time else '00:00'::time end,
  case when (now() at time zone 'Europe/Berlin')::time >= '01:40'
    then ((now() at time zone 'Europe/Berlin') - interval '20 minutes')::time else '00:01'::time end,
  '00000000-0000-0000-0000-00000000c201', '00000000-0000-0000-0000-0000000002b1'
);

select pg_temp.login('00000000-0000-0000-0000-0000000002b1');
select throws_ok($$ select save_push_subscription('http://unsicher', 'k', 'a') $$,
  'invalid_subscription', 'Nur https-Endpunkte');
select lives_ok($$ select save_push_subscription('https://push.example.test/abc', 'p256', 'auth', 'Test') $$,
  'Gerät abonnieren');
select is((select count(*)::int from push_subscriptions), 1, 'Eigenes Abo sichtbar');
select throws_ok($$ select * from get_due_course_pushes() $$, '42501', null,
  'Fällige Pushes nur für service_role');
reset role;

-- Zeitabhängige Prüfungen nur, wenn der Kurs nicht über Mitternacht fällt
select case when (now() at time zone 'Europe/Berlin')::time >= '01:40' then
  is((select count(*)::int from get_due_course_pushes() where trainer_id = '00000000-0000-0000-0000-0000000002b1'), 1,
     'Kurs vor 20 Minuten beendet: Push fällig')
else skip('Kurz nach Mitternacht nicht prüfbar', 1) end;

select mark_course_push_sent('00000000-0000-0000-0000-00000000e201', (now() at time zone 'Europe/Berlin')::date,
  '00000000-0000-0000-0000-0000000002b1');
select is((select count(*)::int from get_due_course_pushes() where trainer_id = '00000000-0000-0000-0000-0000000002b1'), 0,
  'Nach dem Senden nicht noch einmal');

delete from course_push_log;
select pg_temp.login('00000000-0000-0000-0000-0000000002b1');
select lives_ok($$ select set_push_course_end(false) $$, 'Schalter im Profil ausschalten');
reset role;
select is((select count(*)::int from get_due_course_pushes() where trainer_id = '00000000-0000-0000-0000-0000000002b1'), 0,
  'Ausgeschaltet: kein Push');

update profiles set push_course_end = true where id = '00000000-0000-0000-0000-0000000002b1';
insert into course_sessions (studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time, trainer_id, status)
select '00000000-0000-0000-0000-00000000b201', id, course_type_id, (now() at time zone 'Europe/Berlin')::date,
       start_time, end_time, trainer_id, 'completed'
from course_plan_slots where id = '00000000-0000-0000-0000-00000000e201';
select is((select count(*)::int from get_due_course_pushes() where trainer_id = '00000000-0000-0000-0000-0000000002b1'), 0,
  'Schon erfasst: kein Push');

select is(course_push_dispatch(), false, 'Ohne Vault-Secrets wird nichts aufgerufen');

select * from finish();
rollback;
