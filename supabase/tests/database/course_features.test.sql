-- pgTAP-Test für Teilnehmerzahl, Kursspecials, Team Teach und Prüfliste
-- (Migrationen 20261129150000 bis 20261129153000). Läuft in einer Transaktion und wird
-- zurückgerollt.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(34);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000007a1', 'admin@features.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a2', 'coord@features.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b1', 'sabine@features.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b2', 'marco@features.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007c1', 'outsider@features.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Sabine K.' where id = '00000000-0000-0000-0000-0000000007b1';
update profiles set full_name = 'Marco T.' where id = '00000000-0000-0000-0000-0000000007b2';

insert into companies (id, name) values ('00000000-0000-0000-0000-00000000a7a7', 'Features GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000a7a7');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000b7b7', '00000000-0000-0000-0000-00000000a7a7', 'Studio Mitte');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000b7b7');
insert into course_types (id, company_id, name, default_duration_min)
values
  ('00000000-0000-0000-0000-00000000c7c1', '00000000-0000-0000-0000-00000000a7a7', 'Yoga Flow', 60),
  ('00000000-0000-0000-0000-00000000c7c2', '00000000-0000-0000-0000-00000000a7a7', 'HIIT', 45);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create temp table tmp_f (k text primary key, id uuid);
grant all on tmp_f to authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
insert into tmp_f select 'c1', offer_contract('00000000-0000-0000-0000-00000000a7a7', 'sabine@features.test', 'freelancer', 'hourly', 30, current_date, null);
insert into tmp_f select 'c2', offer_contract('00000000-0000-0000-0000-00000000a7a7', 'marco@features.test', 'freelancer', 'hourly', 30, current_date, null);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');
select accept_contract((select id from tmp_f where k = 'c1'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');
select accept_contract((select id from tmp_f where k = 'c2'));

-- ─── Kursspecials im Plan ───────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');

select throws_ok(
  $$ select publish_course_plan('00000000-0000-0000-0000-00000000b7b7', current_date,
       '[{"weekday":1,"start_time":"18:00","end_time":"19:00","course_type_id":"00000000-0000-0000-0000-00000000c7c1"}]'::jsonb) $$,
  'P0001', 'slot_incomplete',
  'Regulärer Slot braucht Kurstyp und Trainer:in'
);

insert into tmp_f
select 'plan', publish_course_plan(
  '00000000-0000-0000-0000-00000000b7b7',
  current_date,
  '[{"weekday":1,"start_time":"18:00","end_time":"19:00","course_type_id":"00000000-0000-0000-0000-00000000c7c1","trainer_id":"00000000-0000-0000-0000-0000000007b1"},
    {"weekday":6,"start_time":"14:00","end_time":"16:00","is_special":true,"title":"Samstags-Special"}]'::jsonb
);
insert into tmp_f select 'slot', id from course_plan_slots
  where course_plan_id = (select id from tmp_f where k = 'plan') and not is_special;
insert into tmp_f select 'special', id from course_plan_slots
  where course_plan_id = (select id from tmp_f where k = 'plan') and is_special;

select is(
  (select title || '|' || coalesce(course_type_name, '-') || '|' || coalesce(trainer_email, '-')
   from get_plan_slots_detailed((select id from tmp_f where k = 'plan')) where is_special),
  'Samstags-Special|-|-',
  'Special ohne Kurstyp und Trainer:in wird mit Titel gelistet'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');

select is(
  (select count(*) from get_trainer_studio_slots() where is_special and scheduled_trainer_id is null),
  1::bigint,
  'Freigegebene Trainer:innen sehen das offene Special'
);

select throws_ok(
  $$ insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
     values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'special'), current_date,
             '14:00', '16:00', '00000000-0000-0000-0000-0000000007b2', 'completed') $$,
  'P0001', 'course_type_required',
  'Special ohne Kurstyp: beim Eintragen muss ein Kurstyp gewählt werden'
);

insert into course_sessions (studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time, trainer_id, is_substitution, status)
values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'special'),
        '00000000-0000-0000-0000-00000000c7c2', current_date, '14:00', '16:00',
        '00000000-0000-0000-0000-0000000007b2', true, 'completed');

select is(
  (select is_substitution::text || '|' || course_type_id::text from course_sessions
   where course_plan_slot_id = (select id from tmp_f where k = 'special')),
  'false|00000000-0000-0000-0000-00000000c7c2',
  'Befülltes Special ist keine Vertretung und behält den gewählten Kurstyp'
);

-- ─── Teilnehmerzahl ─────────────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');

select is(
  (select participants_mode from get_trainer_studios()),
  'off',
  'Standard: Teilnehmerzahl wird nicht erfasst'
);

