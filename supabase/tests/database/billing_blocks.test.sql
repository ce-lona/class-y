-- pgTAP-Test für die Abrechnungs-Bausteine (Migration 20261129160000_billing_blocks):
-- Abzugszeile, Rundung, Provision nach Teilnehmerzahl, Kurskoordinations-Pauschale,
-- Gutschrift als Summenzeile, Überweisung („bezahlt“) und Lohnliste.
-- Läuft in einer Transaktion und wird zurückgerollt. Abrechnungsmonat ist der vorletzte Monat.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(40);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000007a1', 'admin@blocks.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a2', 'coord@blocks.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b1', 'sabine@blocks.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b2', 'lena@blocks.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b3', 'marco@blocks.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000c090', 'Blocks GmbH', 'Musterstraße', '12', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000c090');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000c191', '00000000-0000-0000-0000-00000000c090', 'Studio Nord'),
  ('00000000-0000-0000-0000-00000000c292', '00000000-0000-0000-0000-00000000c090', 'Studio Süd');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000c191');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000c393', '00000000-0000-0000-0000-00000000c090', 'Zumba', 60);

create temp table tmp_bb (k text primary key, id uuid, d date);
grant all on tmp_bb to authenticated;
insert into tmp_bb (k, d) values ('m', date_trunc('month', current_date - interval '2 months')::date);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create function pg_temp.m() returns date language sql stable as $$
  select d from tmp_bb where k = 'm'
$$;

create function pg_temp.id(key text) returns uuid language sql stable as $$
  select id from tmp_bb where k = key
$$;

-- Erster Tag im Abrechnungsmonat mit ISO-Wochentag n (1 = Montag).
create function pg_temp.wd(n integer) returns date language sql stable as $$
  select pg_temp.m() + ((n - extract(isodow from pg_temp.m())::integer + 7) % 7)
$$;

-- ── Hilfsfunktionen: Rundung und Zeitfenster ───────────────────
select is(billing_hours(50, true), 1::numeric, 'Rundung: 50 Min. = 1 Std.');
select is(round(billing_hours(40, true), 4), 0.6667, 'Rundung: 40 Min. bleiben anteilig');
select is(billing_hours(105, true), 2::numeric, 'Rundung: 105 Min. = 2 Std.');
select is(round(billing_hours(50, false), 4), 0.8333, 'Ohne Rundung: 50 Min. anteilig');

select is(
  array[
    billing_provision_threshold(billing_rules_for('00000000-0000-0000-0000-00000000c090'), pg_temp.wd(1), '09:30'),
    billing_provision_threshold(billing_rules_for('00000000-0000-0000-0000-00000000c090'), pg_temp.wd(1), '12:00'),
    billing_provision_threshold(billing_rules_for('00000000-0000-0000-0000-00000000c090'), pg_temp.wd(2), '18:15'),
    billing_provision_threshold(billing_rules_for('00000000-0000-0000-0000-00000000c090'), pg_temp.wd(6), '10:00')
  ],
  array[25, 35, 35, 35],
  'Schwellen: Mo–Fr 07–12 ab 25, 12 Uhr gehört zum nächsten Fenster, abends und Sa ab 35'
);

select ok(
  billing_provision_threshold(billing_rules_for('00000000-0000-0000-0000-00000000c090'), pg_temp.wd(3), '06:30') is null
  and billing_provision_threshold(billing_rules_for('00000000-0000-0000-0000-00000000c090'), pg_temp.wd(3), '23:00') is null,
  'Start außerhalb aller Fenster: keine Schwelle'
);

