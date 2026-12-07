-- pgTAP-Test für abgerechnete Monate: keine Sperre mehr, Nachberechnung auf der nächsten Rechnung
-- (Migration 20261207210000, vorher Sperre aus 20261130160000), Nachreichung und Neuausstellung.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(33);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000008a1', 'plattform@lock.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008a2', 'admin@lock.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b1', 'frei1@lock.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b2', 'frei2@lock.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b3', 'mini@lock.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b4', 'neu@lock.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008c1', 'buchhaltung@lock.test', 'authenticated', 'authenticated');

insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000008a1');
insert into companies (id, name, studio_code, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000e090', 'Sperre GmbH', 'LOCK', 'Hauptstr.', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000008a2', '00000000-0000-0000-0000-00000000e090');
insert into company_bookkeepers (user_id, company_id)
values ('00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-00000000e090');

create temp table tmp_lock (k text primary key, id uuid, d date);
grant all on tmp_lock to authenticated;
insert into tmp_lock (k, d) values ('m', date_trunc('month', current_date - interval '2 months')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_lock where k = 'm' $$;
create function pg_temp.id(p text) returns uuid language sql stable as $$ select id from tmp_lock where k = p $$;

insert into studios (id, company_id, name, created_at)
values ('00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e090', 'Nord', pg_temp.m() - 60);
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000e390', '00000000-0000-0000-0000-00000000e090', 'Yoga', 60);
insert into contracts (id, trainer_id, company_id, employment_type, rate_model, rate_amount, valid_from, status) values
  ('00000000-0000-0000-0000-00000000e4b1', '00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000e090', 'freelancer', 'per_course', 50, pg_temp.m() - 30, 'active'),
  ('00000000-0000-0000-0000-00000000e4b2', '00000000-0000-0000-0000-0000000008b2', '00000000-0000-0000-0000-00000000e090', 'freelancer', 'per_course', 50, pg_temp.m() - 30, 'active'),
  ('00000000-0000-0000-0000-00000000e4b3', '00000000-0000-0000-0000-0000000008b3', '00000000-0000-0000-0000-00000000e090', 'minijob', 'hourly', 15, pg_temp.m() - 30, 'active'),
  ('00000000-0000-0000-0000-00000000e4b4', '00000000-0000-0000-0000-0000000008b4', '00000000-0000-0000-0000-00000000e090', 'freelancer', 'per_course', 50, pg_temp.m() - 30, 'active');

insert into course_sessions (id, studio_id, course_type_id, date, start_time, end_time, trainer_id, status) values
  ('00000000-0000-0000-0000-00000000e5b1', '00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e390', pg_temp.m() + 1, '10:00', '11:00', '00000000-0000-0000-0000-0000000008b1', 'completed'),
  ('00000000-0000-0000-0000-00000000e5b2', '00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e390', pg_temp.m() + 2, '10:00', '11:00', '00000000-0000-0000-0000-0000000008b2', 'completed'),
  ('00000000-0000-0000-0000-00000000e5b3', '00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e390', pg_temp.m() + 3, '10:00', '11:00', '00000000-0000-0000-0000-0000000008b3', 'completed');

insert into platform_invoice_issuer (name, street, house_number, postal_code, city, tax_number)
values ('Jana Test', 'Weg', '2', '48149', 'Münster', '337/5000/1234')
on conflict (id) do nothing;
insert into company_platform_pricing (company_id, billing_start)
-- billing_start muss ein Monatserster sein (m − 31 Tage ist es nicht, wenn der Vormonat 30 Tage hat).
values ('00000000-0000-0000-0000-00000000e090', (pg_temp.m() - interval '1 month')::date);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ── Vorschau und Ausstellen ──
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select ok((get_platform_invoice_preview('00000000-0000-0000-0000-00000000e090', date_trunc('month', current_date)::date)
           ->'problems') ? 'month_not_finished', 'Laufender Monat kann noch nicht abgerechnet werden');
select is(get_platform_invoice_preview('00000000-0000-0000-0000-00000000e090', pg_temp.m())->'existing_invoice',
  'null'::jsonb, 'Vor dem Ausstellen gibt es keine bestehende Rechnung');
insert into tmp_lock (k, id) select 'inv', issue_platform_invoice('00000000-0000-0000-0000-00000000e090', pg_temp.m());
select is(get_platform_invoice_preview('00000000-0000-0000-0000-00000000e090', pg_temp.m())->'existing_invoice'->>'number',
  (select number from platform_invoices where id = pg_temp.id('inv')),
  'Nach dem Ausstellen liefert die Vorschau die bestehende Rechnung');
reset role;

set constraints all immediate;

-- ── Was die Rechnung nicht ändert, bleibt möglich ──
select lives_ok($$ update course_sessions set end_time = '11:30' where id = '00000000-0000-0000-0000-00000000e5b1' $$,
  'Kurszeit korrigieren bleibt möglich');
select lives_ok($$ insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
  values ('00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e390', pg_temp.m() + 8, '10:00', '11:00',
          '00000000-0000-0000-0000-0000000008b1', 'completed') $$,
  'Weiterer Kurs einer schon aktiven Person bleibt möglich');
select lives_ok($$ insert into billing_documents (company_id, trainer_id, month, kind, number, status, net, gross, snapshot)
  values ('00000000-0000-0000-0000-00000000e090', '00000000-0000-0000-0000-0000000008b1', pg_temp.m(), 'credit_note',
          'GS-LOCK-1', 'issued', 50, 50, '{}') $$,
  'Gutschrift für eine schon aktive Person bleibt möglich');
select lives_ok($$ insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
  values ('00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e390',
          (pg_temp.m() - interval '1 month')::date + 3, '10:00', '11:00', '00000000-0000-0000-0000-0000000008b4', 'completed') $$,
  'Nicht abgerechneter Monat ist frei');

-- ── Auch was die Zahl aktiver Personen ändert, bleibt möglich (keine Sperre mehr) ──
select lives_ok($$ insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
  values ('00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e390', pg_temp.m() + 9, '10:00', '11:00',
          '00000000-0000-0000-0000-0000000008b4', 'completed') $$,
  'Neue aktive Person im abgerechneten Monat ist möglich');
select lives_ok($$ update course_sessions set status = 'cancelled' where id = '00000000-0000-0000-0000-00000000e5b2' $$,
  'Einzigen Kurs einer Person absagen ist möglich');
select lives_ok($$ delete from course_sessions where id = '00000000-0000-0000-0000-00000000e5b3' $$,
  'Einzigen Kurs einer Person löschen ist möglich');
select lives_ok($$ update contracts set employment_type = 'freelancer' where id = '00000000-0000-0000-0000-00000000e4b3' $$,
  'Beschäftigungsart im abgerechneten Monat ändern ist möglich');
select lives_ok($$ insert into billing_documents (company_id, trainer_id, month, kind, status, net, gross, snapshot)
  values ('00000000-0000-0000-0000-00000000e090', '00000000-0000-0000-0000-0000000008b4', pg_temp.m(), 'statement',
          'issued', 0, 0, '{}') $$,
  'Nachweis für eine neue Person ist möglich');
select lives_ok($$ update contracts set rate_amount = 35 where id = '00000000-0000-0000-0000-00000000e4b3' $$,
  'Vergütung ändern betrifft die class-y-Rechnung nicht');

-- Ersatztermin für die abgesagte Person (Endstand: b1, b2, b4 freiberuflich aktiv).
set constraints all deferred;
update course_sessions set status = 'cancelled' where id = '00000000-0000-0000-0000-00000000e5b2';
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e390', pg_temp.m() + 12, '10:00', '11:00',
        '00000000-0000-0000-0000-0000000008b2', 'completed');