select throws_ok(
  $$ insert into company_course_settings (company_id, participants_mode)
     values ('00000000-0000-0000-0000-00000000a7a7', 'required') $$,
  '42501', null,
  'Trainer:in kann die Einstellung nicht ändern'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
insert into company_course_settings (company_id, participants_mode)
values ('00000000-0000-0000-0000-00000000a7a7', 'required');

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');

select is(
  (select participants_mode from get_trainer_studios()),
  'required',
  'Trainer:in sieht die Company-Einstellung'
);

select throws_ok(
  $$ insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
     values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'slot'), current_date,
             '18:00', '19:00', '00000000-0000-0000-0000-0000000007b1', 'completed') $$,
  'P0001', 'participants_required',
  'Pflichtfeld: gegebener Kurs ohne Teilnehmerzahl wird abgelehnt'
);

select lives_ok(
  $$ insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
     values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'slot'), current_date - 7,
             '18:00', '19:00', '00000000-0000-0000-0000-0000000007b1', 'cancelled') $$,
  'Ausgefallener Kurs braucht keine Teilnehmerzahl'
);

insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status, participant_count)
values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'slot'), current_date,
        '18:00', '19:00', '00000000-0000-0000-0000-0000000007b1', 'completed', 24);
insert into tmp_f select 's_sabine', id from course_sessions
  where trainer_id = '00000000-0000-0000-0000-0000000007b1' and date = current_date;

select is(
  (select participant_count from get_my_course_sessions(current_date, current_date)),
  24,
  'Teilnehmerzahl steht in den eigenen Kursen'
);

-- ─── Prüfliste ──────────────────────────────────────────────────
select is(
  (select review_status from course_sessions where id = (select id from tmp_f where k = 's_sabine')),
  null,
  'Prüfung ausgeschaltet: kein Prüfstatus'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
update company_course_settings
set review_deviations = true, review_time_tolerance_min = 10, participants_mode = 'optional', team_teach = true
where company_id = '00000000-0000-0000-0000-00000000a7a7';

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');

-- Marco gibt Sabines Slot nächste Woche ohne Vertretungsanfrage
insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'slot'), current_date + 7,
        '18:00', '19:00', '00000000-0000-0000-0000-0000000007b2', 'completed');
insert into tmp_f select 's_marco', id from course_sessions
  where trainer_id = '00000000-0000-0000-0000-0000000007b2' and date = current_date + 7;

select is(
  (select review_status || ':' || array_to_string(review_reasons, ',') from course_sessions
   where id = (select id from tmp_f where k = 's_marco')),
  'pending:trainer',
  'Andere Trainer:in als im Plan landet auf der Prüfliste'
);

-- Ad-hoc mit anderer Dauer
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000b7b7', '00000000-0000-0000-0000-00000000c7c2', current_date + 1,
        '12:00', '12:45', '00000000-0000-0000-0000-0000000007b2', 'completed');

select is(
  (select array_to_string(review_reasons, ',') from course_sessions
   where trainer_id = '00000000-0000-0000-0000-0000000007b2' and date = current_date + 1),
  'adhoc',
  'Kurs ohne Plan-Slot landet auf der Prüfliste'
);

-- Befülltes Special in der vorgegebenen Zeit ist planmäßig
insert into course_sessions (studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'special'),
        '00000000-0000-0000-0000-00000000c7c1', current_date + 7, '14:00', '16:00',
        '00000000-0000-0000-0000-0000000007b2', 'completed');

select is(
  (select review_status from course_sessions
   where course_plan_slot_id = (select id from tmp_f where k = 'special') and date = current_date + 7),
  null,
  'Befülltes Special ist keine Abweichung'
);

select throws_ok(
  $$ update course_sessions set review_status = 'approved' where id = (select id from tmp_f where k = 's_marco') $$,
  'P0001', 'review_readonly',
  'Trainer:in kann den Prüfstatus nicht selbst setzen'
);

-- Sabine: eigener Slot, 15 Minuten länger
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');
insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'slot'), current_date + 14,
        '18:00', '19:15', '00000000-0000-0000-0000-0000000007b1', 'completed');

select is(
  (select array_to_string(review_reasons, ',') from course_sessions
   where trainer_id = '00000000-0000-0000-0000-0000000007b1' and date = current_date + 14),
  'time',
  'Ende weicht mehr als 10 Minuten ab'
);

-- Studio-Admin sieht und bestätigt
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a2');

select is(
  (select count(*) from get_course_reviews('00000000-0000-0000-0000-00000000a7a7', 'pending')),
  3::bigint,
  'Studio-Admin sieht die offenen Prüfungen seines Studios'
);

select is(
  review_course_sessions(array[(select id from tmp_f where k = 's_marco')], 'approved', null),
  1,
  'Studio-Admin bestätigt eine Abweichung'
);