-- ── Verträge ───────────────────────────────────────────────────
-- Sabine: Freelancerin 50 €/Kurs mit Provision, regelbesteuert. Lena: Freelancerin 40 €/Kurs,
-- Kleinunternehmerin. Marco: Minijob 15 €/Std.
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
insert into tmp_bb (k, id) select 'c_sabine', offer_contract('00000000-0000-0000-0000-00000000c090', 'sabine@blocks.test', 'freelancer', 'per_course', 50, pg_temp.m() - 30, null);
insert into tmp_bb (k, id) select 'c_lena', offer_contract('00000000-0000-0000-0000-00000000c090', 'lena@blocks.test', 'freelancer', 'per_course', 40, pg_temp.m() - 30, null);
insert into tmp_bb (k, id) select 'c_marco', offer_contract('00000000-0000-0000-0000-00000000c090', 'marco@blocks.test', 'minijob', 'hourly', 15, pg_temp.m() - 30, null);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');
select accept_contract_with_master_data(pg_temp.id('c_sabine'), 'Sabine Muster', 'Lindenweg', '4', '48143', 'Münster', 'DE02120300000000202051', '99/123/45678', null, false, true);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');
select accept_contract_with_master_data(pg_temp.id('c_lena'), 'Lena Probe', 'Gartenstraße', '21', '48143', 'Münster', 'DE02120300000000202051', null, 'DE123456789', true, true);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b3');
select accept_contract_with_master_data(pg_temp.id('c_marco'), 'Marco Beispiel', 'Hauptstraße', '8', '48143', 'Münster', 'DE02120300000000202051', null, null, null, false);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
select confirm_contract(pg_temp.id('c_sabine'));
select confirm_contract(pg_temp.id('c_lena'));
select confirm_contract(pg_temp.id('c_marco'));

-- ── Vertragsoptionen ───────────────────────────────────────────
select lives_ok(
  $$ select set_contract_billing_options(pg_temp.id('c_sabine'), null, true, 'list', null);
     select set_contract_billing_options(pg_temp.id('c_marco'), 'P-7', false, 'summary', 'egal') $$,
  'Company-Admin setzt Provision und Abrechnungsnummer'
);

select is(
  (select supplier_number || ' / ' || credit_note_form from get_contract_billing_options('00000000-0000-0000-0000-00000000c090')
   where contract_id = pg_temp.id('c_marco')),
  'P-7 / list',
  'Gutschrift-Form gilt nur für Freiberufler:innen'
);

