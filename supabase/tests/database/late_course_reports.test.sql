-- pgTAP-Test für Migration 20261201180000_late_course_reports (Nachmeldungen):
--   * Admin trägt einen Kurs vor Beginn der Vereinbarung ein (Monat vorbei): Nachmeldung auf die
--     nächste Gutschrift, Satz der Vereinbarung im Abrechnungsmonat.
--   * Der Abrechnungsmonat ist schon erstellt, die Person hatte dort aber keine Gutschrift: die
--     Nachmeldung steht dort unter „Neu“, die anderen Gutschriften bleiben unverändert.
--   * „Auf nächste Gutschrift“ (defer_billing_courses) und Zurücknehmen, Rechte, Fehlerfälle.
--   * Trainer:innen setzen billing_month nicht selbst.
--   * get_my_billing_documents liefert den Betrag der Nachmeldungen (extras.late.amount).
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(28);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000033a1', 'admin@late.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000033b1', 'fabian@late.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000033b2', 'anna@late.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000033b3', 'nora@late.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-0000000033c0', 'Late GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000033a1', '00000000-0000-0000-0000-0000000033c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-0000000033d1', '00000000-0000-0000-0000-0000000033c0', 'City');
insert into course_types (id, company_id, name, default_duration_min)
values
  ('00000000-0000-0000-0000-0000000033e1', '00000000-0000-0000-0000-0000000033c0', 'CORE', 30),
  ('00000000-0000-0000-0000-0000000033e2', '00000000-0000-0000-0000-0000000033c0', 'BODY ATTACK', 60);

-- m0 = Kursmonat (vorletzter Monat), m1 = Folgemonat (Vormonat, gerade abgerechnet).
create temp table tmp_late (k text primary key, d date);
grant all on tmp_late to authenticated;
insert into tmp_late values
  ('m0', date_trunc('month', current_date - interval '2 months')::date),
  ('m1', date_trunc('month', current_date - interval '1 month')::date),
  ('m2', date_trunc('month', current_date)::date);
create function pg_temp.m(k text) returns date language sql stable as $$ select d from tmp_late where tmp_late.k = $1 $$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

update profiles set full_name = 'Fabian R.', street = 'Weg', house_number = '1', postal_code = '48143', city = 'Münster'
where id = '00000000-0000-0000-0000-0000000033b1';
update profiles set full_name = 'Anna A.', street = 'Weg', house_number = '2', postal_code = '48143', city = 'Münster'
where id = '00000000-0000-0000-0000-0000000033b2';
insert into trainer_billing_details (user_id, iban, tax_number)
values
  ('00000000-0000-0000-0000-0000000033b1', 'DE89370400440532013000', '123/456/789'),
  ('00000000-0000-0000-0000-0000000033b2', 'DE89370400440532013000', '123/456/780');

-- Fabian: Vereinbarung erst ab m1 (50 €/Std.). Anna: schon lange (40 € je Kurs).
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from,
                       status, approval_status, accepted_at, confirmed_at, credit_note_consent_at)
values
  ('00000000-0000-0000-0000-0000000033c0', '00000000-0000-0000-0000-0000000033b1',
   'freelancer', 'hourly', 50, pg_temp.m('m1'), 'active', 'approved', now(), now(), now()),
  ('00000000-0000-0000-0000-0000000033c0', '00000000-0000-0000-0000-0000000033b2',
   'freelancer', 'per_course', 40, pg_temp.m('m0') - 60, 'active', 'approved', now(), now(), now());

-- Anna gibt in m1 einen Kurs; die m1-Gutschriften sind schon erstellt.
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-0000000033d1', '00000000-0000-0000-0000-0000000033e2', pg_temp.m('m1') + 3,
        '09:00', '10:00', '00000000-0000-0000-0000-0000000033b2', 'completed');
