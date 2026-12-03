-- pgTAP-Test für Firmenstammdaten (Migration 20261129210000) und class-y-Rechnungen
-- (Migration 20261129211000). Läuft in einer Transaktion und wird zurückgerollt.
-- Abrechnungsmonat ist der vorletzte Monat, damit der Test vom aktuellen Tag unabhängig ist.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(50);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000009a1', 'plattform@invoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009a2', 'admin@invoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009a3', 'fremd@invoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'frei1@invoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b2', 'frei2@invoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b3', 'mini@invoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b4', 'inaktiv@invoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b5', 'klein@invoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009c1', 'buchhaltung@invoice.test', 'authenticated', 'authenticated');

insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000009a1');
insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000f090', 'Rechnung GmbH', 'Hauptstr.', '1', '48143', 'Münster'),
       ('00000000-0000-0000-0000-00000000f091', 'Andere GmbH', null, null, null, null);
insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-0000000009a2', '00000000-0000-0000-0000-00000000f090'),
  ('00000000-0000-0000-0000-0000000009a3', '00000000-0000-0000-0000-00000000f091');
insert into company_bookkeepers (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009c1', '00000000-0000-0000-0000-00000000f090');

create temp table tmp_inv (k text primary key, id uuid, d date);
grant all on tmp_inv to authenticated;
insert into tmp_inv (k, d) values ('m', date_trunc('month', current_date - interval '2 months')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_inv where k = 'm' $$;

insert into studios (id, company_id, name, created_at) values
  ('00000000-0000-0000-0000-00000000f190', '00000000-0000-0000-0000-00000000f090', 'Nord', pg_temp.m() - 60),
  ('00000000-0000-0000-0000-00000000f191', '00000000-0000-0000-0000-00000000f090', 'Süd', pg_temp.m() - 60);
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000f390', '00000000-0000-0000-0000-00000000f090', 'Yoga', 60);
insert into contracts (trainer_id, company_id, employment_type, rate_model, rate_amount, valid_from, status) values
  ('00000000-0000-0000-0000-0000000009b1', '00000000-0000-0000-0000-00000000f090', 'freelancer', 'per_course', 30, pg_temp.m() - 30, 'active'),
  ('00000000-0000-0000-0000-0000000009b2', '00000000-0000-0000-0000-00000000f090', 'freelancer', 'per_course', 50, pg_temp.m() - 30, 'active'),
  ('00000000-0000-0000-0000-0000000009b3', '00000000-0000-0000-0000-00000000f090', 'minijob', 'hourly', 15, pg_temp.m() - 30, 'active'),
  ('00000000-0000-0000-0000-0000000009b4', '00000000-0000-0000-0000-00000000f090', 'freelancer', 'per_course', 50, pg_temp.m() - 30, 'active'),
  ('00000000-0000-0000-0000-0000000009b5', '00000000-0000-0000-0000-00000000f090', 'freelancer', 'per_course', 40, pg_temp.m() - 30, 'active');

-- Gegebene Kurse im Monat: frei1 zweimal (60 €), frei2 einmal (50 €), klein einmal (40 € < 50 €, zählt nicht),
-- mini einmal (zählt ohne Freigrenze); inaktiv sagt ab (zählt nicht).
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status) values
  ('00000000-0000-0000-0000-00000000f190', '00000000-0000-0000-0000-00000000f390', pg_temp.m() + 1, '10:00', '11:00', '00000000-0000-0000-0000-0000000009b1', 'completed'),
  ('00000000-0000-0000-0000-00000000f191', '00000000-0000-0000-0000-00000000f390', pg_temp.m() + 3, '10:00', '11:00', '00000000-0000-0000-0000-0000000009b1', 'completed'),
  ('00000000-0000-0000-0000-00000000f190', '00000000-0000-0000-0000-00000000f390', pg_temp.m() + 4, '12:00', '13:00', '00000000-0000-0000-0000-0000000009b2', 'completed'),
  ('00000000-0000-0000-0000-00000000f190', '00000000-0000-0000-0000-00000000f390', pg_temp.m() + 5, '12:00', '13:00', '00000000-0000-0000-0000-0000000009b3', 'completed'),
  ('00000000-0000-0000-0000-00000000f190', '00000000-0000-0000-0000-00000000f390', pg_temp.m() + 6, '12:00', '13:00', '00000000-0000-0000-0000-0000000009b4', 'cancelled'),
  ('00000000-0000-0000-0000-00000000f190', '00000000-0000-0000-0000-00000000f390', pg_temp.m() + 7, '12:00', '13:00', '00000000-0000-0000-0000-0000000009b5', 'completed');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ── Rechte ──
select ok(not has_function_privilege('anon', 'public.issue_platform_invoice(uuid, date, date)', 'execute'),
  'anon darf keine Rechnung ausstellen');
select ok(not has_function_privilege('anon', 'public.get_company_platform_invoices(uuid)', 'execute'),
  'anon darf keine Rechnungen lesen');
select ok(not has_function_privilege('authenticated', 'public.platform_invoice_compute(uuid, date)', 'execute'),
  'Berechnung ist intern');

-- ── Firmenstammdaten ──
select pg_temp.login('00000000-0000-0000-0000-0000000009a2');
update companies set legal_name = ' Rechnung GmbH & Co. KG ', vat_id = 'de 123 456 789', studio_code = 'bfcn',
  iban = 'DE89 3704 0044 0532 0130 00', register_number = 'HRB 4711', invoice_email = 'Buchhaltung@Rechnung.test'
where id = '00000000-0000-0000-0000-00000000f090';
select is((select legal_name || '|' || vat_id || '|' || studio_code || '|' || iban || '|' || invoice_email
           from companies where id = '00000000-0000-0000-0000-00000000f090'),
  'Rechnung GmbH & Co. KG|DE123456789|BFCN|DE89370400440532013000|buchhaltung@rechnung.test',
  'Company-Admin pflegt Stammdaten, Schreibweisen werden vereinheitlicht');
select throws_ok($$ update companies set iban = 'DE00 1234' where id = '00000000-0000-0000-0000-00000000f090' $$,
  '23514', null, 'Ungültige IBAN wird abgelehnt');
update companies set legal_name = 'Fremd' where id = '00000000-0000-0000-0000-00000000f091';
reset role;
select is((select legal_name from companies where id = '00000000-0000-0000-0000-00000000f091'), null,
  'Fremde Company kann nicht geändert werden');
select throws_ok($$ update companies set studio_code = 'bfcn' where id = '00000000-0000-0000-0000-00000000f091' $$,
  '23505', null, 'Doppeltes Firmenkürzel wird abgelehnt');

-- ── Vorschau ──
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->'counts'),
  '{"studios": 2, "employees": 1, "freelancers": 2, "employees_statement": 0}'::jsonb,
  'Zählt Studios und aktive Personen je Art (Absage zählt nicht)');
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->>'total')::numeric,
  37.25::numeric, 'Listenpreis: 22 + 9 + 2 × 2,50 + 1 × 1,25');