select throws_ok(
  $$ select set_contract_billing_options(pg_temp.id('c_lena'), null, false, 'summary', '  ') $$,
  'credit_note_label_required',
  'Summenzeile braucht eine Bezeichnung'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a2');
select throws_ok(
  $$ select set_contract_billing_options(pg_temp.id('c_sabine'), 'X', false, 'list', null) $$,
  'not_authorized',
  'Studio-Admin darf Vertragsoptionen nicht ändern'
);
select throws_ok(
  $$ select get_contract_billing_options('00000000-0000-0000-0000-00000000c090') $$,
  'not_authorized',
  'Studio-Admin sieht Vertragsoptionen nicht'
);

-- ── Regeln: nur Company-Admins, Abzug nur mit Bestätigung ──────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');

select throws_ok(
  $$ insert into company_billing_rules (company_id, deduction_enabled, deduction_amount)
     values ('00000000-0000-0000-0000-00000000c090', true, 2.5) $$,
  '23514',
  null,
  'Abzugszeile lässt sich ohne Bestätigung nicht einschalten'
);

select throws_ok(
  $$ insert into company_billing_rules (company_id, deduction_amount)
     values ('00000000-0000-0000-0000-00000000c090', 4.5) $$,
  '23514',
  null,
  'Abzug höchstens 4,00 €'
);

select throws_ok(
  $$ insert into company_billing_rules (company_id, payer_iban)
     values ('00000000-0000-0000-0000-00000000c090', 'DE00120300000000202051') $$,
  'invalid_iban',
  'Auftraggeber-IBAN wird geprüft'
);

select lives_ok(
  $$ insert into company_billing_rules (
       company_id, deduction_enabled, deduction_confirmed, deduction_amount, deduction_min_net,
       round_45, provision_enabled, coordination_enabled, coordination_document,
       payer_name, payer_iban, payer_bic, deduction_confirmed_by)
     values ('00000000-0000-0000-0000-00000000c090', true, true, 2.5, 50, true, true, true, 'line',
             'Blocks GmbH', 'de02 1203 0000 0000 2020 51', 'byladem1001', '00000000-0000-0000-0000-0000000007b1') $$,
  'Company-Admin bestätigt und schaltet die Abzugszeile ein'
);

select is(
  (select deduction_confirmed_by::text || ' / ' || (deduction_confirmed_at is not null)::text || ' / ' || payer_iban || ' / ' || payer_bic
   from company_billing_rules where company_id = '00000000-0000-0000-0000-00000000c090'),
  '00000000-0000-0000-0000-0000000007a1 / true / DE02120300000000202051 / BYLADEM1001',
  'Wer/wann bestätigt hat, setzt die Datenbank; Konto wird normalisiert'
);

insert into studio_coordination_fees (company_id, studio_id, trainer_id, amount) values
  ('00000000-0000-0000-0000-00000000c090', '00000000-0000-0000-0000-00000000c191', '00000000-0000-0000-0000-0000000007b1', 120),
  ('00000000-0000-0000-0000-00000000c090', '00000000-0000-0000-0000-00000000c292', '00000000-0000-0000-0000-0000000007b3', 60);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a2');
select is(
  (select count(*) from company_billing_rules) + (select count(*) from studio_coordination_fees),
  0::bigint,
  'Studio-Admin sieht weder Regeln noch Pauschalen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');
select is(
  (select count(*) from studio_coordination_fees),
  0::bigint,
  'Trainerin sieht keine Pauschalen'
);

-- ── Kurse im Monat ─────────────────────────────────────────────
--   Sabine: Mo 09:30 (28 TN, Schwelle 25 → 5 €), Di 18:15–19:30 (36 TN → 2 angef. Std. → 10 €),
--           Mi 06:30 (40 TN, kein Fenster), Sa 10:00 (20 TN, unter 35)
--   Lena:   Do 18:00 (10 TN)
--   Marco:  Mo 17:00–17:50 (Minijob, mit Rundung 1 Std.)
reset role;
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status, participant_count)
values
  ('00000000-0000-0000-0000-00000000c191', '00000000-0000-0000-0000-00000000c393', pg_temp.wd(1), '09:30', '10:30', '00000000-0000-0000-0000-0000000007b1', 'completed', 28),
  ('00000000-0000-0000-0000-00000000c191', '00000000-0000-0000-0000-00000000c393', pg_temp.wd(2), '18:15', '19:30', '00000000-0000-0000-0000-0000000007b1', 'completed', 36),
  ('00000000-0000-0000-0000-00000000c191', '00000000-0000-0000-0000-00000000c393', pg_temp.wd(3), '06:30', '07:30', '00000000-0000-0000-0000-0000000007b1', 'completed', 40),
  ('00000000-0000-0000-0000-00000000c292', '00000000-0000-0000-0000-00000000c393', pg_temp.wd(6), '10:00', '11:30', '00000000-0000-0000-0000-0000000007b1', 'completed', 20),
  ('00000000-0000-0000-0000-00000000c292', '00000000-0000-0000-0000-00000000c393', pg_temp.wd(4), '18:00', '19:00', '00000000-0000-0000-0000-0000000007b2', 'completed', 10),
  ('00000000-0000-0000-0000-00000000c191', '00000000-0000-0000-0000-00000000c393', pg_temp.wd(1), '17:00', '17:50', '00000000-0000-0000-0000-0000000007b3', 'completed', null);

-- ── Vorschau und Ausstellen (Koordination als Zeile) ───────────
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');

