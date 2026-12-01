-- pgTAP-Test für „nicht gegeben“ bei Team Teach im Plan (Migration 20261201120000):
-- Eine Person sagt ab, der Kurs findet mit der anderen statt. Ausgefallen erst, wenn niemand gibt.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(13);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000009a1', 'admin@ttng.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'brit@ttng.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b2', 'kay@ttng.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b3', 'agnes@ttng.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b4', 'dana@ttng.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Brit B.' where id = '00000000-0000-0000-0000-0000000009b1';
update profiles set full_name = 'Kay A.' where id = '00000000-0000-0000-0000-0000000009b2';
update profiles set full_name = 'Agnes B.' where id = '00000000-0000-0000-0000-0000000009b3';
update profiles set full_name = 'Dana D.' where id = '00000000-0000-0000-0000-0000000009b4';

insert into companies (id, name) values ('00000000-0000-0000-0000-00000000a9a9', 'TT NG GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000a9a9');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000b9b9', '00000000-0000-0000-0000-00000000a9a9', 'City Nord');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000c9c1', '00000000-0000-0000-0000-00000000a9a9', 'BODY PUMP', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Slot liegt auf dem heutigen Wochentag, Einträge auf Vorwochen-Terminen.
create function pg_temp.slots(p_partner uuid, p_trainer uuid default '00000000-0000-0000-0000-0000000009b1')
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'weekday', extract(isodow from current_date)::int,
    'start_time', '17:00', 'end_time', '18:00',
    'course_type_id', '00000000-0000-0000-0000-00000000c9c1',
    'trainer_id', p_trainer,
    'team_teach_trainer_id', p_partner));
$$;

create function pg_temp.log(p_trainer uuid, p_days int, p_status text default 'completed') returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into course_sessions (studio_id, course_plan_slot_id, date, start_time, end_time, trainer_id, status)
  values ('00000000-0000-0000-0000-00000000b9b9', (select id from tmp_t where k = 'slot'), current_date - p_days,
          '17:00', '18:00', p_trainer, p_status)
  returning id into v_id;
  return v_id;
end;
$$;

