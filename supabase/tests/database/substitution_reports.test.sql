-- pgTAP-Test für Migration 20261205120000_substitution_reports (Vertretungen melden und bestätigen):
--   * „Ich habe vertreten“: Meldung statt Eintrag, doppelte Meldung, Bestätigung, Studio-Freigabe,
--     Kurs wird für die Vertretung angelegt, Rückgängig.
--   * „Ich wurde vertreten“: Kurs zählt bei der meldenden Person sofort nicht mehr, Widerspruch,
--     Zurückziehen (nur die meldende Person).
--   * „Weiß ich nicht“: Studio trägt ein (nur freigegebene Personen).
--   * Ohne Studio-Freigabe reicht die Bestätigung; eigener Eintrag wird umgetragen.
--   * Rechte: Kursbeginn, fremde Firma, Kurse › Vertretungen nur für Admins/Kurskoordination.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(27);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000051a1', 'admin@substrep.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000051b1', 'anna@substrep.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000051b2', 'ben@substrep.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000051b3', 'carla@substrep.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-0000000051c0', 'Substrep GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000051a1', '00000000-0000-0000-0000-0000000051c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-0000000051d1', '00000000-0000-0000-0000-0000000051c0', 'City');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-0000000051e1', '00000000-0000-0000-0000-0000000051c0', 'CORE', 30);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Anna steht im Plan, Ben vertritt. Carla hat keine Vereinbarung.
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from,
                       status, approval_status, accepted_at, confirmed_at, credit_note_consent_at)
values
  ('00000000-0000-0000-0000-0000000051c0', '00000000-0000-0000-0000-0000000051b1',
   'freelancer', 'per_course', 40, current_date - 90, 'active', 'approved', now(), now(), now()),
  ('00000000-0000-0000-0000-0000000051c0', '00000000-0000-0000-0000-0000000051b2',
   'freelancer', 'per_course', 45, current_date - 90, 'active', 'approved', now(), now(), now());

-- Slots an vier Wochentagen (vor 7, 8, 9 und 10 Tagen); der erste auch in einer Woche (Zukunft).
insert into course_plans (id, studio_id, valid_from, status)
values ('00000000-0000-0000-0000-0000000051f0', '00000000-0000-0000-0000-0000000051d1', current_date - 60, 'active');
insert into course_plan_slots (id, course_plan_id, weekday, start_time, end_time, course_type_id, trainer_id)
select ('00000000-0000-0000-0000-0000000051f' || n)::uuid, '00000000-0000-0000-0000-0000000051f0',
       extract(isodow from current_date - (6 + n))::smallint, '08:00', '08:30',
       '00000000-0000-0000-0000-0000000051e1', '00000000-0000-0000-0000-0000000051b1'
from generate_series(1, 4) n;

-- ── „Ich habe vertreten“ ────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000051b2');
select throws_ok(
  $$ select report_substitution('00000000-0000-0000-0000-0000000051f1', current_date + 7, 'i_substituted') $$,
  'course_not_started',
  'Vor Kursbeginn: course_not_started'
);
select ok(
  report_substitution('00000000-0000-0000-0000-0000000051f1', current_date - 7, 'i_substituted', null,
    'Anna war krank') is not null,
  'Ben meldet: ich habe Anna vertreten'
);
select throws_ok(
  $$ select report_substitution('00000000-0000-0000-0000-0000000051f1', current_date - 7, 'i_substituted') $$,
  'report_exists',
  'Zweite Meldung für denselben Termin: report_exists'
);
reset role;

