-- pgTAP-Test für Migration 20261203230000_billing_correction_items (Korrektur mit Vorschlägen):
--   * request_billing_correction: Punkte je Fall, Prüfungen (Kurs auf dem Beleg, Datum im Monat).
--   * apply/reject/done/reopen je Fall, Streichen beim anderen Trainer, Anpassen.
--   * Rechte: Trainer:in selbst nicht, Kurskoordination nur ihr Studio und keine Vereinbarung.
--   * Vertragsart/Vergütung: Vereinbarung umgestellt, Beleg ersetzt, Rückgängig.
--   * finish_billing_correction, Listen für Admin und Trainer:in.
--   * Gesperrter Monat (class-y-Rechnung): Übernehmen wird abgelehnt.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(61);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000041a1', 'admin@korr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000041a2', 'koord@korr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000041b1', 'lena@korr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000041b2', 'tom@korr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000041c1', 'fremd@korr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000041d1', 'plattform@korr.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Lena Berger' where id = '00000000-0000-0000-0000-0000000041b1';
update profiles set full_name = 'Tom Krüger' where id = '00000000-0000-0000-0000-0000000041b2';

create temp table tmp_k (k text primary key, id uuid, d date);
grant all on tmp_k to authenticated;
insert into tmp_k (k, d) values ('m', date_trunc('month', current_date - interval '1 month')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_k where k = 'm' $$;
create function pg_temp.id(p text) returns uuid language sql stable as $$ select id from tmp_k where k = p $$;

insert into companies (id, name) values ('00000000-0000-0000-0000-0000000041e0', 'Korrektur GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000041a1', '00000000-0000-0000-0000-0000000041e0');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-0000000041f1', '00000000-0000-0000-0000-0000000041e0', 'City Nord'),
  ('00000000-0000-0000-0000-0000000041f2', '00000000-0000-0000-0000-0000000041e0', 'Altstadt');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-0000000041a2', '00000000-0000-0000-0000-0000000041f2');
insert into studio_admin_permissions (company_id, billing) values ('00000000-0000-0000-0000-0000000041e0', 'allowed');
insert into course_types (id, company_id, name, default_duration_min) values
  ('00000000-0000-0000-0000-000000004101', '00000000-0000-0000-0000-0000000041e0', 'Zumba', 60),
  ('00000000-0000-0000-0000-000000004102', '00000000-0000-0000-0000-0000000041e0', 'Pilates', 45);
insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status, approval_status)
values
  ('00000000-0000-0000-0000-0000000041c7', '00000000-0000-0000-0000-0000000041e0', '00000000-0000-0000-0000-0000000041b1',
   'freelancer', 'per_course', 30, pg_temp.m() - 90, 'active', 'approved'),
  ('00000000-0000-0000-0000-0000000041c8', '00000000-0000-0000-0000-0000000041e0', '00000000-0000-0000-0000-0000000041b2',
   'freelancer', 'per_course', 30, pg_temp.m() - 90, 'active', 'approved');
update contracts set confirmed_at = now() where id = '00000000-0000-0000-0000-0000000041c7';

-- Kursplan City Nord: Slot von Tom am Wochentag des 10. im Vormonat.
insert into course_plans (id, studio_id, valid_from, status)
values ('00000000-0000-0000-0000-000000004191', '00000000-0000-0000-0000-0000000041f1', pg_temp.m() - 90, 'active');
insert into course_plan_slots (id, course_plan_id, weekday, start_time, end_time, course_type_id, trainer_id)
values ('00000000-0000-0000-0000-000000004192', '00000000-0000-0000-0000-000000004191',
        extract(isodow from pg_temp.m() + 9)::smallint, '19:00', '20:00',
        '00000000-0000-0000-0000-000000004101', '00000000-0000-0000-0000-0000000041b2');

