-- pgTAP-Test für die Rolle „Buchhaltung“ (Migration 20261129190000_company_bookkeepers):
-- Verwaltung durch Admins, Lesen von Belegen/Export der eigenen Company (nicht fremder),
-- keinerlei Schreibrechte auf Verträge, Einstellungen, Rechte oder Belege.
begin;
select plan(45);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-000000000ba1', 'admin@bk.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ba2', 'buchhaltung@bk.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ba3', 'trainer@bk.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ba4', 'other-admin@bk.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ba5', 'coord@bk.test', 'authenticated', 'authenticated');

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000bc01', 'BK Company'),
  ('00000000-0000-0000-0000-00000000bc02', 'Fremde Company');

insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-000000000ba1', '00000000-0000-0000-0000-00000000bc01'),
  ('00000000-0000-0000-0000-000000000ba4', '00000000-0000-0000-0000-00000000bc02');

insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000bd01', '00000000-0000-0000-0000-00000000bc01', 'BK Studio'),
  ('00000000-0000-0000-0000-00000000bd02', '00000000-0000-0000-0000-00000000bc02', 'Fremdes Studio');

insert into studio_coordinators (user_id, studio_id) values
  ('00000000-0000-0000-0000-000000000ba5', '00000000-0000-0000-0000-00000000bd01');

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status)
values (
  '00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-00000000bc01',
  '00000000-0000-0000-0000-000000000ba3', 'freelancer', 'per_course', 40, current_date - 60, 'active'
);

-- Je Company ein Beleg im Vormonat (direkt angelegt, wie nach „Erstellen“).
insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, review_due, net, gross, snapshot)
values
  ('00000000-0000-0000-0000-00000000bf01', '00000000-0000-0000-0000-00000000bc01',
   '00000000-0000-0000-0000-000000000ba3', date_trunc('month', (current_date - interval '1 month')::date)::date,
   'credit_note', 'GS-BK-1', 'open', current_date + 3, 120, 120,
   '{"recipient": {"name": "Trainer BK"}, "lines": [{"studio_id": "00000000-0000-0000-0000-00000000bd01"}]}'),
  ('00000000-0000-0000-0000-00000000bf02', '00000000-0000-0000-0000-00000000bc02',
   '00000000-0000-0000-0000-000000000ba3', date_trunc('month', (current_date - interval '1 month')::date)::date,
   'credit_note', 'GS-FR-1', 'open', current_date + 3, 80, 80,
   '{"recipient": {"name": "Trainer BK"}, "lines": []}');

insert into billing_comments (id, document_id, author_id, kind, body)
values ('00000000-0000-0000-0000-00000000bf11', '00000000-0000-0000-0000-00000000bf01',
        '00000000-0000-0000-0000-000000000ba3', 'correction_request', 'Bitte prüfen');

insert into company_billing_rules (company_id, payer_name, payer_iban)
values ('00000000-0000-0000-0000-00000000bc01', 'BK Company GmbH', 'DE02120300000000202051');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ─── Verwaltung ──────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-000000000ba5');
select throws_ok(
  $$ select add_company_bookkeeper('00000000-0000-0000-0000-00000000bc01', 'buchhaltung@bk.test') $$,
  'P0001', 'not_authorized',
  'Studio-Admin kann keine Buchhaltung anlegen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ba1');
select throws_ok(
  $$ select add_company_bookkeeper('00000000-0000-0000-0000-00000000bc01', 'niemand@bk.test') $$,
  'P0001', 'user_not_found',
  'Unbekannte E-Mail: user_not_found (Edge Function legt dann das Konto an)'
);
select is(
  add_company_bookkeeper('00000000-0000-0000-0000-00000000bc01', 'Buchhaltung@BK.test'),
  '00000000-0000-0000-0000-000000000ba2'::uuid,
  'Company-Admin legt Buchhaltung an (E-Mail ohne Groß-/Kleinschreibung)'
);
select lives_ok(
  $$ select add_company_bookkeeper('00000000-0000-0000-0000-00000000bc01', 'buchhaltung@bk.test') $$,
  'Erneutes Anlegen ist unschädlich'
);
select throws_ok(
  $$ select add_company_bookkeeper('00000000-0000-0000-0000-00000000bc02', 'buchhaltung@bk.test') $$,
  'P0001', 'not_authorized',
  'Admin kann keine Buchhaltung für eine fremde Company anlegen'
);
select is(
  (select row(email, confirmed)::text from get_company_bookkeepers('00000000-0000-0000-0000-00000000bc01')),
  '(buchhaltung@bk.test,f)',
  'Admin sieht die Buchhaltung (Konto noch unbestätigt)'
);
select is(
  (select role from get_company_team('00000000-0000-0000-0000-00000000bc01')
   where user_id = '00000000-0000-0000-0000-000000000ba2'),
  'bookkeeper',
  'Team-Übersicht zeigt die Rolle bookkeeper'
);
select is(
  set_team_member_name('00000000-0000-0000-0000-00000000bc01', 'buchhaltung@bk.test', 'Julia Buch'),
  true,
  'Name der Buchhaltung kann beim Anlegen gesetzt werden'
);
select is(
  (select count(*)::int from audit_log
   where company_id = '00000000-0000-0000-0000-00000000bc01' and summary like '%als Buchhaltung hinzugefügt'),
  1,
  'Anlegen steht einmal im Verlauf'
);

