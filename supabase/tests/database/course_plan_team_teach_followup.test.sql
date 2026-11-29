-- pgTAP-Test für die Nacharbeiten zu Team Teach im Kursplan (Migration 20261130111000):
-- Vertretungen je Person, Monitoring mit beiden Namen, Überfällig selbst erledigen mit „beide“.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(16);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000008a1', 'admin@ttplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b1', 'brit@ttplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b2', 'kay@ttplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b3', 'agnes@ttplan.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b4', 'dana@ttplan.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Brit B.' where id = '00000000-0000-0000-0000-0000000008b1';
update profiles set full_name = 'Kay A.' where id = '00000000-0000-0000-0000-0000000008b2';
update profiles set full_name = 'Agnes B.' where id = '00000000-0000-0000-0000-0000000008b3';
update profiles set full_name = 'Dana D.' where id = '00000000-0000-0000-0000-0000000008b4';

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
insert into tmp_t select 'c4', offer_contract('00000000-0000-0000-0000-00000000a8a8', 'dana@ttplan.test', 'freelancer', 'hourly', 27, current_date - 60, null);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
select accept_contract((select id from tmp_t where k = 'c1'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
select accept_contract((select id from tmp_t where k = 'c2'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b3');
select accept_contract((select id from tmp_t where k = 'c3'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b4');
select accept_contract((select id from tmp_t where k = 'c4'));

-- ─── Plan: So/heute 17:00 Brit + Kay ────────────────────────────
reset role;
insert into company_course_settings (company_id, team_teach, review_deviations, review_time_tolerance_min, review_hold_unreviewed)
values ('00000000-0000-0000-0000-00000000a8a8', true, true, 10, false);
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
insert into tmp_t select 'plan', publish_course_plan('00000000-0000-0000-0000-00000000b8b8', current_date - 60,
  pg_temp.slots('00000000-0000-0000-0000-0000000008b2'));
insert into tmp_t select 'slot', id from course_plan_slots where course_plan_id = (select id from tmp_t where k = 'plan');

-- ─── Vertretung je Person ───────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');

insert into tmp_t select 'sub_kay', request_substitution(
  (select id from tmp_t where k = 'slot'), current_date + 7, '00000000-0000-0000-0000-0000000008b3', null);

select is(
  (select original_trainer_id from substitute_assignments where id = (select id from tmp_t where k = 'sub_kay')),
  '00000000-0000-0000-0000-0000000008b2'::uuid,
  'Kay (zweite Person) fragt eine Vertretung für sich selbst an'
);

select throws_ok(
  $$ select request_substitution((select id from tmp_t where k = 'slot'), current_date + 7,
       '00000000-0000-0000-0000-0000000008b4', null) $$,
  'P0001', 'substitution_already_exists',
  'Pro Person und Termin nur eine offene Vertretung'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');

select throws_ok(
  $$ select request_substitution((select id from tmp_t where k = 'slot'), current_date + 7,
       '00000000-0000-0000-0000-0000000008b2', null) $$,
  'P0001', 'invalid_substitute_trainer',
  'Die Partnerin im Slot kann nicht vertreten'
);

select throws_ok(
  $$ select request_substitution((select id from tmp_t where k = 'slot'), current_date + 7,
       '00000000-0000-0000-0000-0000000008b4', null, '00000000-0000-0000-0000-0000000008b2') $$,
  'P0001', 'not_authorized',
  'Brit kann keine Vertretung für Kay anfragen'
);

insert into tmp_t select 'sub_brit', request_substitution(
  (select id from tmp_t where k = 'slot'), current_date + 7, '00000000-0000-0000-0000-0000000008b4', null);

-- Kays Anfrage sieht Brit per RLS nicht: ohne Rolle prüfen.
reset role;
select is(
  (select count(*) from substitute_assignments
   where course_plan_slot_id = (select id from tmp_t where k = 'slot') and date = current_date + 7 and status = 'pending'),
  2::bigint,
  'Beide können für denselben Termin je eine Vertretung anfragen'
);

select pg_temp.login('00000000-0000-0000-0000-0000000008b3');
select respond_substitution((select id from tmp_t where k = 'sub_kay'), 'accepted');

-- ─── Monitoring ─────────────────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');

select is(
  (select trainer_name || ' + ' || team_teach_partner_name || '|' || coalesce(pending_substitute_name, '-') || '|' || is_substitution::text
   from get_company_monitoring('00000000-0000-0000-0000-00000000a8a8', current_date + 7, current_date + 7)),
  'Brit B. + Agnes B.|Dana D.|false',
  'Geplant: Brit plus Agnes (vertritt Kay), Brits Anfrage an Dana offen, eine Zeile'
);

select is(
  (select trainer_name || ' + ' || team_teach_partner_name || '|' || status
   from get_company_monitoring('00000000-0000-0000-0000-00000000a8a8', current_date - 21, current_date - 21)),
  'Brit B. + Kay A.|overdue',
  'Überfällig: beide Namen'
);

-- ─── Ausschreibung ──────────────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
insert into tmp_t select 'open_kay', open_substitution((select id from tmp_t where k = 'slot'), current_date + 14, null);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');

select is(
  (select count(*) from get_open_substitutions() where id = (select id from tmp_t where k = 'open_kay')),
  0::bigint,
  'Brit sieht Kays Ausschreibung für den gemeinsamen Slot nicht'
);

select throws_ok(
  $$ select take_open_substitution((select id from tmp_t where k = 'open_kay')) $$,
  'P0001', 'invalid_substitute_trainer',
  'Brit kann Kays Ausschreibung nicht übernehmen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b4');
select take_open_substitution((select id from tmp_t where k = 'open_kay'));

select is(
  (select substitute_trainer_id || '|' || original_trainer_id from substitute_assignments
   where id = (select id from tmp_t where k = 'open_kay')),
  '00000000-0000-0000-0000-0000000008b4|00000000-0000-0000-0000-0000000008b2',
  'Dana übernimmt nur Kays Teil'
);

-- ─── Überfällig selbst erledigen ────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');

insert into tmp_t select 'r_both', resolve_overdue_course(
  (select id from tmp_t where k = 'slot'), current_date - 7, 'completed',
  '00000000-0000-0000-0000-0000000008b1', null, null, null, '00000000-0000-0000-0000-0000000008b2');

-- Tabellen direkt ohne Rolle lesen (RLS ist hier nicht Gegenstand des Tests).
reset role;
select is(
  (select string_agg(p.full_name || ':' || (cs.team_teach_of is not null)::text || ':' || cs.is_substitution::text
                     || ':' || coalesce(cs.review_status, '-'), ',' order by p.full_name)
   from course_sessions cs join profiles p on p.id = cs.trainer_id
   where cs.course_plan_slot_id = (select id from tmp_t where k = 'slot') and cs.date = current_date - 7),
  'Brit B.:false:false:-,Kay A.:true:false:-',
  '„Beide“: zwei Einträge im Team-Teach-Modell, keine Vertretung, nichts zu prüfen'
);

select is(
  (select status || '|' || partner_session_id::text from team_teach_invites
   where session_id = (select id from tmp_t where k = 'r_both')),
  'accepted|' || (select id from course_sessions where team_teach_of = (select id from tmp_t where k = 'r_both'))::text,
  'Team-Teach-Einladung ist als angenommen hinterlegt'
);

select is(
  (select count(*) from billing_export_rows('00000000-0000-0000-0000-00000000a8a8', current_date - 7, current_date - 7,
     array['00000000-0000-0000-0000-00000000b8b8']::uuid[], null) where category = 'given'),
  2::bigint,
  'Abrechnung: beide Einträge sind „gegeben“'
);

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
insert into tmp_t select 'r_kay', resolve_overdue_course(
  (select id from tmp_t where k = 'slot'), current_date - 14, 'completed', '00000000-0000-0000-0000-0000000008b2');

reset role;
select is(
  (select is_substitution::text || '|' || coalesce(review_status, '-') from course_sessions
   where id = (select id from tmp_t where k = 'r_kay')),
  'false|-',
  'Nur Kay hat gegeben: keine Vertretung'
);

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_t where k = 'slot'), current_date - 28, 'cancelled',
       '00000000-0000-0000-0000-0000000008b1', null, null, null, '00000000-0000-0000-0000-0000000008b2') $$,
  'P0001', 'team_teach_not_possible',
  'Ausgefallen geht nicht mit zwei Personen'
);

reset role;
select is(
  (select count(*) from course_sessions
   where course_plan_slot_id = (select id from tmp_t where k = 'slot') and date = current_date - 21),
  0::bigint,
  'Nicht erledigte Termine bleiben unberührt'
);

select * from finish();
rollback;