insert into course_sessions (id, studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time, trainer_id, status)
values
  -- Lena: zwei Kurse in City Nord, einer in Altstadt
  ('00000000-0000-0000-0000-000000004111', '00000000-0000-0000-0000-0000000041f1', null,
   '00000000-0000-0000-0000-000000004101', pg_temp.m() + 2, '18:00', '19:00', '00000000-0000-0000-0000-0000000041b1', 'completed'),
  ('00000000-0000-0000-0000-000000004112', '00000000-0000-0000-0000-0000000041f1', null,
   '00000000-0000-0000-0000-000000004101', pg_temp.m() + 4, '18:00', '19:00', '00000000-0000-0000-0000-0000000041b1', 'completed'),
  ('00000000-0000-0000-0000-000000004113', '00000000-0000-0000-0000-0000000041f2', null,
   '00000000-0000-0000-0000-000000004102', pg_temp.m() + 6, '09:30', '10:15', '00000000-0000-0000-0000-0000000041b1', 'completed'),
  -- Tom hat den Plan-Termin am 10. eingetragen (eigentlich hat Lena vertreten).
  ('00000000-0000-0000-0000-000000004121', '00000000-0000-0000-0000-0000000041f1', '00000000-0000-0000-0000-000000004192',
   '00000000-0000-0000-0000-000000004101', pg_temp.m() + 9, '19:00', '20:00', '00000000-0000-0000-0000-0000000041b2', 'completed');

insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, net, gross, snapshot)
values
  ('00000000-0000-0000-0000-0000000041aa', '00000000-0000-0000-0000-0000000041e0', '00000000-0000-0000-0000-0000000041b1',
   pg_temp.m(), 'credit_note', 'G-KORR-1', 'open', 90, 90,
   jsonb_build_object('lines', jsonb_build_array(
     jsonb_build_object('key', 'session:00000000-0000-0000-0000-000000004111', 'date', pg_temp.m() + 2, 'start', '18:00', 'end', '19:00', 'course', 'Zumba', 'studio', 'City Nord', 'studio_id', '00000000-0000-0000-0000-0000000041f1', 'fee', 30),
     jsonb_build_object('key', 'session:00000000-0000-0000-0000-000000004112', 'date', pg_temp.m() + 4, 'start', '18:00', 'end', '19:00', 'course', 'Zumba', 'studio', 'City Nord', 'studio_id', '00000000-0000-0000-0000-0000000041f1', 'fee', 30),
     jsonb_build_object('key', 'session:00000000-0000-0000-0000-000000004113', 'date', pg_temp.m() + 6, 'start', '09:30', 'end', '10:15', 'course', 'Pilates', 'studio', 'Altstadt', 'studio_id', '00000000-0000-0000-0000-0000000041f2', 'fee', 30)))),
  ('00000000-0000-0000-0000-0000000041ab', '00000000-0000-0000-0000-0000000041e0', '00000000-0000-0000-0000-0000000041b2',
   pg_temp.m(), 'credit_note', 'G-KORR-2', 'open', 30, 30,
   jsonb_build_object('lines', jsonb_build_array(
     jsonb_build_object('key', 'session:00000000-0000-0000-0000-000000004121', 'date', pg_temp.m() + 9, 'start', '19:00', 'end', '20:00', 'course', 'Zumba', 'studio', 'City Nord', 'studio_id', '00000000-0000-0000-0000-0000000041f1', 'fee', 30))));

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create function pg_temp.item(p_pos integer, p_key text default 'c1') returns uuid language sql stable security definer as $$
  select i.id from billing_correction_items i
  where i.comment_id = (select id from tmp_k where k = p_key) and i.position = p_pos
$$;
grant execute on function pg_temp.item(integer, text) to authenticated;

-- ── Korrekturwunsch mit Punkten ───────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000041b1');
select throws_ok(
  $$ select request_billing_correction('00000000-0000-0000-0000-0000000041aa', '', '[]') $$,
  'P0001', 'comment_required', 'Ohne Text und ohne Punkte geht nichts');
select throws_ok(
  $$ select request_billing_correction('00000000-0000-0000-0000-0000000041aa', null,
       '[{"kind":"extra_session","session_id":"00000000-0000-0000-0000-000000004121","reason":"cancelled"}]') $$,
  'P0001', 'session_not_on_document', 'Fremder Kurs steht nicht auf ihrem Beleg');