select lives_ok($$ set constraints all immediate $$, 'Absage plus Ersatztermin derselben Person');

-- ── Nachberechnung auf der nächsten Rechnung ──
-- Rechnung für m: 2 freiberuflich (b1, b2), 1 angestellt (b3). Jetzt: 3 freiberuflich, 0 angestellt.
-- Nachberechnet wird nur +1 freiberuflich, weniger Angestellte werden nicht gutgeschrieben.
select is((select count(*)::int from jsonb_array_elements(
             platform_invoice_compute('00000000-0000-0000-0000-00000000e090', (pg_temp.m() + interval '1 month')::date)->'lines') l
           where l->>'key' = 'adjustment'), 1,
  'Folgemonat: genau eine Nachberechnungs-Position');
select is((select (l->>'amount')::numeric from jsonb_array_elements(
             platform_invoice_compute('00000000-0000-0000-0000-00000000e090', (pg_temp.m() + interval '1 month')::date)->'lines') l
           where l->>'key' = 'adjustment' and l->>'person_kind' = 'freelancers'),
  (select (l->>'unit_price')::numeric from platform_invoices i, jsonb_array_elements(i.snapshot->'lines') l
   where i.id = pg_temp.id('inv') and l->>'key' = 'freelancers'),
  'Nachberechnung: 1 freiberufliche Person zum Preis der Ursprungsrechnung');

