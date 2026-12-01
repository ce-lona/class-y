-- pgTAP-Test: Admins tragen Kurse ohne Plan-Termin für Trainer:innen ein
-- (Migration 20261201125000_admin_log_course_for_trainer). Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(16);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-00000000f0a1', 'admin@adminlog.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000f0a2', 'koord@adminlog.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000f0b1', 'sabine@adminlog.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000f0b2', 'tom@adminlog.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000f0c1', 'outsider@adminlog.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Anna Admin' where id = '00000000-0000-0000-0000-00000000f0a1';
update profiles set full_name = 'Kora Koord' where id = '00000000-0000-0000-0000-00000000f0a2';
update profiles set full_name = 'Sabine M.' where id = '00000000-0000-0000-0000-00000000f0b1';

insert into companies (id, name) values ('00000000-0000-0000-0000-00000000f090', 'Adminlog GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-00000000f0a1', '00000000-0000-0000-0000-00000000f090');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f090', 'Studio Nord'),
  ('00000000-0000-0000-0000-00000000f092', '00000000-0000-0000-0000-00000000f090', 'Studio Süd');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-00000000f0a2', '00000000-0000-0000-0000-00000000f091');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000f093', '00000000-0000-0000-0000-00000000f090', 'Pilates', 60);
insert into company_course_settings (company_id, review_deviations)
values ('00000000-0000-0000-0000-00000000f090', true);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create temp table tmp_al (k text primary key, id uuid);
grant all on tmp_al to authenticated;

select pg_temp.login('00000000-0000-0000-0000-00000000f0a1');
insert into tmp_al
select 'c1', offer_contract('00000000-0000-0000-0000-00000000f090', 'sabine@adminlog.test', 'freelancer', 'per_course', 50, current_date - 30, null);
insert into tmp_al
select 'c2', offer_contract('00000000-0000-0000-0000-00000000f090', 'tom@adminlog.test', 'freelancer', 'per_course', 40, current_date - 30, null);
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000f0b1');
select accept_contract((select id from tmp_al where k = 'c1'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000f0b2');
select accept_contract((select id from tmp_al where k = 'c2'));

-- Kursplan, damit Kurse ohne Plan-Termin als Abweichung gelten (Prüfliste).
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000f0a1');
select publish_course_plan(
  '00000000-0000-0000-0000-00000000f091',
  current_date - 21,
  jsonb_build_array(jsonb_build_object(
    'weekday', extract(isodow from (current_date - 1))::int,
    'start_time', '10:00',
    'end_time', '11:00',
    'course_type_id', '00000000-0000-0000-0000-00000000f093',
    'trainer_id', '00000000-0000-0000-0000-00000000f0b1'
  ))
);

-- 1. Berechtigungen
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000f0c1');
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
       current_date - 1, '18:00', '19:00', '00000000-0000-0000-0000-00000000f093') $$,
  'not_authorized', 'Fremde dürfen keine Kurse für andere eintragen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000f0b1');
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
       current_date - 1, '18:00', '19:00', '00000000-0000-0000-0000-00000000f093') $$,
  'not_authorized', 'Trainer:innen nutzen weiter das normale Eintragen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000f0a2');
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f092', '00000000-0000-0000-0000-00000000f0b1',
       current_date - 1, '18:00', '19:00', '00000000-0000-0000-0000-00000000f093') $$,
  'not_authorized', 'Studio-Admins nur für ihre eigenen Studios'
);

-- 2. Plausibilität
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
       current_date + 1, '10:00', '11:00', '00000000-0000-0000-0000-00000000f093') $$,
  'course_not_started', 'Gegeben erst ab Kursbeginn'
);
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
       current_date - 1, '19:00', '18:00', '00000000-0000-0000-0000-00000000f093') $$,
  'invalid_time_range', 'Ende nach Beginn'
);
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0c1',
       current_date - 1, '18:00', '19:00', '00000000-0000-0000-0000-00000000f093') $$,
  'trainer_not_cleared', 'Trainer:in ohne Vereinbarung geht nicht'
);
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
       current_date - 1, '18:00', '19:00', null) $$,
  'course_type_required', 'Kurstyp ist Pflicht'
);