select throws_ok(
  format($$ select request_billing_correction('00000000-0000-0000-0000-0000000041aa', null,
       '[{"kind":"missing_session","date":"%s","studio_id":"00000000-0000-0000-0000-0000000041f1","course_type_id":"00000000-0000-0000-0000-000000004101","start_time":"18:00","end_time":"19:00"}]') $$,
       pg_temp.m() - 1),
  'P0001', 'date_not_in_month', 'Datum außerhalb des Belegmonats');
select throws_ok(
  $$ select request_billing_correction('00000000-0000-0000-0000-0000000041aa', null,
       '[{"kind":"session_change","session_id":"00000000-0000-0000-0000-000000004112","end_time":"19:00"}]') $$,
  'P0001', 'nothing_changed', 'Falsch erfasst ohne Änderung');
select throws_ok(
  $$ select request_billing_correction('00000000-0000-0000-0000-0000000041ab', 'Hallo', '[]') $$,
  'P0001', 'document_not_found', 'Beleg einer anderen Person');

select lives_ok(
  format($$ insert into tmp_k (k, id) select 'c1', request_billing_correction('00000000-0000-0000-0000-0000000041aa',
       'Danke fürs Prüfen!', '[
         {"kind":"missing_session","date":"%1$s","slot_id":"00000000-0000-0000-0000-000000004192","note":"Vertretung für Tom"},
         {"kind":"extra_session","session_id":"00000000-0000-0000-0000-000000004111","reason":"cancelled","note":"Wasserschaden"},
         {"kind":"session_change","session_id":"00000000-0000-0000-0000-000000004112","end_time":"19:30"},
         {"kind":"other","note":"Bitte IBAN prüfen"},
         {"kind":"session_change","session_id":"00000000-0000-0000-0000-000000004113","participant_count":12},
         {"kind":"missing_session","date":"%2$s","studio_id":"00000000-0000-0000-0000-0000000041f1","course_type_id":"00000000-0000-0000-0000-000000004102","start_time":"10:00","end_time":"10:45"}
       ]') $$, pg_temp.m() + 9, pg_temp.m() + 11),
  'Lena sendet sechs Punkte');
reset role;

select is((select status from billing_documents where id = '00000000-0000-0000-0000-0000000041aa'),
  'correction_requested', 'Beleg steht auf Korrekturwunsch');
select is((select count(*)::int from billing_correction_items where comment_id = pg_temp.id('c1')), 6, 'Sechs Punkte gespeichert');
select is((select other_session_id from billing_correction_items where id = pg_temp.item(1)),
  '00000000-0000-0000-0000-000000004121'::uuid, 'Kurs fehlt: Toms Eintrag erkannt');
select is((select proposal ->> 'slot_trainer_name' from billing_correction_items where id = pg_temp.item(1)),
  'Tom Krüger', 'Plan-Termin gehört Tom');
select is((select count(*)::int from billing_notifications where comment_id = pg_temp.id('c1') and kind = 'correction_request'),
  2, 'Mail an Admin und Kurskoordination in der Outbox');
select ok(billing_correction_item_text((select i from billing_correction_items i where i.id = pg_temp.item(2)))
  like 'Kurs zu viel: % · ausgefallen', 'Punkt als Text für die Mail');

-- Optionen für den Dialog
select pg_temp.login('00000000-0000-0000-0000-0000000041b1');
select ok(jsonb_array_length(get_billing_correction_options('00000000-0000-0000-0000-0000000041aa') -> 'lines') = 3,
  'Dialog: drei Kurse vom Beleg');
select ok(exists (select 1 from jsonb_array_elements(get_billing_correction_options('00000000-0000-0000-0000-0000000041aa') -> 'slots') s
                  where s ->> 'slot_id' = '00000000-0000-0000-0000-000000004192' and (s ->> 'taken')::boolean),
  'Dialog: Plan-Termin von Tom, schon eingetragen');

-- ── Rechte ─────────────────────────────────────────────────────────
select throws_ok($$ select apply_billing_correction_item(pg_temp.item(2)) $$,
  'P0001', 'not_authorized', 'Trainerin übernimmt nicht selbst');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000041c1');
select throws_ok($$ select reject_billing_correction_item(pg_temp.item(2), null) $$,
  'P0001', 'not_authorized', 'Fremde Person lehnt nicht ab');
select throws_ok($$ select * from get_billing_correction_items('00000000-0000-0000-0000-0000000041e0', pg_temp.m()) $$,
  'P0001', 'not_authorized', 'Fremde Person sieht keine Punkte');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000041a2');
select throws_ok($$ select apply_billing_correction_item(pg_temp.item(2)) $$,
  'P0001', 'not_authorized', 'Kurskoordination Altstadt: kein Kurs aus City Nord');
select lives_ok($$ select apply_billing_correction_item(pg_temp.item(5)) $$,
  'Kurskoordination Altstadt übernimmt den Kurs aus Altstadt');
reset role;
select is((select participant_count from course_sessions where id = '00000000-0000-0000-0000-000000004113'),
  12, 'Teilnehmerzahl geändert');

-- ── Admin entscheidet ──────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000041a1');
select throws_ok($$ select apply_billing_correction_item(pg_temp.item(1)) $$,
  'P0001', 'strike_decision_required', 'Kurs fehlt: ohne Entscheidung zu Tom keine Übernahme');
select lives_ok($$ select apply_billing_correction_item(pg_temp.item(1), null, true) $$,
  'Kurs fehlt: bei Tom streichen und übernehmen');
reset role;
select is((select trainer_id from course_sessions where id = '00000000-0000-0000-0000-000000004121'),
  '00000000-0000-0000-0000-0000000041b1'::uuid, 'Toms Eintrag gehört jetzt Lena');
select is((select is_substitution from course_sessions where id = '00000000-0000-0000-0000-000000004121'),
  true, 'Als Vertretung markiert');
select is((select status || '|' || strike_other from billing_correction_items where id = pg_temp.item(1)),
  'accepted|true', 'Punkt übernommen, bei Tom gestrichen');

select pg_temp.login('00000000-0000-0000-0000-0000000041a1');
select lives_ok($$ select apply_billing_correction_item(pg_temp.item(2)) $$, 'Kurs zu viel: ausgefallen');
select lives_ok($$ select apply_billing_correction_item(pg_temp.item(3), '{"end_time":"19:45"}') $$,
  'Falsch erfasst: angepasst übernommen');
select throws_ok($$ select apply_billing_correction_item(pg_temp.item(3)) $$,
  'P0001', 'item_not_open', 'Schon entschieden');
select throws_ok($$ select apply_billing_correction_item(pg_temp.item(4)) $$,
  'P0001', 'item_manual', 'Etwas anderes: nicht automatisch');
select lives_ok($$ select mark_billing_correction_item_done(pg_temp.item(4)) $$, 'Etwas anderes: erledigt');
select lives_ok($$ select apply_billing_correction_item(pg_temp.item(6)) $$, 'Anderer Kurs: eingetragen');
reset role;
select is((select status from course_sessions where id = '00000000-0000-0000-0000-000000004111'),
  'cancelled', 'Kurs ausgefallen');
select is((select end_time::text from course_sessions where id = '00000000-0000-0000-0000-000000004112'),
  '19:45:00', 'Ende angepasst');
select is((select status || '|' || (adjustment ->> 'end_time') from billing_correction_items where id = pg_temp.item(3)),
  'adjusted|19:45', 'Status „Angepasst übernommen“');
select is((select count(*)::int from course_sessions
           where trainer_id = '00000000-0000-0000-0000-0000000041b1' and date = pg_temp.m() + 11
             and start_time = '10:00' and status = 'completed'),
  1, 'Neuer Kurs für Lena eingetragen');

-- Rückgängig und Ablehnen
select pg_temp.login('00000000-0000-0000-0000-0000000041a1');
select lives_ok($$ select reopen_billing_correction_item(pg_temp.item(2)) $$, 'Rückgängig');
reset role;
select is((select status from course_sessions where id = '00000000-0000-0000-0000-000000004111'),
  'completed', 'Kurs wieder gegeben');
select pg_temp.login('00000000-0000-0000-0000-0000000041a1');
select lives_ok($$ select reject_billing_correction_item(pg_temp.item(2), 'Laut Liste fand der Kurs statt.') $$, 'Ablehnen mit Grund');
select throws_ok($$ select reject_billing_correction_request('00000000-0000-0000-0000-0000000041aa', null) $$,
  'P0001', 'correction_items_applied', 'Ganzer Wunsch nicht mehr ablehnbar, wenn Punkte übernommen sind');

-- Listen
select is((select count(*)::int from get_billing_correction_items('00000000-0000-0000-0000-0000000041e0', pg_temp.m())),
  6, 'Admin sieht sechs Punkte');
select is((select other_trainer_name from get_billing_correction_items('00000000-0000-0000-0000-0000000041e0', pg_temp.m())
           where id = pg_temp.item(1)),
  'Tom Krüger', 'Admin sieht, bei wem gestrichen wurde');

-- Fertig
select lives_ok($$ select finish_billing_correction(pg_temp.id('c1')) $$, 'Fertig');
select throws_ok($$ select reopen_billing_correction_item(pg_temp.item(3)) $$,
  'P0001', 'item_not_open', 'Nach „Fertig“ kein Rückgängig');
reset role;
select ok((select resolved_at is not null from billing_comments where id = pg_temp.id('c1')), 'Korrekturwunsch erledigt');
select is((select status from billing_documents where id = '00000000-0000-0000-0000-0000000041aa'),
  'correction_requested', 'Beleg wartet auf die neue Version unter „Korrekturen“');

-- Verlauf der Trainerin, ohne Infos zu anderen
select pg_temp.login('00000000-0000-0000-0000-0000000041b1');
select is((select jsonb_array_length(items) from get_my_billing_correction_history() where comment_id = pg_temp.id('c1')),
  6, 'Trainerin sieht ihre sechs Punkte');
select ok(not exists (
    select 1 from get_my_billing_correction_history() h, jsonb_array_elements(h.items) i
    where i -> 'proposal' ? 'slot_trainer_name' or i -> 'before' ? 'other_trainer_id'),
  'Keine Infos zu anderen Trainer:innen');

-- ── Vertragsart und Vergütung ──────────────────────────────────────
select lives_ok(
  $$ insert into tmp_k (k, id) select 'c2', request_billing_correction('00000000-0000-0000-0000-0000000041aa', null,
       '[{"kind":"contract_rate","rate_amount":35},{"kind":"contract_type","employment_type":"minijob"}]') $$,
  'Lena meldet Vergütung und Vertragsart');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000041a2');
select throws_ok($$ select apply_billing_correction_item(pg_temp.item(1, 'c2')) $$,
  'P0001', 'not_authorized', 'Kurskoordination ändert keine Vereinbarung');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000041a1');
select lives_ok($$ select apply_billing_correction_item(pg_temp.item(1, 'c2')) $$, 'Vergütung übernommen');
select lives_ok($$ select apply_billing_correction_item(pg_temp.item(2, 'c2')) $$, 'Vertragsart übernommen');
reset role;
select is((select rate_amount from contracts where id = '00000000-0000-0000-0000-0000000041c7'), 35.00, 'Neuer Satz');
select is((select employment_type || '|' || (confirmed_at is null) from contracts where id = '00000000-0000-0000-0000-0000000041c7'),
  'minijob|true', 'Vertragsart umgestellt, Bestätigung zurückgesetzt');
select is((select status from billing_documents where id = '00000000-0000-0000-0000-0000000041aa'),
  'superseded', 'Gutschrift ersetzt (kein Storno)');
select pg_temp.login('00000000-0000-0000-0000-0000000041a1');
select lives_ok($$ select reopen_billing_correction_item(pg_temp.item(2, 'c2')) $$, 'Vertragsart rückgängig');
reset role;
select is((select employment_type || '|' || (confirmed_at is not null) from contracts where id = '00000000-0000-0000-0000-0000000041c7'),
  'freelancer|true', 'Vereinbarung wie vorher');
select is((select status from billing_documents where id = '00000000-0000-0000-0000-0000000041aa'),
  'correction_requested', 'Beleg wieder im Korrekturwunsch');

-- ── Gesperrter Monat (class-y-Rechnung) ────────────────────────────
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000041d1');
update companies set studio_code = 'KORR', street = 'Hauptstr.', house_number = '1', postal_code = '48143', city = 'Münster'
where id = '00000000-0000-0000-0000-0000000041e0';
update studios set created_at = pg_temp.m() - 60 where company_id = '00000000-0000-0000-0000-0000000041e0';
insert into platform_invoice_issuer (name, street, house_number, postal_code, city, tax_number)
values ('Jana Test', 'Weg', '2', '48149', 'Münster', '337/5000/1234')
on conflict (id) do nothing;
insert into company_platform_pricing (company_id, billing_start)
values ('00000000-0000-0000-0000-0000000041e0', (pg_temp.m() - interval '1 month')::date);
-- Tom hat im Monat keinen Kurs mehr (an Lena umgetragen); ein eigener Kurs für ihn, damit er zählt.
-- In Altstadt (ohne Kursplan): ein Ad-hoc-Kurs in City Nord stünde in der Prüfliste, würde
-- zurückgehalten und für die class-y-Rechnung nicht gezählt.
insert into course_sessions (id, studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-000000004122', '00000000-0000-0000-0000-0000000041f2',
        '00000000-0000-0000-0000-000000004101', pg_temp.m() + 14, '18:00', '19:00', '00000000-0000-0000-0000-0000000041b2', 'completed');
insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, net, gross, snapshot)
values ('00000000-0000-0000-0000-0000000041ac', '00000000-0000-0000-0000-0000000041e0', '00000000-0000-0000-0000-0000000041b2',
   pg_temp.m(), 'credit_note', 'G-KORR-3', 'open', 30, 30,
   jsonb_build_object('lines', jsonb_build_array(
     jsonb_build_object('key', 'session:00000000-0000-0000-0000-000000004122', 'date', pg_temp.m() + 14, 'start', '18:00', 'end', '19:00', 'course', 'Zumba', 'studio', 'Altstadt', 'studio_id', '00000000-0000-0000-0000-0000000041f2', 'fee', 30))));