select is(
  (select review_status || '|' || plan_trainer_name from get_course_reviews('00000000-0000-0000-0000-00000000a7a7', 'approved')),
  'approved|Sabine K.',
  'Bestätigter Kurs mit Plan-Trainer:in in der Liste'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007c1');
select throws_ok(
  $$ select review_course_sessions(array[(select id from tmp_f where k = 's_marco')], 'rejected', null) $$,
  'P0001', 'not_authorized',
  'Außenstehende können nicht prüfen'
);

-- Abrechnung: abgelehnt = nicht abrechnen, ungeprüft = zurückhalten
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
select review_course_sessions(
  array(select id from course_sessions where trainer_id = '00000000-0000-0000-0000-0000000007b2' and date = current_date + 1),
  'rejected', 'Nicht abgesprochen'
);

select is(
  (select string_agg(category, ',' order by course_date) from get_billing_export(
     '00000000-0000-0000-0000-00000000a7a7', current_date + 1, 'company', null, '00000000-0000-0000-0000-0000000007b2')
   where course_date = current_date + 1),
  'rejected',
  'Abgelehnter Kurs wird nicht abgerechnet'
);

select is(
  (select category from get_billing_export(
     '00000000-0000-0000-0000-00000000a7a7', current_date + 14, 'company', null, '00000000-0000-0000-0000-0000000007b1')
   where course_date = current_date + 14),
  'review_pending',
  'Ungeprüfter Kurs wird zurückgehalten'
);

-- Änderung durch die Trainer:in setzt die Prüfung zurück
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');
update course_sessions set end_time = '19:30' where id = (select id from tmp_f where k = 's_marco');

select is(
  (select review_status || ':' || array_to_string(review_reasons, ',') from course_sessions
   where id = (select id from tmp_f where k = 's_marco')),
  'pending:trainer,time',
  'Geänderter Kurs muss neu geprüft werden'
);

-- ─── Team Teach ─────────────────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');

select throws_ok(
  $$ select invite_team_teach((select id from tmp_f where k = 's_sabine'), '00000000-0000-0000-0000-0000000007c1') $$,
  'P0001', 'partner_not_allowed',
  'Nur für das Studio freigegebene Kolleg:innen'
);

insert into tmp_f select 'invite', invite_team_teach((select id from tmp_f where k = 's_sabine'), '00000000-0000-0000-0000-0000000007b2');

select throws_ok(
  $$ insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status, team_teach_of)
     values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'slot'), current_date + 21,
             '18:00', '19:00', '00000000-0000-0000-0000-0000000007b1', 'completed', (select id from tmp_f where k = 's_sabine')) $$,
  'P0001', 'team_teach_readonly',
  'Team Teach entsteht nur über die Einladung'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');

select is(
  (select lead_name from get_my_team_teach_invites()),
  'Sabine K.',
  'Marco sieht die Einladung von Sabine'
);

select respond_team_teach((select id from tmp_f where k = 'invite'), true);

select is(
  (select is_substitution::text || '|' || participant_count::text || '|' || team_teach_lead_name
   from get_my_course_sessions(current_date, current_date) where team_teach_lead_name is not null),
  'false|24|Sabine K.',
  'Angenommen: eigener Eintrag für Marco, keine Vertretung, Teilnehmerzahl übernommen'
);

select is(
  (select review_status || ':' || array_to_string(review_reasons, ',') from course_sessions
   where trainer_id = '00000000-0000-0000-0000-0000000007b2' and date = current_date and team_teach_of is not null),
  'pending:team_teach',
  'Team Teach landet bei eingeschalteter Prüfung auf der Prüfliste'
);

select throws_ok(
  $$ select respond_team_teach((select id from tmp_f where k = 'invite'), true) $$,
  'P0001', 'already_answered',
  'Einladung lässt sich nur einmal beantworten'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');

select is(
  (select team_teach_partner_name || '|' || team_teach_status
   from get_my_course_sessions(current_date, current_date)),
  'Marco T.|accepted',
  'Sabine sieht, dass Marco angenommen hat'
);

-- ─── „Gegeben“ erst ab Kursbeginn ───────────────────────────────
set local class_y.allow_future_completed = 'off';

select throws_ok(
  $$ insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
     values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'slot'), current_date + 28,
             '18:00', '19:00', '00000000-0000-0000-0000-0000000007b1', 'completed') $$,
  'P0001', 'course_not_started',
  'Kurs in der Zukunft kann nicht als gegeben eingetragen werden'
);

select lives_ok(
  $$ insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
     values ('00000000-0000-0000-0000-00000000b7b7', (select id from tmp_f where k = 'slot'), current_date + 28,
             '18:00', '19:00', '00000000-0000-0000-0000-0000000007b1', 'planned') $$,
  'Kurs in der Zukunft kann als geplant eingetragen werden'
);

select throws_ok(
  $$ update course_sessions set status = 'completed'
     where trainer_id = '00000000-0000-0000-0000-0000000007b1' and date = current_date + 28 $$,
  'P0001', 'course_not_started',
  'Geplanter Kurs wird erst ab Beginn bestätigt'
);

select * from finish();
rollback;