select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select is(
  (issue_billing_documents('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), null, 'credit_note') ->> 'created')::integer,
  1,
  'm1 erstellt: Anna bekommt ihre Gutschrift, Fabian keine'
);

-- ── Kurs vor Vertragsbeginn eintragen ─────────────────────────────
select ok(
  log_course_for_trainer('00000000-0000-0000-0000-0000000033d1', '00000000-0000-0000-0000-0000000033b1',
    pg_temp.m('m0') + 25, '18:00', '18:30', '00000000-0000-0000-0000-0000000033e1') is not null,
  'Admin trägt Kurs vor Vertragsbeginn ein'
);
select ok(
  log_course_for_trainer('00000000-0000-0000-0000-0000000033d1', '00000000-0000-0000-0000-0000000033b1',
    pg_temp.m('m0') + 25, '18:30', '19:30', '00000000-0000-0000-0000-0000000033e2') is not null,
  'Zweiter Kurs am selben Tag'
);
select throws_ok(
  $$ select log_course_for_trainer('00000000-0000-0000-0000-0000000033d1', '00000000-0000-0000-0000-0000000033b3',
       pg_temp.m('m0') + 25, '18:00', '19:00', '00000000-0000-0000-0000-0000000033e1') $$,
  'trainer_not_cleared',
  'Ohne jede Vereinbarung bleibt es bei trainer_not_cleared'
);
reset role;

select is(
  (select array_agg(distinct billing_month) from course_sessions where trainer_id = '00000000-0000-0000-0000-0000000033b1'),
  array[pg_temp.m('m1')],
  'Beide Kurse sind Nachmeldungen für m1 (erster Monat ohne Gutschrift für Fabian)'
);

-- ── Vorschau ──────────────────────────────────────────────────────
select is(
  (select count(*)::integer from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m0'), null)
   where trainer_id = '00000000-0000-0000-0000-0000000033b1'),
  0,
  'm0: Nachmeldungen stehen nicht im Kursmonat'
);
select is(
  (select change || ' ' || course_count || ' ' || net || ' ' || cardinality(skip_reasons)
   from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), null)
   where trainer_id = '00000000-0000-0000-0000-0000000033b1'),
  'new 2 75.00 0',
  'm1: Fabian neu mit 2 Kursen, 75 € netto nach dem Satz seiner Vereinbarung, nichts übersprungen'
);
select is(
  (select extras -> 'late' from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), null)
   where trainer_id = '00000000-0000-0000-0000-0000000033b1'),
  jsonb_build_object('count', 2, 'from', pg_temp.m('m0') + 25, 'months', jsonb_build_array(to_char(pg_temp.m('m0'), 'YYYY-MM'))),
  'Extras: Nachmeldung mit Anzahl, frühestem Datum und Monat'
);
select is(
  (select array_agg((l ->> 'late')::boolean)
   from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), null) p,
        jsonb_array_elements(p.lines) l
   where p.trainer_id = '00000000-0000-0000-0000-0000000033b1'),
  array[true, true],
  'Zeilen tragen late: true'
);
select is(
  (select change from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), null)
   where trainer_id = '00000000-0000-0000-0000-0000000033b2'),
  'unchanged',
  'Annas m1-Gutschrift bleibt unverändert (keine "late"-Felder in normalen Zeilen)'
);