-- ─── Buchhaltung: lesen ──────────────────────────────────────────
reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ba2');

select ok(is_company_bookkeeper('00000000-0000-0000-0000-00000000bc01'), 'is_company_bookkeeper: eigene Company');
select ok(not is_company_bookkeeper('00000000-0000-0000-0000-00000000bc02'), 'is_company_bookkeeper: fremde Company nicht');
select ok(can_read_company_billing('00000000-0000-0000-0000-00000000bc01'), 'can_read_company_billing: eigene Company');
select ok(not can_read_company_billing('00000000-0000-0000-0000-00000000bc02'), 'can_read_company_billing: fremde Company nicht');

select is(
  (select row(id, role, studio_ids)::text from get_my_managed_companies()),
  '(00000000-0000-0000-0000-00000000bc01,bookkeeper,)',
  'get_my_managed_companies: Rolle bookkeeper, ohne Studio-Beschränkung'
);

select is(
  (select count(*)::int from company_bookkeepers),
  1,
  'Buchhaltung sieht nur die eigene Zeile in company_bookkeepers'
);

select is(
  (select row(number, gross, can_view_amounts)::text
   from get_billing_documents('00000000-0000-0000-0000-00000000bc01', (current_date - interval '1 month')::date)),
  '(GS-BK-1,120.00,t)',
  'Buchhaltung sieht die Belege der eigenen Company mit Beträgen'
);
select throws_ok(
  $$ select * from get_billing_documents('00000000-0000-0000-0000-00000000bc02', (current_date - interval '1 month')::date) $$,
  'P0001', 'not_authorized',
  'Buchhaltung sieht keine Belege einer fremden Company'
);
select is(
  (select number from get_billing_document('00000000-0000-0000-0000-00000000bf01')),
  'GS-BK-1',
  'Buchhaltung lädt einen Beleg der eigenen Company (PDF)'
);
select throws_ok(
  $$ select * from get_billing_document('00000000-0000-0000-0000-00000000bf02') $$,
  'P0001', 'not_authorized',
  'Buchhaltung lädt keinen Beleg einer fremden Company'
);
select lives_ok(
  $$ select * from get_billing_export('00000000-0000-0000-0000-00000000bc01', current_date, 'company') $$,
  'Buchhaltung exportiert die ganze Company'
);
select lives_ok(
  $$ select * from get_billing_export('00000000-0000-0000-0000-00000000bc01', current_date, 'company',
       '00000000-0000-0000-0000-00000000bd01') $$,
  'Buchhaltung exportiert jedes Studio der Company'
);
select throws_ok(
  $$ select * from get_billing_export('00000000-0000-0000-0000-00000000bc02', current_date, 'company') $$,
  'P0001', 'not_authorized',
  'Buchhaltung exportiert keine fremde Company'
);

-- ─── Buchhaltung: darf nicht ─────────────────────────────────────
select throws_ok(
  $$ select set_studio_admin_permissions('00000000-0000-0000-0000-00000000bc01', 'allowed', 'allowed', 'allowed') $$,
  'P0001', 'not_authorized',
  'Buchhaltung ändert keine Rechte der Studio-Admins'
);
select throws_ok(
  $$ select offer_contract('00000000-0000-0000-0000-00000000bc01', 'neu@bk.test',
       'freelancer', 'per_course', 40, current_date, null, null) $$,
  'P0001', null,
  'Buchhaltung bietet keine Verträge an'
);
update contracts set rate_amount = 999 where id = '00000000-0000-0000-0000-00000000be01';
select throws_ok(
  $$ insert into company_billing_settings (company_id, mode) values ('00000000-0000-0000-0000-00000000bc01', 'scheduled') $$,
  '42501', null,
  'Buchhaltung legt keine Abrechnungseinstellungen an'
);
select throws_ok(
  $$ select issue_billing_documents('00000000-0000-0000-0000-00000000bc01', (current_date - interval '1 month')::date) $$,
  'P0001', null,
  'Buchhaltung stellt keine Belege aus'
);
select throws_ok(
  $$ select approve_billing_document('00000000-0000-0000-0000-00000000bf01') $$,
  'P0001', 'document_not_found_or_not_open',
  'Buchhaltung gibt keine Gutschrift frei'
);
select throws_ok(
  $$ select comment_billing_document('00000000-0000-0000-0000-00000000bf01', 'Hallo') $$,
  'P0001', 'document_not_found',
  'Buchhaltung kommentiert keine Belege'
);
select throws_ok(
  $$ select resolve_billing_comment('00000000-0000-0000-0000-00000000bf11') $$,
  'P0001', 'not_authorized',
  'Buchhaltung erledigt keine Korrekturwünsche'
);
select throws_ok(
  $$ select add_company_bookkeeper('00000000-0000-0000-0000-00000000bc01', 'trainer@bk.test') $$,
  'P0001', 'not_authorized',
  'Buchhaltung legt keine weitere Buchhaltung an'
);
select throws_ok(
  $$ select * from get_company_team('00000000-0000-0000-0000-00000000bc01') $$,
  'P0001', 'not_authorized',
  'Buchhaltung sieht die Team-Übersicht nicht'
);