update billing_documents set status = 'superseded' where id = '00000000-0000-0000-0000-0000000041ab';

select pg_temp.login('00000000-0000-0000-0000-0000000041d1');
select lives_ok($$ select issue_platform_invoice('00000000-0000-0000-0000-0000000041e0', pg_temp.m()) $$,
  'class-y-Rechnung für den Monat ausgestellt');
reset role;
set constraints all immediate;

select pg_temp.login('00000000-0000-0000-0000-0000000041b2');
select lives_ok(
  $$ insert into tmp_k (k, id) select 'c3', request_billing_correction('00000000-0000-0000-0000-0000000041ac', null,
       '[{"kind":"contract_type","employment_type":"minijob"}]') $$,
  'Tom meldet eine andere Vertragsart');
reset role;
-- Die Sperre prüft wie im Betrieb (deferred) erst den Endstand der Übernahme: Vertragsart
-- umgestellt UND Gutschrift ersetzt. Mit „immediate“ würde sie schon nach der Vertragsart
-- prüfen (Gutschrift noch aktiv, Zählung gleich) und den Endstand in derselben Anweisung
-- nicht mehr ansehen.
set constraints all deferred;
select pg_temp.login('00000000-0000-0000-0000-0000000041a1');
select lives_ok(
  $$ select apply_billing_correction_item(pg_temp.item(1, 'c3')) $$,
  'Übernahme der Vertragsart läuft bis zum Ende der Transaktion durch');
reset role;
select throws_ok(
  $$ set constraints all immediate $$,
  'month_invoiced', 'Abgerechneter Monat: Umstellung freiberuflich → angestellt wird abgelehnt');

select * from finish();
rollback;