create temp table tmp_t (k text primary key, id uuid);
grant all on tmp_t to authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
insert into tmp_t select 'c1', offer_contract('00000000-0000-0000-0000-00000000a9a9', 'brit@ttng.test', 'freelancer', 'hourly', 30, current_date - 60, null);
insert into tmp_t select 'c2', offer_contract('00000000-0000-0000-0000-00000000a9a9', 'kay@ttng.test', 'freelancer', 'hourly', 25, current_date - 60, null);
insert into tmp_t select 'c3', offer_contract('00000000-0000-0000-0000-00000000a9a9', 'agnes@ttng.test', 'freelancer', 'hourly', 28, current_date - 60, null);
insert into tmp_t select 'c4', offer_contract('00000000-0000-0000-0000-00000000a9a9', 'dana@ttng.test', 'freelancer', 'hourly', 27, current_date - 60, null);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
select accept_contract((select id from tmp_t where k = 'c1'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009b2');
select accept_contract((select id from tmp_t where k = 'c2'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009b3');
select accept_contract((select id from tmp_t where k = 'c3'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009b4');
select accept_contract((select id from tmp_t where k = 'c4'));

-- ─── Plan: So/heute 17:00 Brit + Kay ────────────────────────────
reset role;
insert into company_course_settings (company_id, team_teach, review_deviations, review_time_tolerance_min, review_hold_unreviewed)
values ('00000000-0000-0000-0000-00000000a9a9', true, true, 10, false);
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
insert into tmp_t select 'plan', publish_course_plan('00000000-0000-0000-0000-00000000b9b9', current_date - 60,
  pg_temp.slots('00000000-0000-0000-0000-0000000009b2'));
insert into tmp_t select 'slot', id from course_plan_slots where course_plan_id = (select id from tmp_t where k = 'plan');


-- Brit = …9b1, Kay = …9b2 (beide im Slot). Termine: heute-7, heute-14, heute-21, heute-28.
-- ─── Eine Person „nicht gegeben“, die andere noch nichts ────────
reset role;
select pg_temp.log('00000000-0000-0000-0000-0000000009b1', 7, 'cancelled');

select is(
  team_teach_open_trainer((select id from tmp_t where k = 'slot'), current_date - 7),
  '00000000-0000-0000-0000-0000000009b2'::uuid,
  'Brit nicht gegeben: Termin ist für Kay noch offen'
);

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select is(
  (select string_agg(coalesce(trainer_name, '-') || ':' || status || ':' || coalesce(team_teach_partner_name, '-'), ',' order by trainer_name)
   from get_company_monitoring('00000000-0000-0000-0000-00000000a9a9', current_date - 7, current_date - 7)),
  'Brit B.:not_given:-,Kay A.:overdue:-',
  'Monitoring: Brit „nicht gegeben“ (kein Ausfall), Kay überfällig ohne Partnerin'
);

reset role;
select is(
  (select string_agg(category || ':' || trainer_id::text, ',')
   from billing_export_rows('00000000-0000-0000-0000-00000000a9a9', current_date - 7, current_date - 7,
     array['00000000-0000-0000-0000-00000000b9b9']::uuid[], null)),
  'not_logged:00000000-0000-0000-0000-0000000009b2',
  'Abrechnung: kein Ausfall für Brit, Kays Eintrag fehlt noch'
);

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_t where k = 'slot'), current_date - 7, 'completed',
       '00000000-0000-0000-0000-0000000009b2', null, null, null, '00000000-0000-0000-0000-0000000009b1') $$,
  'P0001', 'team_teach_not_possible',
  'Überfällig erledigen: „beide“ geht nicht, wenn eine Person nicht gegeben hat'
);

select throws_ok(
  $$ select resolve_overdue_course((select id from tmp_t where k = 'slot'), current_date - 7, 'completed',
       '00000000-0000-0000-0000-0000000009b1') $$,
  'P0001', 'already_logged',
  'Überfällig erledigen: Brit hat schon einen Eintrag'
);

-- Ohne Angabe: die offene Person (Kay)
insert into tmp_t select 'r_kay', resolve_overdue_course(
  (select id from tmp_t where k = 'slot'), current_date - 7, 'completed');

reset role;
select is(
  (select trainer_id from course_sessions where id = (select id from tmp_t where k = 'r_kay')),
  '00000000-0000-0000-0000-0000000009b2'::uuid,
  'Überfällig erledigen ohne Angabe trägt Kay ein'
);

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select is(
  (select string_agg(coalesce(trainer_name, '-') || ':' || status, ',' order by trainer_name)
   from get_company_monitoring('00000000-0000-0000-0000-00000000a9a9', current_date - 7, current_date - 7)),
  'Brit B.:not_given,Kay A.:completed',
  'Kay hat gegeben: Brit bleibt „nicht gegeben“, kein überfälliger Termin'
);

reset role;
select is(
  (select string_agg(category || ':' || trainer_id::text, ',')
   from billing_export_rows('00000000-0000-0000-0000-00000000a9a9', current_date - 7, current_date - 7,
     array['00000000-0000-0000-0000-00000000b9b9']::uuid[], null)),
  'given:00000000-0000-0000-0000-0000000009b2',
  'Abrechnung: nur Kay, gegeben'
);

-- ─── Beide „nicht gegeben“: Ausgefallen ─────────────────────────
select pg_temp.log('00000000-0000-0000-0000-0000000009b2', 14, 'cancelled');
select pg_temp.log('00000000-0000-0000-0000-0000000009b1', 14, 'cancelled');

select is(
  team_teach_open_trainer((select id from tmp_t where k = 'slot'), current_date - 14),
  null::uuid,
  'Beide nicht gegeben: nichts mehr offen'
);

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select is(
  (select string_agg(coalesce(trainer_name, '-') || ':' || status, ',' order by trainer_name)
   from get_company_monitoring('00000000-0000-0000-0000-00000000a9a9', current_date - 14, current_date - 14)),
  'Brit B.:cancelled,Kay A.:cancelled',
  'Monitoring: niemand hat gegeben, also ausgefallen'
);

reset role;
select is(
  (select string_agg(category, ',')
   from billing_export_rows('00000000-0000-0000-0000-00000000a9a9', current_date - 14, current_date - 14,
     array['00000000-0000-0000-0000-00000000b9b9']::uuid[], null)),
  'cancelled,cancelled',
  'Abrechnung: beide ausgefallen, ohne Honorar'
);

-- ─── Ohne Team Teach bleibt „cancelled“ Ausfall ──────────────────
select pg_temp.log('00000000-0000-0000-0000-0000000009b1', 21, 'completed');
select is(
  team_teach_open_trainer((select id from tmp_t where k = 'slot'), current_date - 21),
  null::uuid,
  'Nur „gegeben“ eingetragen: nichts offen (wie bisher reicht ein Eintrag)'
);

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select is(
  (select count(*) from get_company_monitoring('00000000-0000-0000-0000-00000000a9a9', current_date - 21, current_date - 21)
   where status = 'overdue'),
  0::bigint,
  'Brit hat gegeben, Kay nicht eingetragen: nichts überfällig'
);

select * from finish();
rollback;