-- ── Erstellen ─────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select is(
  (issue_billing_documents('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), null, 'credit_note', 'new') ->> 'created')::integer,
  1,
  'm1 „Neu zu erstellen“: Gutschrift für Fabian'
);
reset role;
select is(
  (select net::text || ' ' || (snapshot -> 'extras' -> 'late' ->> 'count') from billing_documents
   where trainer_id = '00000000-0000-0000-0000-0000000033b1' and kind = 'credit_note' and status <> 'cancelled'),
  '75.00 2',
  'Gutschrift m1 mit Nachmeldung im Snapshot'
);
-- Trainer-App: Betrag der Nachmeldungen (Migration 20261206125000).
select pg_temp.login('00000000-0000-0000-0000-0000000033b1');
select is(
  (select (extras -> 'late' ->> 'count') || ' ' || ((extras -> 'late' ->> 'amount')::numeric(10,2))::text
   from get_my_billing_documents() where kind = 'credit_note' and status <> 'cancelled'),
  '2 75.00',
  'Trainer:in sieht Anzahl und Betrag der Nachmeldungen'
);
reset role;
select ok(
  (select bool_and(billing_session_on_document(id)) from course_sessions
   where trainer_id = '00000000-0000-0000-0000-0000000033b1'),
  'Nachgemeldete Kurse gelten als abgerechnet'
);

-- Fabian darf die abgerechnete Nachmeldung nicht mehr löschen (Sperre im Abrechnungsmonat).
select pg_temp.login('00000000-0000-0000-0000-0000000033b1');
select throws_ok(
  $$ delete from course_sessions where trainer_id = '00000000-0000-0000-0000-0000000033b1' $$,
  'course_session_billed',
  'Abgerechnete Nachmeldung ist für die Trainer:in gesperrt'
);
select throws_ok(
  $$ update course_sessions set billing_month = null where trainer_id = '00000000-0000-0000-0000-0000000033b1' $$,
  'not_authorized',
  'Trainer:in setzt billing_month nicht selbst'
);
reset role;

-- ── Auf nächste Gutschrift (defer_billing_courses) ────────────────
-- Anna hat in m0 noch einen Kurs, der nicht abgerechnet ist (m0 hat keine Gutschrift für sie).
insert into course_sessions (id, studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-0000000033f1', '00000000-0000-0000-0000-0000000033d1',
        '00000000-0000-0000-0000-0000000033e2', pg_temp.m('m0') + 10, '09:00', '10:00',
        '00000000-0000-0000-0000-0000000033b2', 'completed');

select pg_temp.login('00000000-0000-0000-0000-0000000033b2');
select throws_ok(
  $$ select defer_billing_courses('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m0'), '00000000-0000-0000-0000-0000000033b2') $$,
  'not_authorized',
  'Trainer:innen dürfen nicht verschieben'
);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select throws_ok(
  $$ select defer_billing_courses('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m2'), '00000000-0000-0000-0000-0000000033b2') $$,
  'month_not_finished',
  'Laufender Monat: nichts zu verschieben'
);
select throws_ok(
  $$ select defer_billing_courses('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), '00000000-0000-0000-0000-0000000033b2') $$,
  'nothing_to_defer',
  'Schon abgerechnete Kurse werden nicht verschoben'
);
select is(
  defer_billing_courses('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m0'), '00000000-0000-0000-0000-0000000033b2'),
  jsonb_build_object('count', 1, 'target_month', pg_temp.m('m2')),
  'Annas m0-Kurs geht auf die nächste Gutschrift: m1 hat schon eine, also m2'
);
reset role;
select is(
  (select count(*)::integer from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m0'), null)
   where trainer_id = '00000000-0000-0000-0000-0000000033b2'),
  0,
  'm0: Annas Kurs steht nicht mehr im Kursmonat'
);
select is(
  (select course_count || ' ' || net || ' ' || (extras -> 'late' ->> 'count')
   from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m2'), null)
   where trainer_id = '00000000-0000-0000-0000-0000000033b2'),
  '1 40.00 1',
  'm2: Annas Nachmeldung mit ihrem Satz vom Kursdatum'
);
select is(
  (select change from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), null)
   where trainer_id = '00000000-0000-0000-0000-0000000033b2'),
  'unchanged',
  'm1 bleibt unverändert'
);

-- ── Zurücknehmen ──────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select throws_ok(
  $$ select undo_billing_course_deferral('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m1'), '00000000-0000-0000-0000-0000000033b1') $$,
  'nothing_to_defer',
  'Schon abgerechnete Nachmeldung lässt sich nicht zurücknehmen'
);
select is(
  undo_billing_course_deferral('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m2'), '00000000-0000-0000-0000-0000000033b2'),
  1,
  'Annas Nachmeldung zurückgenommen'
);
reset role;
select is(
  (select billing_month from course_sessions where id = '00000000-0000-0000-0000-0000000033f1'),
  null::date,
  'billing_month wieder leer'
);
select is(
  (select change || ' ' || course_count from billing_preview_rows('00000000-0000-0000-0000-0000000033c0', pg_temp.m('m0'), null)
   where trainer_id = '00000000-0000-0000-0000-0000000033b2'),
  'new 1',
  'Kurs steht wieder in m0'
);

-- ── Helfer ────────────────────────────────────────────────────────
select is(
  billing_line_fee('hourly', 50, 30, false) || ' ' || billing_line_fee('hourly', 50, 50, true) || ' '
    || billing_line_fee('per_course', 40, 30, false) || ' ' || coalesce(billing_line_fee('fixed', 500, 60, false)::text, 'null'),
  '25.00 50.00 40.00 null',
  'billing_line_fee wie billing_export_rows'
);

select * from finish();
rollback;