-- Sabine: 4 × 50 + Provision 15 + Koordination 120 = 335 − Abzug 2,50 = 332,50 + 19 % USt
select is(
  (select net || ' / ' || gross from get_billing_preview('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null)
   where trainer_name = 'Sabine Muster' and purpose = 'courses'),
  '332.50 / 395.68',
  'Gutschrift mit Provision, Koordinationszeile und Abzug vor USt'
);

select is(
  (select (extras -> 'provision' ->> 'amount') || ' / ' || (extras -> 'provision' ->> 'count') || ' / '
          || (extras -> 'deduction' ->> 'label') || ' / ' || (extras -> 'coordination' -> 0 ->> 'studio')
   from get_billing_preview('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null)
   where trainer_name = 'Sabine Muster'),
  '15.00 / 2 / Verwaltungspauschale / Studio Nord',
  'Provision (2 Kurse über der Schwelle), Abzug und Koordination stehen in extras'
);

-- Lena: 40 € liegt unter der Mindestsumme 50 € → kein Abzug, keine Provision (nicht im Vertrag)
select is(
  (select gross || ' / ' || extras::text from get_billing_preview('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null)
   where trainer_name = 'Lena Probe'),
  '40.00 / {}',
  'Unter der Mindestsumme: kein Abzug'
);

select is(
  (select count(*) from get_billing_preview('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null)
   where trainer_name = 'Marco Beispiel'),
  0::bigint,
  'Koordinationspauschale von Angestellten landet nicht auf einem Beleg'
);

select is(
  (select issue_billing_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null) ->> 'created'),
  '2',
  'Zwei Gutschriften ausgestellt'
);

insert into tmp_bb (k, id)
select 'gs_sabine_1', id from get_billing_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m())
where trainer_name = 'Sabine Muster' and kind = 'credit_note';

-- ── Koordination als eigene Gutschrift ─────────────────────────
reset role;
update company_billing_rules set coordination_document = 'own'
where company_id = '00000000-0000-0000-0000-00000000c090';
insert into studio_coordination_fees (company_id, studio_id, trainer_id, amount) values
  ('00000000-0000-0000-0000-00000000c090', '00000000-0000-0000-0000-00000000c292', '00000000-0000-0000-0000-0000000007b2', 80);
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');

select is(
  (select string_agg(purpose || ':' || change || ':' || gross, ', ' order by purpose)
   from get_billing_preview('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null)
   where trainer_name = 'Sabine Muster'),
  'coordination:new:142.80, courses:changed:252.88',
  'Eigene Gutschrift „Kurskoordination“ (ohne Abzug), Kurs-Gutschrift ohne Koordinationszeile'
);

select is(
  (select string_agg(purpose || ':' || change || ':' || gross, ', ' order by purpose)
   from get_billing_preview('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null)
   where trainer_name = 'Lena Probe'),
  'coordination:new:80.00, courses:unchanged:40.00',
  'Lena bekommt die Pauschale als eigene Gutschrift, die Kurs-Gutschrift bleibt'
);

select is(
  (select (r ->> 'created') || ' / ' || (r ->> 'cancelled')
   from (select issue_billing_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null) as r) x),
  '3 / 1',
  'Drei neue Gutschriften, eine Stornogutschrift'
);

-- billing_documents ist nur über RPCs lesbar: Kontrolle als Datenbank-Rolle.
reset role;
select is(
  (select d.net || ' / ' || (d.snapshot -> 'extras' -> 'deduction' ->> 'amount')
   from billing_documents d where d.cancels_id = pg_temp.id('gs_sabine_1')),
  '-332.50 / 2.50',
  'Storno nimmt den Abzug mit'
);
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');

select is(
  (select count(*) from get_billing_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m())
   where purpose = 'coordination' and kind = 'credit_note'),
  2::bigint,
  'Zwei Gutschriften mit Zweck Kurskoordination'
);

-- ── Gutschrift als eine Summenzeile ────────────────────────────
select set_contract_billing_options(pg_temp.id('c_lena'), null, false, 'summary', 'Kurskoordination');

select is(
  (select string_agg(purpose || ':' || change || ':' || net, ', ' order by purpose)
   from get_billing_preview('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null)
   where trainer_name = 'Lena Probe'),
  'coordination:changed:0.00, courses:changed:117.50',
  'Summenzeile: Kurse und Pauschale in einem Betrag (120 €), Abzug 2,50 €, eigene Gutschrift entfällt'
);

select is(
  (select (extras -> 'summary' ->> 'label') || ' / ' || (extras -> 'summary' ->> 'amount')
   from get_billing_preview('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null)
   where trainer_name = 'Lena Probe' and purpose = 'courses'),
  'Kurskoordination / 120.00',
  'Summenzeile mit freier Bezeichnung'
);

-- ── Überweisung: bezahlt markieren ─────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');
insert into tmp_bb (k, id)
select 'gs_sabine_2', id from get_my_billing_documents()
where kind = 'credit_note' and status = 'open' and purpose = 'courses';
select approve_billing_document(pg_temp.id('gs_sabine_2'));

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a2');
select throws_ok(
  $$ select get_payment_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m()) $$,
  'not_authorized',
  'Studio-Admin sieht die Überweisung nicht'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');

select is(
  (select string_agg(kind || ':' || status || ':' || cancels_paid::text, ', ' order by kind, status)
   from get_payment_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m())
   where trainer_name = 'Sabine Muster'),
  'cancellation:issued:false, credit_note:approved:false, credit_note:cancelled:false, credit_note:open:false',
  'Überweisung kennt Gutschriften, Stornos und ob das Original bezahlt war'
);

select is(
  mark_billing_documents_paid('00000000-0000-0000-0000-00000000c090',
    array[pg_temp.id('gs_sabine_2'),
          (select id from get_payment_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m())
           where trainer_name = 'Sabine Muster' and purpose = 'coordination')]),
  1,
  'Nur freigegebene Gutschriften (oder nach Prüffrist) lassen sich als bezahlt markieren'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b1');
select ok(
  (select paid_at is not null from get_my_billing_documents() where id = pg_temp.id('gs_sabine_2')),
  'Trainerin sieht den Status bezahlt'
);

select ok(
  (select (extras ? 'provision') and (extras ? 'deduction') from get_my_billing_documents() where id = pg_temp.id('gs_sabine_2')),
  'Trainerin sieht Provision und Abzug an der Gutschrift'
);

-- Korrektur einer bezahlten Gutschrift: Storno wird mit der neuen Gutschrift verrechnet.
reset role;
update company_billing_rules set deduction_enabled = false
where company_id = '00000000-0000-0000-0000-00000000c090';
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
select issue_billing_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m(), null);
select ok(
  (select cancels_paid from get_payment_documents('00000000-0000-0000-0000-00000000c090', pg_temp.m())
   where cancels_id = pg_temp.id('gs_sabine_2')),
  'Storno einer bezahlten Gutschrift ist als zu verrechnen erkennbar'
);

-- ── Lohnliste ──────────────────────────────────────────────────
select is(
  (select supplier_number || ' / ' || studio_name || ' / ' || course_count || ' / ' || minutes || ' / ' || hours || ' / ' || rate || ' / ' || amount
   from get_payroll('00000000-0000-0000-0000-00000000c090', pg_temp.m())
   where trainer_name = 'Marco Beispiel' and row_type = 'courses'),
  'P-7 / Studio Nord / 1 / 50 / 1.00 / 15.00 / 15.00',
  'Lohnliste: 50 Min. mit Rundung = 1 Std. à 15 €'
);

select is(
  (select studio_name || ' / ' || amount from get_payroll('00000000-0000-0000-0000-00000000c090', pg_temp.m())
   where trainer_name = 'Marco Beispiel' and row_type = 'coordination'),
  'Studio Süd / 60.00',
  'Lohnliste: Kurskoordination als eigene Zeile'
);

select is(
  (select count(*) from get_payroll('00000000-0000-0000-0000-00000000c090', pg_temp.m())
   where employment_type = 'freelancer'),
  0::bigint,
  'Lohnliste enthält keine Freiberufler:innen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a2');
select throws_ok(
  $$ select get_payroll('00000000-0000-0000-0000-00000000c090', pg_temp.m()) $$,
  'not_authorized',
  'Studio-Admin sieht die Lohnliste nicht'
);

reset role;
select * from finish();
rollback;