select ok((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->'problems')
          ?& array['issuer_incomplete', 'pricing_missing'],
  'Ohne Absenderdaten und Preise kann nicht ausgestellt werden');
select throws_ok($$ select issue_platform_invoice('00000000-0000-0000-0000-00000000f090', pg_temp.m()) $$,
  'issuer_incomplete', 'Ausstellen ohne Absenderdaten scheitert');

insert into platform_invoice_issuer (name, street, house_number, postal_code, city, tax_number, iban)
values ('Jana Test', 'Weg', '2', '48149', 'Münster', '337/5000/1234', 'DE89370400440532013000');
insert into company_platform_pricing (company_id, billing_start, discount_percent, discount_until, followup_discount_percent)
values ('00000000-0000-0000-0000-00000000f090', pg_temp.m(), 37, pg_temp.m(), 20);

select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->>'total')::numeric,
  23.47::numeric, 'Beta-Rabatt 37 %: 37,25 − 13,78 (Spalten-Standard: weiteres Studio 9 €)');
select is((select l->>'amount' from jsonb_array_elements(
             get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->'lines') l
           where l->>'key' = 'discount'), '-13.78', 'Rabatt ist eine eigene Zeile');
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090',
             (pg_temp.m() + interval '1 month')::date)->'lines'->-1->>'percent')::numeric,
  20::numeric, 'Nach Ablauf gilt der Folgerabatt');