select is(
  (select count(*)::int from course_sessions where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f1'),
  0,
  'Noch kein Kurseintrag für Ben'
);

select pg_temp.login('00000000-0000-0000-0000-0000000051b1');
select is(
  (select count(*)::int from get_my_substitution_reports(null, null) where status = 'pending_party'),
  1,
  'Anna sieht die Meldung'
);
select is(
  respond_substitution_report(
    (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f1'), true),
  'pending_studio',
  'Anna bestätigt, Studio gibt noch frei (Standard)'
);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000051b3');
select throws_ok(
  $$ select * from get_company_substitution_reports('00000000-0000-0000-0000-0000000051c0', null) $$,
  'not_authorized',
  'Trainer:in ohne Rolle: Kurse › Vertretungen nicht lesbar'
);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000051a1');
select is(
  (select count(*)::int from get_company_substitution_reports('00000000-0000-0000-0000-0000000051c0', null)
   where status = 'pending_studio' and amount = 45),
  1,
  'Admin sieht die Meldung mit Betrag aus Bens Vereinbarung'
);
select lives_ok(
  $$ select decide_substitution_report(
       (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f1'),
       'approve') $$,
  'Admin gibt die Übergabe frei'
);
reset role;

select is(
  (select row(trainer_id, status, is_substitution)::text from course_sessions
   where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f1'),
  row('00000000-0000-0000-0000-0000000051b2'::uuid, 'completed', true)::text,
  'Kurs ist für Ben als gegebene Vertretung angelegt'
);

select pg_temp.login('00000000-0000-0000-0000-0000000051a1');
select lives_ok(
  $$ select undo_substitution_report(
       (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f1')) $$,
  'Admin nimmt die Freigabe zurück'
);
reset role;
select is(
  (select row(r.status, (select count(*) from course_sessions cs
                          where cs.course_plan_slot_id = r.course_plan_slot_id))::text
   from substitution_reports r where r.course_plan_slot_id = '00000000-0000-0000-0000-0000000051f1'),
  row('pending_studio', 0)::text,
  'Rückgängig: Eintrag entfernt, Meldung wieder offen beim Studio'
);

-- ── „Ich wurde vertreten“ ───────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000051b1');
select ok(
  report_substitution('00000000-0000-0000-0000-0000000051f2', current_date - 8, 'was_substituted',
    '00000000-0000-0000-0000-0000000051b2') is not null,
  'Anna meldet: Ben hat mich vertreten'
);
reset role;
select is(
  (select status from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f2'),
  'pending_party',
  'Ben muss bestätigen'
);
select ok(
  substitution_report_away('00000000-0000-0000-0000-0000000051f2', current_date - 8,
    '00000000-0000-0000-0000-0000000051b1'),
  'Der Termin zählt bei Anna sofort nicht mehr'
);

select pg_temp.login('00000000-0000-0000-0000-0000000051b2');
select is(
  respond_substitution_report(
    (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f2'),
    false, 'War ich nicht'),
  'declined',
  'Ben widerspricht'
);
select throws_ok(
  $$ select withdraw_substitution_report(
       (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f2')) $$,
  'not_authorized',
  'Nur die meldende Person zieht zurück'
);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000051b1');
select lives_ok(
  $$ select withdraw_substitution_report(
       (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f2')) $$,
  'Anna zieht zurück'
);
reset role;
select ok(
  not substitution_report_away('00000000-0000-0000-0000-0000000051f2', current_date - 8,
    '00000000-0000-0000-0000-0000000051b1'),
  'Zurückgezogen: der Termin zählt wieder bei Anna'
);

-- ── „Weiß ich nicht“: Studio trägt ein ──────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000051b1');
select ok(
  report_substitution('00000000-0000-0000-0000-0000000051f3', current_date - 9, 'was_substituted') is not null,
  'Anna meldet ohne Namen („Weiß ich nicht“)'
);
reset role;
select is(
  (select status from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f3'),
  'pending_studio',
  'Ohne Namen entscheidet gleich das Studio'
);

select pg_temp.login('00000000-0000-0000-0000-0000000051a1');
select throws_ok(
  $$ select decide_substitution_report(
       (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f3'),
       'assign', null, '00000000-0000-0000-0000-0000000051b3') $$,
  'substitute_not_cleared',
  'Carla ohne Vereinbarung kann nicht eingetragen werden'
);
select lives_ok(
  $$ select decide_substitution_report(
       (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f3'),
       'assign', null, '00000000-0000-0000-0000-0000000051b2') $$,
  'Admin trägt Ben ein'
);
reset role;
select is(
  (select trainer_id from course_sessions where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f3'),
  '00000000-0000-0000-0000-0000000051b2'::uuid,
  'Eingetragen: Kurs zählt bei Ben'
);

-- ── Ohne Studio-Freigabe: Annas eigener Eintrag wird umgetragen ─
insert into company_course_settings (company_id, substitution_studio_approval)
values ('00000000-0000-0000-0000-0000000051c0', false);
insert into course_sessions (studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time,
                             trainer_id, status, logged_by)
values ('00000000-0000-0000-0000-0000000051d1', '00000000-0000-0000-0000-0000000051f4',
        '00000000-0000-0000-0000-0000000051e1', current_date - 10, '08:00', '08:30',
        '00000000-0000-0000-0000-0000000051b1', 'completed', '00000000-0000-0000-0000-0000000051b1');

select pg_temp.login('00000000-0000-0000-0000-0000000051b2');
select ok(
  report_substitution('00000000-0000-0000-0000-0000000051f4', current_date - 10, 'i_substituted') is not null,
  'Ben meldet den Termin, den Anna schon eingetragen hat'
);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000051b1');
select is(
  respond_substitution_report(
    (select id from substitution_reports where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f4'), true),
  'accepted',
  'Ohne Studio-Freigabe reicht Annas Bestätigung'
);
reset role;
select is(
  (select array_agg(trainer_id) from course_sessions where course_plan_slot_id = '00000000-0000-0000-0000-0000000051f4'),
  array['00000000-0000-0000-0000-0000000051b2'::uuid],
  'Annas Eintrag ist auf Ben umgetragen (kein zweiter Eintrag)'
);

select * from finish();
rollback;