-- 3. Studio-Admin trägt ein: Eintrag gehört der Trainer:in, gilt als geprüft
insert into tmp_al
select 's1', log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
  current_date - 1, '18:00', '19:00', '00000000-0000-0000-0000-00000000f093', 14, 'Zusatzkurs');

select results_eq(
  $$ select trainer_id, logged_by, status, participant_count, course_plan_slot_id, is_substitution,
            review_reasons, review_status, notes
     from course_sessions where id = (select id from tmp_al where k = 's1') $$,
  $$ values ('00000000-0000-0000-0000-00000000f0b1'::uuid, '00000000-0000-0000-0000-00000000f0a2'::uuid,
             'completed'::text, 14, null::uuid, false, array['adhoc']::text[], 'approved'::text, 'Zusatzkurs'::text) $$,
  'Eintrag gehört der Trainer:in, logged_by = Studio-Admin, direkt geprüft'
);

select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
       current_date - 1, '18:00', '19:00', '00000000-0000-0000-0000-00000000f093') $$,
  'already_logged', 'Gleicher Kurs lässt sich nicht doppelt eintragen'
);

-- 4. Company-Admin für ein anderes Studio
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000f0a1');
select lives_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f092', '00000000-0000-0000-0000-00000000f0b1',
       current_date - 2, '09:00', '10:00', '00000000-0000-0000-0000-00000000f093', 8) $$,
  'Company-Admin trägt für jedes Studio der Firma ein'
);

select results_eq(
  $$ select status, is_ad_hoc, logged_by_name from get_company_monitoring('00000000-0000-0000-0000-00000000f090',
       current_date - 1, current_date - 1, null) where session_id = (select id from tmp_al where k = 's1') $$,
  $$ values ('completed'::text, true, 'Kora Koord'::text) $$,
  'Kursliste zeigt den Kurs als Ad-hoc mit „Eingetragen von“'
);

-- 4b. Team Teach: zweite Person bekommt eigenen Eintrag, nur wenn die Firma Team Teach erlaubt
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
       current_date - 3, '18:00', '19:00', '00000000-0000-0000-0000-00000000f093', null, null,
       '00000000-0000-0000-0000-00000000f0b2') $$,
  'team_teach_disabled', 'Team Teach nur, wenn die Firma es erlaubt'
);

reset role;
update company_course_settings set team_teach = true where company_id = '00000000-0000-0000-0000-00000000f090';
select pg_temp.login('00000000-0000-0000-0000-00000000f0a1');
insert into tmp_al
select 'tt', log_course_for_trainer('00000000-0000-0000-0000-00000000f091', '00000000-0000-0000-0000-00000000f0b1',
  current_date - 3, '18:00', '19:00', '00000000-0000-0000-0000-00000000f093', 12, null,
  '00000000-0000-0000-0000-00000000f0b2');

reset role;
select results_eq(
  $$ select trainer_id, (team_teach_of is not null), participant_count, review_status
     from course_sessions
     where date = current_date - 3 and studio_id = '00000000-0000-0000-0000-00000000f091'
     order by trainer_id $$,
  $$ values ('00000000-0000-0000-0000-00000000f0b1'::uuid, false, 12, 'approved'::text),
            ('00000000-0000-0000-0000-00000000f0b2'::uuid, true, 12, 'approved'::text) $$,
  'Team Teach: zwei Einträge, die zweite Person im Team-Teach-Modell, beide geprüft'
);
select is(
  (select status from team_teach_invites where session_id = (select id from tmp_al where k = 'tt')),
  'accepted',
  'Team-Teach-Einladung ist als angenommen hinterlegt'
);

-- 5. Trainer:in sieht, wer eingetragen hat
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000f0b1');
select is(
  (select logged_by_name from get_my_course_sessions(null, null) where id = (select id from tmp_al where k = 's1')),
  'Kora Koord',
  'Trainer:in sieht „Eingetragen von Kora Koord“'
);

-- 6. Kein Aufruf ohne Login
reset role;
set local role anon;
select throws_ok(
  $$ select log_course_for_trainer(gen_random_uuid(), gen_random_uuid(), current_date - 1, '18:00', '19:00', gen_random_uuid()) $$,
  '42501', null, 'anon darf die Funktion nicht ausführen'
);
reset role;

select * from finish();
rollback;
