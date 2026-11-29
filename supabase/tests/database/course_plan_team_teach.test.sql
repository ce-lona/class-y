-- pgTAP-Test für Team Teach im Kursplan (Migration 20261129233000): zweite Trainer:in im Slot,
-- Abgleich beim Eintragen (Vertretung, Prüfliste), Überfällig-Erkennung und Abrechnungskategorie.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(23);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000008a1', 'admin@ttplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b1', 'brit@ttplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b2', 'kay@ttplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b3', 'agnes@ttplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008c1', 'outsider@ttplan.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Brit B.' where id = '00000000-0000-0000-0000-0000000008b1';
update profiles set full_name = 'Kay A.' where id = '00000000-0000-0000-0000-0000000008b2';
update profiles set full_name = 'Agnes B.' where id = '00000000-0000-0000-0000-0000000008b3';

insert into companies (id, name) values ('00000000-0000-0000-0000-00000000a8a8', 'TT Plan GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000a8a8');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000b8b8', '00000000-0000-0000-0000-00000000a8a8', 'City Nord');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000c8c1', '00000000-0000-0000-0000-00000000a8a8', 'BODY PUMP', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Slot liegt auf dem heutigen Wochentag, Einträge auf Vorwochen-Terminen.
create function pg_temp.slots(p_partner uuid, p_trainer uuid default '00000000-0000-0000-0000-0000000008b1')
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'weekday', extract(isodow from current_date)::int,
    'start_time', '17:00', 'end_time', '18:00',
    'course_type_id', '00000000-0000-0000-0000-00000000c8c1',
    'trainer_id', p_trainer,
    'team_teach_trainer_id', p_partner));
$$;

create function pg_temp.log(p_trainer uuid, p_days int) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
  values ('00000000-0000-0000-0000-00000000b8b8', (select id from tmp_t where k = 'slot'), current_date - p_days,
          '17:00', '18:00', p_trainer, 'completed')
  returning id into v_id;
  return v_id;
end;
$$;

