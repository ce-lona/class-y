-- pgTAP-Test: Ad-hoc-Kurs von der Prüfliste in den Kursplan übernehmen
-- (Migration 20261130090000). Läuft in einer Transaktion und wird zurückgerollt.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(17);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000008a1', 'admin@adhocplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008a2', 'coord@adhocplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b1', 'sabine@adhocplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b2', 'marco@adhocplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008c1', 'outsider@adhocplan.test', 'authenticated', 'authenticated');

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000a8a8', 'Adhoc GmbH'),
  ('00000000-0000-0000-0000-00000000a8a9', 'Andere GmbH');
insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000a8a8'),
  ('00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-00000000a8a9');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000b8b8', '00000000-0000-0000-0000-00000000a8a8', 'Studio Mitte');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-0000000008a2', '00000000-0000-0000-0000-00000000b8b8');
insert into course_types (id, company_id, name, default_duration_min) values
  ('00000000-0000-0000-0000-00000000c8c1', '00000000-0000-0000-0000-00000000a8a8', 'Yoga Flow', 60),
  ('00000000-0000-0000-0000-00000000c8c2', '00000000-0000-0000-0000-00000000a8a8', 'HIIT', 45);
insert into company_course_settings (company_id, review_deviations, review_time_tolerance_min, team_teach)
values ('00000000-0000-0000-0000-00000000a8a8', true, 10, true)
on conflict (company_id) do update set review_deviations = true, review_time_tolerance_min = 10, team_teach = true;

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create temp table tmp_a (k text primary key, id uuid);
grant all on tmp_a to authenticated;
-- Nächster Dienstag ab nächster Woche
create temp table tmp_d as
select current_date + 7 + ((2 - extract(isodow from current_date)::int + 7) % 7) as d0;
grant all on tmp_d to authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
insert into tmp_a select 'c1', offer_contract('00000000-0000-0000-0000-00000000a8a8', 'sabine@adhocplan.test', 'freelancer', 'hourly', 30, current_date, null);
insert into tmp_a select 'c2', offer_contract('00000000-0000-0000-0000-00000000a8a8', 'marco@adhocplan.test', 'freelancer', 'hourly', 30, current_date, null);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
select accept_contract((select id from tmp_a where k = 'c1'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
select accept_contract((select id from tmp_a where k = 'c2'));

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
insert into tmp_a select 'plan1', publish_course_plan(
  '00000000-0000-0000-0000-00000000b8b8', current_date,
  '[{"weekday":1,"start_time":"18:00","end_time":"19:00","course_type_id":"00000000-0000-0000-0000-00000000c8c1","trainer_id":"00000000-0000-0000-0000-0000000008b1","team_teach_trainer_id":"00000000-0000-0000-0000-0000000008b2"}]'::jsonb
);

-- Ad-hoc-Kurse (z. B. aus einem Import), dienstags HIIT 12:00–12:45
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
select '00000000-0000-0000-0000-00000000b8b8', ct, d0 + off, st::time, en::time, tr::uuid, 'completed'
from tmp_d, (values
  (0,  '00000000-0000-0000-0000-00000000c8c2'::uuid, '12:00', '12:45', '00000000-0000-0000-0000-0000000008b2'), -- s1 geprüft
  (7,  '00000000-0000-0000-0000-00000000c8c2'::uuid, '12:05', '12:45', '00000000-0000-0000-0000-0000000008b2'), -- s2 Toleranz
  (21, '00000000-0000-0000-0000-00000000c8c1'::uuid, '12:00', '12:45', '00000000-0000-0000-0000-0000000008b2'), -- s4 anderer Kurstyp
  (28, '00000000-0000-0000-0000-00000000c8c2'::uuid, '13:00', '13:45', '00000000-0000-0000-0000-0000000008b2'), -- s5 andere Zeit
  (1,  '00000000-0000-0000-0000-00000000c8c2'::uuid, '12:00', '12:45', '00000000-0000-0000-0000-0000000008b2')  -- s6 Mittwoch
) v(off, ct, st, en, tr);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
select '00000000-0000-0000-0000-00000000b8b8', '00000000-0000-0000-0000-00000000c8c2', d0 + 14, '12:00', '12:45',
       '00000000-0000-0000-0000-0000000008b1', 'completed'
from tmp_d; -- s3 andere Trainer:in

reset role;
insert into tmp_a
select 's' || v.k, cs.id
from tmp_d, (values ('1', 0), ('2', 7), ('3', 14), ('4', 21), ('5', 28), ('6', 1)) v(k, off)
join course_sessions cs on cs.studio_id = '00000000-0000-0000-0000-00000000b8b8' and cs.date = (select d0 from tmp_d) + v.off;

select is(
  (select count(*) from course_sessions
   where id in (select id from tmp_a where k like 's%') and review_reasons = array['adhoc']),
  6::bigint,
  'Alle sechs Kurse stehen als „Ohne Plan“ auf der Prüfliste'
);

-- ─── Berechtigungen ─────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000008c1');
select throws_ok(
  $$ select add_session_to_course_plan((select id from tmp_a where k = 's1'), 2::smallint, '12:00', '12:45',
       '00000000-0000-0000-0000-00000000c8c2', '00000000-0000-0000-0000-0000000008b2') $$,
  'P0001', 'not_authorized',
  'Admin einer anderen Company darf nicht übernehmen'
);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
select throws_ok(
  $$ select add_session_to_course_plan((select id from tmp_a where k = 's1'), 2::smallint, '12:00', '12:45',
       '00000000-0000-0000-0000-00000000c8c2', '00000000-0000-0000-0000-0000000008b2') $$,
  'P0001', 'not_authorized',
  'Trainer:in darf nicht übernehmen'
);

-- ─── Studio-Admin übernimmt s1 in den Plan ──────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008a2');
select throws_ok(
  $$ select add_session_to_course_plan((select id from tmp_a where k = 's1'), 2::smallint, '12:45', '12:00',
       '00000000-0000-0000-0000-00000000c8c2', '00000000-0000-0000-0000-0000000008b2') $$,
  'P0001', 'invalid_time_range',
  'Ende vor Beginn wird abgelehnt'
);

create temp table tmp_r as
select add_session_to_course_plan((select id from tmp_a where k = 's1'), 2::smallint, '12:00', '12:45',
  '00000000-0000-0000-0000-00000000c8c2', '00000000-0000-0000-0000-0000000008b2') as r;

select is(
  (select (r->>'plan_created')::boolean || '|' || (r->>'assigned_count') from tmp_r),
  'true|3',
  'Neuer Plan angelegt, geprüfter Kurs plus zwei passende zugeordnet'
);

select is(
  (select status from course_plans where id = (select id from tmp_a where k = 'plan1')),
  'archived',
  'Bisheriger Plan wird archiviert (Archivieren + Neuanlage)'
);

select is(
  (select count(*) from course_plan_slots where course_plan_id = (select (r->>'plan_id')::uuid from tmp_r)),
  2::bigint,
  'Neuer Plan enthält den bisherigen und den neuen Slot'
);

select is(
  (select string_agg(weekday || ':' || coalesce(team_teach_trainer_id::text, '-'), ',' order by weekday)
   from course_plan_slots where course_plan_id = (select (r->>'plan_id')::uuid from tmp_r)),
  '1:00000000-0000-0000-0000-0000000008b2,2:-',
  'Team-Teach-Partner:in des bestehenden Slots wird mitkopiert, neuer Slot ohne'
);

select is(
  (select course_plan_slot_id::text || '|' || coalesce(review_status, 'none')
   from course_sessions where id = (select id from tmp_a where k = 's1')),
  (select (r->>'slot_id') || '|none' from tmp_r),
  'Geprüfter Kurs ist dem neuen Slot zugeordnet und von der Prüfliste'
);

select is(
  (select coalesce(review_status, 'none') from course_sessions where id = (select id from tmp_a where k = 's2')),
  'none',
  'Kurs innerhalb der Zeit-Toleranz wird zugeordnet und ist planmäßig'
);

select is(
  (select review_status || ':' || array_to_string(review_reasons, ',') || ':' || is_substitution
   from course_sessions where id = (select id from tmp_a where k = 's3')),
  'pending:trainer:true',
  'Gleiches Muster mit anderer Trainer:in: zugeordnet, bleibt als Vertretung zu prüfen'
);

select is(
  (select count(*) from course_sessions
   where id in (select id from tmp_a where k in ('s4', 's5', 's6'))
     and course_plan_slot_id is null and review_reasons = array['adhoc']),
  3::bigint,
  'Anderer Kurstyp, andere Zeit und anderer Wochentag bleiben ad hoc'
);

select is(
  (select count(*) from get_course_reviews('00000000-0000-0000-0000-00000000a8a8', 'pending')
   where course_type_id is not null),
  4::bigint,
  'Prüfliste liefert den Kurstyp und enthält noch vier Kurse'
);

select throws_ok(
  $$ select add_session_to_course_plan((select id from tmp_a where k = 's1'), 2::smallint, '12:00', '12:45',
       '00000000-0000-0000-0000-00000000c8c2', '00000000-0000-0000-0000-0000000008b2') $$,
  'P0001', 'session_not_adhoc',
  'Bereits zugeordneter Kurs kann nicht erneut übernommen werden'
);

-- ─── Vorhandener Slot wird wiederverwendet ──────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
select '00000000-0000-0000-0000-00000000b8b8', '00000000-0000-0000-0000-00000000c8c2', d0 + 35, '12:02', '12:47',
       '00000000-0000-0000-0000-0000000008b2', 'completed'
from tmp_d;
reset role;
insert into tmp_a select 's7', id from course_sessions
  where studio_id = '00000000-0000-0000-0000-00000000b8b8' and date = (select d0 from tmp_d) + 35;

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
create temp table tmp_r2 as
select add_session_to_course_plan((select id from tmp_a where k = 's7'), 2::smallint, '12:02', '12:47',
  '00000000-0000-0000-0000-00000000c8c2', '00000000-0000-0000-0000-0000000008b2') as r;

select is(
  (select (r->>'plan_created')::boolean || '|' || (r->>'assigned_count') || '|' || (r->>'slot_id') from tmp_r2),
  (select 'false|1|' || (r->>'slot_id') from tmp_r),
  'Passender Slot im aktiven Plan wird verwendet, kein neuer Plan'
);

select is(
  (select count(*) from course_plans where studio_id = '00000000-0000-0000-0000-00000000b8b8' and status = 'active'),
  1::bigint,
  'Weiterhin genau ein aktiver Plan'
);

reset role;
select ok(
  not has_function_privilege('authenticated', 'session_matches_plan_slot(uuid, uuid, date, time, time, uuid)', 'execute')
  and not has_function_privilege('anon', 'add_session_to_course_plan(uuid, smallint, time, time, uuid, uuid)', 'execute'),
  'Hilfsfunktion nur intern, RPC nicht für anon'
);

select * from finish();
rollback;