-- Rabatt nur auf die Grundgebühr (Bestandskunden: Beta-Rabatt nur auf die Nutzungsgebühr)
update company_platform_pricing set discount_base_only = true
where company_id = '00000000-0000-0000-0000-00000000f090';
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->>'total')::numeric,
  29.11::numeric, 'Rabatt nur auf die Grundgebühr: 37,25 − 37 % von 22 (8,14)');
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->'lines'->-1->>'base_only')::boolean,
  true, 'Rabattzeile weiß, dass sie nur für die Grundgebühr gilt');
select is((select (p->>'discount')::numeric = round((p->>'subtotal')::numeric * 0.20, 2)
           from get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090',
             (pg_temp.m() + interval '1 month')::date) p),
  true, 'Folgerabatt gilt weiter für alle Positionen (20 % der Zwischensumme)');
update company_platform_pricing set base_fee = 20, extra_studio_fee = 0, employee_fee = 0.50, discount_percent = 20
where company_id = '00000000-0000-0000-0000-00000000f090';
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->>'total')::numeric,
  21.50::numeric, 'Altpreise: 20 € pauschal ohne Studio-Aufpreis, 2 × 2,50 + 1 × 0,50, Beta-Rabatt 4 €');
select ok(not (get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->'lines')
          @> '[{"key": "extra_studios"}]', 'Studio-Aufpreis von 0 € erscheint nicht als Position');
-- Deckel: ab Studio Nr. free_studios_from kostenlos (Standard 10, null = kein Deckel)
update company_platform_pricing set extra_studio_fee = 9, free_studios_from = 2
where company_id = '00000000-0000-0000-0000-00000000f090';
select ok(not (get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->'lines')
          @> '[{"key": "extra_studios"}]', 'Deckel ab dem 2. Studio: zweites Studio kostet nichts');
update company_platform_pricing set free_studios_from = null
where company_id = '00000000-0000-0000-0000-00000000f090';
select is((select (l->>'quantity')::int from jsonb_array_elements(
             get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m())->'lines') l
           where l->>'key' = 'extra_studios'), 1, 'Ohne Deckel wird das zweite Studio berechnet');
-- Eigener Preis in der Zeile (z. B. Bestandskunde mit 19 € je weiterem Studio) bleibt, obwohl der
-- Listenpreis seit 03.12.2026 bei 9 € liegt.
update company_platform_pricing
set base_fee = 22, extra_studio_fee = 19, free_studios_from = 10, employee_fee = 1.25, discount_percent = 37, discount_base_only = false
where company_id = '00000000-0000-0000-0000-00000000f090';

select ok((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090',
             (pg_temp.m() - interval '1 month')::date)->'problems') ? 'before_billing_start',
  'Vor Abrechnungsbeginn wird nichts ausgestellt');
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090',
             (pg_temp.m() - interval '1 month')::date)->>'discount')::numeric,
  0::numeric, 'Vor Abrechnungsbeginn greift kein Rabatt');
select is((select count(*)::int from get_platform_invoice_overview((pg_temp.m() - interval '1 month')::date)
           where company_id = '00000000-0000-0000-0000-00000000f090'),
  0, 'Übersicht führt Monate vor Abrechnungsbeginn nicht als ausstehend');
