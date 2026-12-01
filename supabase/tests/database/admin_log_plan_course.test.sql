-- pgTAP-Test für Migration 20261201210000_admin_log_plan_course („Kurs eintragen“ mit Kursplan-Terminen):
--   * Admin trägt einen Plan-Termin für eine andere Person ein: Vertretung.
--   * Plan-Termin vor Beginn der Vereinbarung (Monat vorbei): Nachmeldung auf die nächste Gutschrift.
--   * Ausgefallen vor Vertragsbeginn: kein Abrechnungsmonat.
--   * get_course_entry_contract_info: Vereinbarung am Kurstag bzw. Nachmeldung, Rechte.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(10);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000034a1', 'admin@planlog.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000034b1', 'fabian@planlog.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000034b2', 'anna@planlog.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000034b3', 'nora@planlog.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-0000000034c0', 'Planlog GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000034a1', '00000000-0000-0000-0000-0000000034c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-0000000034d1', '00000000-0000-0000-0000-0000000034c0', 'City');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-0000000034e1', '00000000-0000-0000-0000-0000000034c0', 'CORE', 30);

-- m0 = Kursmonat (vorletzter Monat), m1 = Vormonat. Kurstag d0 = m0 + 20, d1 = m0 + 21.
create temp table tmp_pl (k text primary key, d date);
grant all on tmp_pl to authenticated;
insert into tmp_pl values
  ('m0', date_trunc('month', current_date - interval '2 months')::date),
  ('m1', date_trunc('month', current_date - interval '1 month')::date);
create function pg_temp.m(k text) returns date language sql stable as $$ select d from tmp_pl where tmp_pl.k = $1 $$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Fabian: Vereinbarung erst ab m1. Anna: schon lange, steht im Kursplan.
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from,
                       status, approval_status, accepted_at, confirmed_at, credit_note_consent_at)
values
  ('00000000-0000-0000-0000-0000000034c0', '00000000-0000-0000-0000-0000000034b1',
   'freelancer', 'hourly', 50, pg_temp.m('m1'), 'active', 'approved', now(), now(), now()),
  ('00000000-0000-0000-0000-0000000034c0', '00000000-0000-0000-0000-0000000034b2',
   'freelancer', 'per_course', 40, pg_temp.m('m0') - 60, 'active', 'approved', now(), now(), now());

insert into course_plans (id, studio_id, valid_from, status)
values ('00000000-0000-0000-0000-0000000034f0', '00000000-0000-0000-0000-0000000034d1', pg_temp.m('m0') - 30, 'active');
insert into course_plan_slots (id, course_plan_id, weekday, start_time, end_time, course_type_id, trainer_id)
values
  ('00000000-0000-0000-0000-0000000034f1', '00000000-0000-0000-0000-0000000034f0',
   extract(isodow from pg_temp.m('m0') + 20)::smallint, '18:00', '18:30',
   '00000000-0000-0000-0000-0000000034e1', '00000000-0000-0000-0000-0000000034b2'),
  ('00000000-0000-0000-0000-0000000034f2', '00000000-0000-0000-0000-0000000034f0',
   extract(isodow from pg_temp.m('m0') + 21)::smallint, '18:00', '18:30',
   '00000000-0000-0000-0000-0000000034e1', '00000000-0000-0000-0000-0000000034b2');

select pg_temp.login('00000000-0000-0000-0000-0000000034a1');

select is(
  (select row(cleared, late_month, contract_from)::text
   from get_course_entry_contract_info('00000000-0000-0000-0000-0000000034d1',
     '00000000-0000-0000-0000-0000000034b2', pg_temp.m('m0') + 20)),
  row(true, null::date, null::date)::text,
  'Anna hat am Kurstag eine Vereinbarung'
);
select is(
  (select row(cleared, late_month, contract_from)::text
   from get_course_entry_contract_info('00000000-0000-0000-0000-0000000034d1',
     '00000000-0000-0000-0000-0000000034b1', pg_temp.m('m0') + 20)),
  row(false, pg_temp.m('m1'), pg_temp.m('m1'))::text,
  'Fabian: Nachmeldung auf m1, Vereinbarung ab m1'
);
select is(
  (select row(cleared, late_month, contract_from)::text
   from get_course_entry_contract_info('00000000-0000-0000-0000-0000000034d1',
     '00000000-0000-0000-0000-0000000034b3', pg_temp.m('m0') + 20)),
  row(false, null::date, null::date)::text,
  'Nora ohne Vereinbarung: weder gültig noch Nachmeldung'
);

-- Plan-Termin von Anna, gegeben von Fabian vor seinem Vertragsbeginn
select ok(
  resolve_overdue_course('00000000-0000-0000-0000-0000000034f1', pg_temp.m('m0') + 20, 'completed',
    '00000000-0000-0000-0000-0000000034b1') is not null,
  'Admin trägt Plan-Termin für Fabian vor Vertragsbeginn ein'
);
select throws_ok(
  $$ select resolve_overdue_course('00000000-0000-0000-0000-0000000034f2', pg_temp.m('m0') + 21, 'completed',
       '00000000-0000-0000-0000-0000000034b3') $$,
  'trainer_not_cleared',
  'Ohne jede Vereinbarung bleibt es bei trainer_not_cleared'
);
select ok(
  resolve_overdue_course('00000000-0000-0000-0000-0000000034f2', pg_temp.m('m0') + 21, 'cancelled',
    '00000000-0000-0000-0000-0000000034b1') is not null,
  'Ausgefallen vor Vertragsbeginn geht auch'
);
reset role;

select is(
  (select billing_month from course_sessions
   where course_plan_slot_id = '00000000-0000-0000-0000-0000000034f1'),
  pg_temp.m('m1'),
  'Gegebener Plan-Termin ist Nachmeldung für m1'
);
select ok(
  (select is_substitution from course_sessions
   where course_plan_slot_id = '00000000-0000-0000-0000-0000000034f1'),
  'Fabian statt Anna: als Vertretung gezählt'
);
select is(
  (select billing_month from course_sessions
   where course_plan_slot_id = '00000000-0000-0000-0000-0000000034f2'),
  null::date,
  'Ausgefallener Termin bekommt keinen Abrechnungsmonat'
);

-- Trainer:innen dürfen die Abfrage nicht nutzen
select pg_temp.login('00000000-0000-0000-0000-0000000034b2');
select throws_ok(
  $$ select * from get_course_entry_contract_info('00000000-0000-0000-0000-0000000034d1',
       '00000000-0000-0000-0000-0000000034b1', current_date) $$,
  'not_authorized',
  'Trainer:in: not_authorized'
);
reset role;

select * from finish();
rollback;