create temp table tmp_t (k text primary key, id uuid);
grant all on tmp_t to authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
insert into tmp_t select 'c1', offer_contract('00000000-0000-0000-0000-00000000a8a8', 'brit@ttplan.test', 'freelancer', 'hourly', 30, current_date - 60, null);
insert into tmp_t select 'c2', offer_contract('00000000-0000-0000-0000-00000000a8a8', 'kay@ttplan.test', 'freelancer', 'hourly', 25, current_date - 60, null);
insert into tmp_t select 'c3', offer_contract('00000000-0000-0000-0000-00000000a8a8', 'agnes@ttplan.test', 'freelancer', 'hourly', 28, current_date - 60, null);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
select accept_contract((select id from tmp_t where k = 'c1'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
select accept_contract((select id from tmp_t where k = 'c2'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b3');
select accept_contract((select id from tmp_t where k = 'c3'));

-- ─── Plan mit zweiter Trainer:in ────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');

select throws_ok(
  $$ select publish_course_plan('00000000-0000-0000-0000-00000000b8b8', current_date - 60,
       pg_temp.slots('00000000-0000-0000-0000-0000000008b2')) $$,
  'P0001', 'team_teach_disabled',
  'Ohne „Team Teach erlauben“ keine zweite Trainer:in im Plan'
);

insert into company_course_settings (company_id, team_teach, review_deviations, review_time_tolerance_min, review_hold_unreviewed)
values ('00000000-0000-0000-0000-00000000a8a8', true, true, 10, false);

select throws_ok(
  $$ select publish_course_plan('00000000-0000-0000-0000-00000000b8b8', current_date - 60,
       pg_temp.slots('00000000-0000-0000-0000-0000000008b1')) $$,
  'P0001', 'team_teach_invalid',
  'Zweite Trainer:in muss eine andere Person sein'
);

select throws_ok(
  $$ select publish_course_plan('00000000-0000-0000-0000-00000000b8b8', current_date - 60,
       pg_temp.slots('00000000-0000-0000-0000-0000000008c1')) $$,
  'P0001', 'trainer_without_active_contract',
  'Zweite Trainer:in braucht einen aktiven Vertrag'
);

insert into tmp_t select 'plan', publish_course_plan('00000000-0000-0000-0000-00000000b8b8', current_date - 60,
  pg_temp.slots('00000000-0000-0000-0000-0000000008b2'));
insert into tmp_t select 'slot', id from course_plan_slots where course_plan_id = (select id from tmp_t where k = 'plan');

select is(
  (select trainer_name || ' + ' || team_teach_trainer_name
   from get_plan_slots_detailed((select id from tmp_t where k = 'plan'))),
  'Brit B. + Kay A.',
  'Plan liefert beide Trainer:innen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');

select is(
  (select scheduled_trainer_name || ' + ' || team_teach_trainer_name || '|' || (team_teach_trainer_id = auth.uid())::text
   from get_trainer_studio_slots()),
  'Brit B. + Kay A.|true',
  'Kay sieht den Slot als eigenen (zweite Trainer:in)'
);

-- ─── Nur Kay trägt ein ──────────────────────────────────────────
insert into tmp_t select 's_kay', pg_temp.log('00000000-0000-0000-0000-0000000008b2', 7);

select is(
  (select is_substitution::text || '|' || array_to_string(review_reasons, ',') || '|' || coalesce(review_status, '-')
   from course_sessions where id = (select id from tmp_t where k = 's_kay')),
  'false||-',
  'Zweite Trainer:in trägt allein ein: keine Vertretung, nichts zu prüfen'
);

select is(
  (select scheduled_trainer_name from get_my_course_sessions(current_date - 7, current_date - 7)),
  null,
  'Kein „Vertretung für“ bei Kays eigenem Eintrag'
);

-- ─── Brit trägt ein und lädt Kay ein ────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
insert into tmp_t select 's_brit', pg_temp.log('00000000-0000-0000-0000-0000000008b1', 21);
insert into tmp_t select 'inv_kay', invite_team_teach((select id from tmp_t where k = 's_brit'), '00000000-0000-0000-0000-0000000008b2');

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
select respond_team_teach((select id from tmp_t where k = 'inv_kay'), true);

select is(
  (select is_substitution::text || '|' || array_to_string(review_reasons, ',') || '|' || coalesce(review_status, '-')
   from course_sessions where team_teach_of = (select id from tmp_t where k = 's_brit')),
  'false||-',
  'Team Teach laut Plan (Kay bestätigt Brits Anfrage) ist keine Abweichung'
);

-- Brits Eintrag liest nur die Datenbank selbst (Kay sieht per RLS nur eigene Einträge).
reset role;
select is(
  (select array_to_string(review_reasons, ',') || '|' || coalesce(review_status, '-')
   from course_sessions where id = (select id from tmp_t where k = 's_brit')),
  '|-',
  'Brits eigener Eintrag ist planmäßig'
);

-- ─── Beide tragen unabhängig voneinander ein ────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
insert into tmp_t select 's_brit2', pg_temp.log('00000000-0000-0000-0000-0000000008b1', 42);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
insert into tmp_t select 's_kay2', pg_temp.log('00000000-0000-0000-0000-0000000008b2', 42);

reset role;
select is(
  (select count(*) from course_sessions
   where id in ((select id from tmp_t where k = 's_brit2'), (select id from tmp_t where k = 's_kay2'))
     and not is_substitution and review_status is null),
  2::bigint,
  'Beide tragen selbst ein: zwei planmäßige Einträge'
);

-- ─── Echte Vertretung durch eine dritte Person ──────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b3');
insert into tmp_t select 's_agnes', pg_temp.log('00000000-0000-0000-0000-0000000008b3', 28);

select is(
  (select is_substitution::text || '|' || array_to_string(review_reasons, ',') || '|' || review_status
   from course_sessions where id = (select id from tmp_t where k = 's_agnes')),
  'true|trainer|pending',
  'Dritte Person im Team-Teach-Slot ist weiterhin eine Vertretung'
);

select is(
  (select scheduled_trainer_name from get_my_course_sessions(current_date - 28, current_date - 28)),
  'Brit B.',
  'Vertretung zeigt die eingeplante Trainer:in'
);

-- ─── Team Teach mit einer dritten Person ────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
insert into tmp_t select 's_brit3', pg_temp.log('00000000-0000-0000-0000-0000000008b1', 35);
insert into tmp_t select 'inv_agnes', invite_team_teach((select id from tmp_t where k = 's_brit3'), '00000000-0000-0000-0000-0000000008b3');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b3');
select respond_team_teach((select id from tmp_t where k = 'inv_agnes'), true);

select is(
  (select is_substitution::text || '|' || array_to_string(review_reasons, ',')
   from course_sessions where team_teach_of = (select id from tmp_t where k = 's_brit3')),
  'false|team_teach',
  'Team Teach mit jemandem, der nicht im Slot steht, bleibt auf der Prüfliste'
);

-- ─── Überfällig ─────────────────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');

select is(
  (select count(*) from get_company_monitoring('00000000-0000-0000-0000-00000000a8a8', current_date - 7, current_date - 7)
   where status = 'overdue'),
  0::bigint,
  'Von einer der beiden eingetragen: nicht überfällig'
);

select is(
  (select count(*) from get_company_monitoring('00000000-0000-0000-0000-00000000a8a8', current_date - 14, current_date - 14)
   where status = 'overdue'),
  1::bigint,
  'Gar nicht eingetragen: einmal überfällig'
);

select is(
  (select is_substitution::text from get_company_monitoring('00000000-0000-0000-0000-00000000a8a8', current_date - 7, current_date - 7)
   where session_id = (select id from tmp_t where k = 's_kay')),
  'false',
  'Monitoring: Kays Eintrag ist keine Vertretung'
);

-- ─── Abrechnung ─────────────────────────────────────────────────
-- Ungeprüfte Kurse werden bis zur Freigabe zurückgehalten (20261130202000_no_time_tolerance):
-- Agnes' Vertretung erst freigeben.
select review_course_sessions(array[(select id from tmp_t where k = 's_agnes')], 'approved', null);
reset role;

select is(
  (select string_agg(category || ':' || coalesce(substituted_trainer_name, '-'), ',' order by course_date)
   from billing_export_rows('00000000-0000-0000-0000-00000000a8a8', current_date - 60, current_date,
        array['00000000-0000-0000-0000-00000000b8b8']::uuid[], '00000000-0000-0000-0000-0000000008b2')
   where session_id is not null),
  'given:-,given:-,given:-',
  'Abrechnung: Kays Einträge (selbst, unabhängig, per Team Teach) sind „gegeben“, keine Vertretung'
);

select is(
  (select category || ':' || substituted_trainer_name
   from billing_export_rows('00000000-0000-0000-0000-00000000a8a8', current_date - 60, current_date,
        array['00000000-0000-0000-0000-00000000b8b8']::uuid[], '00000000-0000-0000-0000-0000000008b3')
   where session_id = (select id from tmp_t where k = 's_agnes')),
  'substitution:Brit B.',
  'Abrechnung: echte Vertretung bleibt Vertretung'
);

-- ─── Ohne zweite Trainer:in bleibt alles wie bisher ─────────────
select throws_ok(
  $$ insert into course_plan_slots (course_plan_id, weekday, start_time, end_time, course_type_id, team_teach_trainer_id, is_special)
     values ((select id from tmp_t where k = 'plan'), 1, '08:00', '09:00', null, '00000000-0000-0000-0000-0000000008b2', true) $$,
  '23514', null,
  'Zweite Trainer:in nur zusammen mit einer ersten'
);

-- ─── DSGVO: zweite Trainer:in wie erste (Migration 20261130112000) ─
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');

select is(
  (select string_agg(x ->> 'role', ',')
   from jsonb_array_elements(export_user_data('00000000-0000-0000-0000-0000000008b2') -> 'course_plan_slots') x),
  'team_teach',
  'Datenauskunft: Kay hat den Slot, Rolle Team Teach'
);

select is(
  (select string_agg(x ->> 'role', ',')
   from jsonb_array_elements(export_user_data('00000000-0000-0000-0000-0000000008b1') -> 'course_plan_slots') x),
  'trainer',
  'Datenauskunft: Brit hat den Slot, Rolle Trainer:in'
);

select is(
  (select delete_blocked_reason from get_company_people('00000000-0000-0000-0000-00000000a8a8')
   where user_id = '00000000-0000-0000-0000-0000000008b2'),
  'active_plan',
  'Personenliste: Kay steht im aktiven Kursplan'
);

select throws_ok(
  $$ select admin_delete_user('00000000-0000-0000-0000-0000000008b2') $$,
  'user_in_active_course_plan',
  'Zweite Trainer:in im aktiven Plan kann nicht gelöscht werden'
);

select * from finish();
rollback;