select pg_temp.login('00000000-0000-0000-0000-0000000008a2');
select is(jsonb_array_length(get_company_platform_invoice_adjustments('00000000-0000-0000-0000-00000000e090')), 1,
  'Company-Admin sieht die offene Nachberechnung');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
insert into tmp_lock (k, id)
select 'next', issue_platform_invoice('00000000-0000-0000-0000-00000000e090', (pg_temp.m() + interval '1 month')::date);
select is((select count(*)::int from platform_invoices i, jsonb_array_elements(i.snapshot->'lines') l
           where i.id = pg_temp.id('next') and l->>'key' = 'adjustment'), 1,
  'Rechnung des Folgemonats enthält die Nachberechnung');
select is(jsonb_array_length(get_company_platform_invoice_adjustments('00000000-0000-0000-0000-00000000e090')), 0,
  'Nach dem Ausstellen ist nichts mehr offen');
reset role;

-- ── Nachreichung anfragen ──
select pg_temp.login('00000000-0000-0000-0000-0000000008c1');
select throws_ok($$ select request_platform_invoice_correction(pg_temp.id('inv'), 'Bitte Kurs nachtragen') $$,
  'not_authorized', 'Buchhaltung kann keine Nachreichung anfragen');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000008a2');
select throws_ok($$ select request_platform_invoice_correction(pg_temp.id('inv'), '   ') $$,
  'message_required', 'Anfrage braucht einen Text');
insert into tmp_lock (k, id)
select 'req', request_platform_invoice_correction(pg_temp.id('inv'), 'Kurs von neu@ fehlt noch');
select throws_ok($$ select request_platform_invoice_correction(pg_temp.id('inv'), 'Noch was') $$,
  'request_already_open', 'Je Rechnung nur eine offene Anfrage');
select is((select count(*)::int from platform_invoice_correction_requests), 1, 'Company-Admin sieht die eigene Anfrage');
select throws_ok($$ select reissue_platform_invoice(pg_temp.id('inv')) $$,
  'not_authorized', 'Company-Admin kann nicht neu ausstellen');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000008b4');
select is((select count(*)::int from platform_invoice_correction_requests), 0, 'Trainer:innen sehen keine Anfragen');
reset role;

-- ── Plattform-Admin: Übersicht, Storno, Neuausstellung ──
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select is((select open_requests from get_platform_invoice_overview(pg_temp.m())
           where company_id = '00000000-0000-0000-0000-00000000e090'), 1, 'Übersicht zeigt die offene Anfrage');
insert into tmp_lock (k, id) select 'storno', cancel_platform_invoice(pg_temp.id('inv'));
select is((select status from platform_invoice_correction_requests where id = pg_temp.id('req')), 'done',
  'Storno erledigt die offene Anfrage');
reset role;

select lives_ok($$ insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
  values ('00000000-0000-0000-0000-00000000e190', '00000000-0000-0000-0000-00000000e390', pg_temp.m() + 10, '10:00', '11:00',
          '00000000-0000-0000-0000-0000000008b4', 'completed') $$,
  'Nach Storno lässt sich der Monat weiter bearbeiten');

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select is(get_platform_invoice_preview('00000000-0000-0000-0000-00000000e090', pg_temp.m())->'previous_invoice'->>'number',
  (select number from platform_invoices where id = pg_temp.id('inv')),
  'Vorschau nennt die stornierte Rechnung zum Vergleich');
insert into tmp_lock (k, id) select 'inv2', issue_platform_invoice('00000000-0000-0000-0000-00000000e090', pg_temp.m());
select is((select snapshot->'counts'->>'freelancers' from platform_invoices where id = pg_temp.id('inv2')), '3',
  'Neue Rechnung zählt die nachgereichte Person');

update company_platform_pricing set freelancer_fee = freelancer_fee + 1 where company_id = '00000000-0000-0000-0000-00000000e090';
insert into tmp_lock (k, id) select 'inv3', reissue_platform_invoice(pg_temp.id('inv2'));
select is((select status from platform_invoices where id = pg_temp.id('inv2')), 'cancelled',
  'Neu ausstellen storniert die bisherige Rechnung');
select is((select total - (select total from platform_invoices where id = pg_temp.id('inv2'))
           from platform_invoices where id = pg_temp.id('inv3')), 3.00::numeric,
  'Neue Rechnung mit geänderten Preisen (3 × 1 € mehr)');
select is((select count(*)::int from platform_invoices
           where company_id = '00000000-0000-0000-0000-00000000e090' and kind = 'cancellation'), 2,
  'Jeder Storno hat eine eigene Stornorechnung');
reset role;

select * from finish();
rollback;