-- ─── Überweisung (SEPA) und Lohnliste: lesen ja, schreiben nein ──
select lives_ok(
  $$ select * from get_payment_documents('00000000-0000-0000-0000-00000000bc01', (current_date - interval '1 month')::date) $$,
  'Buchhaltung liest die Überweisungsposten (SEPA-Datei) der eigenen Company'
);
select is(
  (select count(*)::int from get_payment_documents('00000000-0000-0000-0000-00000000bc01', (current_date - interval '1 month')::date)),
  1,
  'Überweisungsposten enthalten die Gutschrift der eigenen Company'
);
select throws_ok(
  $$ select * from get_payment_documents('00000000-0000-0000-0000-00000000bc02', (current_date - interval '1 month')::date) $$,
  'P0001', 'not_authorized',
  'Buchhaltung liest keine Überweisungsposten einer fremden Company'
);
select lives_ok(
  $$ select * from get_payroll('00000000-0000-0000-0000-00000000bc01', (current_date - interval '1 month')::date) $$,
  'Buchhaltung liest die Lohnliste der eigenen Company'
);
select throws_ok(
  $$ select * from get_payroll('00000000-0000-0000-0000-00000000bc02', (current_date - interval '1 month')::date) $$,
  'P0001', 'not_authorized',
  'Buchhaltung liest keine Lohnliste einer fremden Company'
);
select is(
  (select payer_name from get_billing_payment_settings('00000000-0000-0000-0000-00000000bc01')),
  'BK Company GmbH',
  'Buchhaltung liest das Auftraggeberkonto für die SEPA-Datei'
);
select throws_ok(
  $$ select * from get_billing_payment_settings('00000000-0000-0000-0000-00000000bc02') $$,
  'P0001', 'not_authorized',
  'Buchhaltung liest kein Auftraggeberkonto einer fremden Company'
);
select is(
  (select count(*)::int from company_billing_rules),
  0,
  'Buchhaltung liest die Abrechnungsregeln (Provision, Abzug) nicht direkt'
);
select throws_ok(
  $$ select mark_billing_documents_paid('00000000-0000-0000-0000-00000000bc01',
       array['00000000-0000-0000-0000-00000000bf01'::uuid]) $$,
  'P0001', 'not_authorized',
  'Buchhaltung markiert nichts als bezahlt'
);
update company_billing_rules set payer_name = 'Gehackt' where company_id = '00000000-0000-0000-0000-00000000bc01';
select throws_ok(
  $$ select set_contract_billing_options('00000000-0000-0000-0000-00000000be01', 'P-1', true, null, null) $$,
  'P0001', null,
  'Buchhaltung ändert keine Vertrags-Abrechnungsoptionen'
);

reset role;
select is(
  (select rate_amount from contracts where id = '00000000-0000-0000-0000-00000000be01'),
  40.00::numeric,
  'Vergütung im Vertrag bleibt unverändert (RLS blockiert das Update der Buchhaltung)'
);
select is(
  (select payer_name from company_billing_rules where company_id = '00000000-0000-0000-0000-00000000bc01'),
  'BK Company GmbH',
  'Auftraggeberkonto bleibt unverändert (RLS blockiert das Update der Buchhaltung)'
);

-- ─── Entfernen ───────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-000000000ba1');
select lives_ok(
  $$ select remove_company_bookkeeper('00000000-0000-0000-0000-00000000bc01', '00000000-0000-0000-0000-000000000ba2') $$,
  'Company-Admin entfernt die Buchhaltung'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ba2');
select throws_ok(
  $$ select * from get_billing_documents('00000000-0000-0000-0000-00000000bc01', (current_date - interval '1 month')::date) $$,
  'P0001', 'not_authorized',
  'Nach dem Entfernen keine Belege mehr'
);

select * from finish();
rollback;
