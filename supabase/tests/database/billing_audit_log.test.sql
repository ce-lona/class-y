-- pgTAP-Test für Migration 20261201170000_billing_audit_log: Abrechnungs-Aktionen im Verlauf.
--   Gutschrift erstellt (mit Betrag), Jetzt freigeben, Freigabe durch die Trainer:in, Korrekturwunsch,
--   Korrekturwunsch abgelehnt (mit Kommentar), Als bezahlt markiert, Kurs bearbeitet (Bereich course),
--   SEPA-Datei erstellt.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(13);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000032a1', 'admin@auditbill.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000032b1', 'lena@auditbill.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000032b2', 'anna@auditbill.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000032b3', 'tom@auditbill.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000032c1', 'outsider@auditbill.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Lena H.' where id = '00000000-0000-0000-0000-0000000032b1';
update profiles set full_name = 'Anna K.' where id = '00000000-0000-0000-0000-0000000032b2';
update profiles set full_name = 'Tom B.' where id = '00000000-0000-0000-0000-0000000032b3';

insert into companies (id, name) values ('00000000-0000-0000-0000-0000000032c0', 'Audit Abrechnung GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000032a1', '00000000-0000-0000-0000-0000000032c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-0000000032d1', '00000000-0000-0000-0000-0000000032c0', 'Studio A');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-0000000032e1', '00000000-0000-0000-0000-0000000032c0', 'Pilates', 60);
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status, approval_status)
values
  ('00000000-0000-0000-0000-0000000032c0', '00000000-0000-0000-0000-0000000032b1',
   'freelancer', 'per_course', 40, current_date - 120, 'active', 'approved'),
  ('00000000-0000-0000-0000-0000000032c0', '00000000-0000-0000-0000-0000000032b2',
   'freelancer', 'per_course', 40, current_date - 120, 'active', 'approved');

insert into course_sessions (id, studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-0000000032f1', '00000000-0000-0000-0000-0000000032d1',
        '00000000-0000-0000-0000-0000000032e1',
        date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:00',
        '00000000-0000-0000-0000-0000000032b2', 'completed');

insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, net, gross, snapshot)
values
  ('00000000-0000-0000-0000-0000000032aa', '00000000-0000-0000-0000-0000000032c0',
   '00000000-0000-0000-0000-0000000032b1', date_trunc('month', current_date - interval '1 month')::date,
   'credit_note', 'GS-AUD-1', 'open', 1234.5, 1234.5, '{}'),
  ('00000000-0000-0000-0000-0000000032ab', '00000000-0000-0000-0000-0000000032c0',
   '00000000-0000-0000-0000-0000000032b2', date_trunc('month', current_date - interval '1 month')::date,
   'credit_note', 'GS-AUD-2', 'open', 40, 40, '{}'),
  ('00000000-0000-0000-0000-0000000032ac', '00000000-0000-0000-0000-0000000032c0',
   '00000000-0000-0000-0000-0000000032b3', date_trunc('month', current_date - interval '1 month')::date,
   'credit_note', 'GS-AUD-3', 'open', 80, 80, '{}');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create function pg_temp.logged(p_like text) returns boolean language sql as $$
  select exists (select 1 from audit_log
                 where company_id = '00000000-0000-0000-0000-0000000032c0' and summary like p_like);
$$;

select is(audit_euro(-1234.5), '-1.234,50 €', 'Betrag im deutschen Format');
select ok(pg_temp.logged('Gutschrift GS-AUD-1 für Lena H. erstellt (1.234,50 €)'), 'Gutschrift erstellt mit Betrag');

-- Jetzt freigeben (Admin) und Freigabe durch die Trainer:in
select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select admin_approve_billing_document('00000000-0000-0000-0000-0000000032ab');
reset role;
select ok(pg_temp.logged('Gutschrift GS-AUD-2 von Anna K. vor Ablauf der Prüffrist freigegeben'), 'Jetzt freigeben');
select is((select actor_id from audit_log where action = 'approve' and entity_id = '00000000-0000-0000-0000-0000000032ab'),
  '00000000-0000-0000-0000-0000000032a1'::uuid, 'Akteur ist der Admin');

select pg_temp.login('00000000-0000-0000-0000-0000000032b3');
select approve_billing_document('00000000-0000-0000-0000-0000000032ac');
reset role;
select ok(pg_temp.logged('Gutschrift GS-AUD-3 von Tom B. freigegeben'), 'Freigabe durch die Trainer:in');

-- Korrekturwunsch und Ablehnen mit Kommentar
select pg_temp.login('00000000-0000-0000-0000-0000000032b1');
select comment_billing_document('00000000-0000-0000-0000-0000000032aa', 'Ein Kurs fehlt.');
reset role;
select ok(pg_temp.logged('Korrekturwunsch von Lena H. zu Gutschrift GS-AUD-1'), 'Korrekturwunsch');

select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select reject_billing_correction_request('00000000-0000-0000-0000-0000000032aa', 'Laut Liste nicht.');
reset role;
select ok(pg_temp.logged('Korrekturwunsch von Lena H. zu Gutschrift GS-AUD-1 abgelehnt, freigegeben: „Laut Liste nicht.“'),
  'Ablehnen mit Kommentar');
select is((select count(*)::int from audit_log where entity_id = '00000000-0000-0000-0000-0000000032aa' and action = 'approve'), 0,
  'Ablehnen erscheint nicht zusätzlich als Freigabe');

-- Als bezahlt markieren
select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select mark_billing_documents_paid('00000000-0000-0000-0000-0000000032c0', array['00000000-0000-0000-0000-0000000032ab'::uuid]);
reset role;
select ok(pg_temp.logged('Gutschrift GS-AUD-2 an Anna K. als bezahlt markiert (40,00 €)'), 'Als bezahlt markiert');

-- Kurs bearbeiten
select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select admin_update_course_session('00000000-0000-0000-0000-0000000032f1',
  '00000000-0000-0000-0000-0000000032b1', '00000000-0000-0000-0000-0000000032d1',
  '00000000-0000-0000-0000-0000000032e1',
  date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:00', 12, null);
reset role;
select ok(exists (select 1 from audit_log
                  where area = 'course' and entity_id = '00000000-0000-0000-0000-0000000032f1'
                    and summary like 'Kurs Pilates am % 18:00 (Studio A) bearbeitet: Trainer:in Anna K. → Lena H., Teilnehmende – → 12'),
  'Kurs bearbeitet mit Änderungen');

-- SEPA-Datei erstellt
select pg_temp.login('00000000-0000-0000-0000-0000000032c1');
select throws_ok(
  $$ select log_billing_payment_export('00000000-0000-0000-0000-0000000032c0', '2026-11-01', 'sepa', 1, 40, null) $$,
  'P0001', 'not_authorized', 'Fremde Person schreibt keinen Export in den Verlauf'
);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select lives_ok(
  $$ select log_billing_payment_export('00000000-0000-0000-0000-0000000032c0', '2026-11-01', 'sepa', 2, 1274.5, '2026-12-02') $$,
  'Admin meldet die SEPA-Datei'
);
reset role;
select ok(pg_temp.logged('SEPA-Datei für November 2026 erstellt: 2 Überweisungen, 1.274,50 €, Ausführung am 02.12.2026'),
  'SEPA-Datei im Verlauf');

select * from finish();
rollback;