select is((select count(*)::int from get_platform_invoice_overview(pg_temp.m())
           where company_id = '00000000-0000-0000-0000-00000000f090'),
  1, 'Ab Abrechnungsbeginn steht die Company in der Übersicht');
select is((select count(*)::int from get_platform_invoice_overview((pg_temp.m() - interval '1 month')::date)
           where company_id = '00000000-0000-0000-0000-00000000f091'),
  1, 'Company ohne Preise bleibt in der Übersicht (Preise fehlen)');
select ok((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f091', pg_temp.m())->'problems')
          ? 'recipient_address_incomplete', 'Fehlende Rechnungsanschrift wird gemeldet');
select ok((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f091', pg_temp.m())->'problems')
          ? 'recipient_code_missing', 'Fehlendes Firmenkürzel wird gemeldet');

-- ── Ausstellen ──
insert into tmp_inv (k, id) select 'inv', issue_platform_invoice('00000000-0000-0000-0000-00000000f090', pg_temp.m());
select is((select number from platform_invoices where id = (select id from tmp_inv where k = 'inv')),
  'CY-BFCN-' || to_char(pg_temp.m(), 'YYYY-MM'), 'Nummer aus Vorlage CY-{FK}-{YYYY}-{MM}');
select is((select total from platform_invoices where id = (select id from tmp_inv where k = 'inv')),
  29.77::numeric, 'Betrag wird gespeichert (eigener Studiopreis 19 €: 47,25 − 37 %)');
select is((select snapshot->'recipient'->>'name' from platform_invoices where id = (select id from tmp_inv where k = 'inv')),
  'Rechnung GmbH & Co. KG', 'Empfänger ist die vollständige Firmierung');
select throws_ok($$ select issue_platform_invoice('00000000-0000-0000-0000-00000000f090', pg_temp.m()) $$,
  'already_issued', 'Je Monat nur eine Rechnung');
reset role;

-- ── Lesen ──
select pg_temp.login('00000000-0000-0000-0000-0000000009a2');
select is((select count(*)::int from get_company_platform_invoices('00000000-0000-0000-0000-00000000f090')), 1,
  'Company-Admin sieht die Rechnung');
select throws_ok($$ select issue_platform_invoice('00000000-0000-0000-0000-00000000f090', pg_temp.m()) $$,
  'not_authorized', 'Company-Admin kann nicht ausstellen');
select is((select count(*)::int from company_platform_pricing), 0, 'Company-Admin sieht die Preise nicht direkt');
select is((get_company_platform_pricing('00000000-0000-0000-0000-00000000f090') ->> 'freelancer_fee')::numeric, 2.50::numeric,
  'Company-Admin liest die eigenen Preise über die Funktion');
select is((get_company_platform_pricing('00000000-0000-0000-0000-00000000f090') ->> 'freelancer_min_net')::numeric, 50::numeric,
  'Company-Admin sieht auch die Freigrenze für Freiberufliche');
select is((get_company_platform_pricing('00000000-0000-0000-0000-00000000f090') ->> 'free_studios_from')::int, 10,
  'Company-Admin sieht, ab welchem Studio weitere kostenlos sind');
select throws_ok($$ select get_company_platform_pricing('00000000-0000-0000-0000-00000000f091') $$,
  'not_authorized', 'Fremde Preise bleiben verborgen');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000009c1');
select is((select count(*)::int from get_company_platform_invoices('00000000-0000-0000-0000-00000000f090')), 1,
  'Buchhaltung sieht die Rechnung');
select throws_ok($$ select issue_platform_invoice('00000000-0000-0000-0000-00000000f090', pg_temp.m()) $$,
  'not_authorized', 'Buchhaltung kann nicht ausstellen');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000009a3');
select throws_ok($$ select * from get_company_platform_invoices('00000000-0000-0000-0000-00000000f090') $$,
  'not_authorized', 'Admin einer anderen Company sieht nichts');
select is((select count(*)::int from platform_invoices), 0, 'auch nicht direkt per Tabelle');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
select is((select count(*)::int from platform_invoices), 0, 'Trainer:innen sehen keine Rechnungen');
reset role;

-- ── Storno und Neuausstellung ──
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
insert into tmp_inv (k, id) select 'storno', cancel_platform_invoice((select id from tmp_inv where k = 'inv'));
select is((select status from platform_invoices where id = (select id from tmp_inv where k = 'inv')), 'cancelled',
  'Original ist storniert');
select is((select number from platform_invoices where id = (select id from tmp_inv where k = 'storno')),
  'CY-BFCN-' || to_char(pg_temp.m(), 'YYYY-MM') || '-S1', 'Stornorechnung erhält -S1');
select is((select total from platform_invoices where id = (select id from tmp_inv where k = 'storno')), -29.77::numeric,
  'Stornorechnung mit negativem Betrag');
insert into tmp_inv (k, id) select 'inv2', issue_platform_invoice('00000000-0000-0000-0000-00000000f090', pg_temp.m());
select is((select number from platform_invoices where id = (select id from tmp_inv where k = 'inv2')),
  'CY-BFCN-' || to_char(pg_temp.m(), 'YYYY-MM') || '-01', 'Neuausstellung nach Storno erhält -01');
reset role;

-- ── Gutschriften-Zählung (mehrfache Kurs-Gutschriften, KK-Fallback, Freigrenze vor Abzug) ──
-- Folgemonat m+1: frei1 hat 2 Kurs-Gutschriften >= 50 € (2×), frei2 hat Kurs-Gutschrift 47,50 + 2,50 Abzug = 50 €
-- plus KK-Gutschrift 350 € (1×, KK zählt nicht doppelt), klein hat 40 € (0×), inaktiv hat nur KK-Gutschrift 200 € (1×).
insert into billing_documents (company_id, trainer_id, month, kind, purpose, number, status, net, gross, snapshot) values
  ('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-0000000009b1', (pg_temp.m() + interval '1 month')::date, 'credit_note', 'courses', 'G-TEST-1A', 'open', 60, 60, '{}'),
  ('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-0000000009b1', (pg_temp.m() + interval '1 month')::date, 'credit_note', 'courses', 'G-TEST-1B', 'open', 70, 70, '{}'),
  ('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-0000000009b2', (pg_temp.m() + interval '1 month')::date, 'credit_note', 'courses', 'G-TEST-2', 'open', 47.50, 47.50, '{"extras":{"deduction":{"amount":2.5,"label":"Bearbeitungsgebühr"}}}'::jsonb),
  ('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-0000000009b2', (pg_temp.m() + interval '1 month')::date, 'credit_note', 'coordination', 'G-TEST-2-K', 'open', 350, 350, '{}'),
  ('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-0000000009b5', (pg_temp.m() + interval '1 month')::date, 'credit_note', 'courses', 'G-TEST-5', 'open', 40, 40, '{}'),
  ('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-0000000009b4', (pg_temp.m() + interval '1 month')::date, 'credit_note', 'coordination', 'G-TEST-4-K', 'open', 200, 200, '{}');

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090',
             (pg_temp.m() + interval '1 month')::date)->'counts'->>'freelancers')::integer,
  4, 'Zählt mehrfache Kurs-Gutschriften (2×), Abzug-Schwelle vor Abzug (1×), KK nicht doppelt, KK-only (1×), < 50 € raus');
reset role;

update company_platform_pricing set freelancer_min_net = 0
where company_id = '00000000-0000-0000-0000-00000000f090';
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select is((get_platform_invoice_preview('00000000-0000-0000-0000-00000000f090',
             (pg_temp.m() + interval '1 month')::date)->'counts'->>'freelancers')::integer,
  5, 'Bei Freigrenze 0 € zählt auch die 40-€-Gutschrift mit');
reset role;

select * from finish();
rollback;
