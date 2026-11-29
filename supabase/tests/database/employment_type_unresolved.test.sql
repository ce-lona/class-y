-- pgTAP-Test für die ungeklärte Beschäftigungsart und Änderungsanfragen
-- (Migration 20261130140000_employment_type_unresolved). Wird zurückgerollt.
begin;
-- Testdaten: Kurs liegt in der Vergangenheit; zur Sicherheit wie die anderen Abrechnungstests.
set local class_y.allow_future_completed = 'on';
select plan(14);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000009a1', 'admin@unresolved.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'sabine@unresolved.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b2', 'paula@unresolved.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009c1', 'koord@unresolved.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000e090', 'Ungeklärt GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000e090');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000e191', '00000000-0000-0000-0000-00000000e090', 'Studio Mitte');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-0000000009c1', '00000000-0000-0000-0000-00000000e191');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000e393', '00000000-0000-0000-0000-00000000e090', 'Yoga', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Sabine: offenes Angebot ohne Beschäftigungsart (wie nach dem Import + Einmal-Skript).
insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status)
values ('00000000-0000-0000-0000-00000000e4c1', '00000000-0000-0000-0000-00000000e090',
        '00000000-0000-0000-0000-0000000009b1', null, 'hourly', 30, current_date - 60, 'pending');

-- Paula: aktiver, bestätigter Vertrag ohne Beschäftigungsart, mit vollständigen Stammdaten und Kurs.
insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at)
values ('00000000-0000-0000-0000-00000000e4c2', '00000000-0000-0000-0000-00000000e090',
        '00000000-0000-0000-0000-0000000009b2', null, 'per_course', 45,
        date_trunc('month', current_date - interval '2 months')::date - 30, 'active', now(), now());
update profiles set full_name = 'Paula Offen', street = 'Ring', house_number = '3', postal_code = '48143', city = 'Münster'
where id = '00000000-0000-0000-0000-0000000009b2';
insert into trainer_billing_details (user_id, tax_number, iban)
values ('00000000-0000-0000-0000-0000000009b2', '33/444/55555', 'DE02120300000000202051');
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000e191', '00000000-0000-0000-0000-00000000e393',
        date_trunc('month', current_date - interval '2 months')::date + 5, '10:00', '11:00',
        '00000000-0000-0000-0000-0000000009b2', 'completed');

-- 1. Abrechnung: ungeklärt blockiert die Gutschrift
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select ok(
  (select 'employment_type_unresolved' = any(skip_reasons)
   from get_billing_preview('00000000-0000-0000-0000-00000000e090',
     date_trunc('month', current_date - interval '2 months')::date, null)
   where trainer_name = 'Paula Offen'),
  'Ungeklärte Beschäftigungsart steht als Grund in der Prüfliste'
);
select is(
  (select count(*)::integer from get_payroll('00000000-0000-0000-0000-00000000e090',
     date_trunc('month', current_date - interval '2 months')::date)
   where trainer_id = '00000000-0000-0000-0000-0000000009b2'),
  0,
  'Ungeklärt erscheint nicht in der Lohnliste (kein angenommener Minijob)'
);

-- 2. Direktes UPDATE ist gesperrt, auch für Firmen-Admins
select throws_ok(
  $$ update contracts set employment_type = 'minijob' where id = '00000000-0000-0000-0000-00000000e4c1' $$,
  'P0001', 'employment_type_change_via_rpc',
  'Beschäftigungsart nur per RPC änderbar'
);
reset role;

-- 3. Trainer:in beantragt eine Änderung
select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
select lives_ok(
  $$ select request_employment_type_change('00000000-0000-0000-0000-00000000e4c1', 'minijob', 'Seit 1.11. Minijob') $$,
  'Trainer:in kann eine Änderung beantragen'
);
select throws_ok(
  $$ select request_employment_type_change('00000000-0000-0000-0000-00000000e4c1', 'festangestellt') $$,
  'P0001', 'employment_type_request_pending',
  'Nur ein offener Antrag je Vertrag'
);
select is(
  (select count(*)::integer from employment_type_change_requests),
  1,
  'Trainer:in sieht den eigenen Antrag'
);
select throws_ok(
  $$ select decide_employment_type_change(
       (select id from employment_type_change_requests limit 1), true) $$,
  'P0001', 'not_authorized',
  'Trainer:in kann den eigenen Antrag nicht bestätigen'
);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000009b2');
select is(
  (select count(*)::integer from employment_type_change_requests),
  0,
  'Andere Trainer:innen sehen fremde Anträge nicht'
);
select throws_ok(
  $$ select request_employment_type_change('00000000-0000-0000-0000-00000000e4c1', 'freelancer') $$,
  'P0001', 'not_authorized',
  'Für fremde Verträge kann niemand einen Antrag stellen'
);
reset role;

-- 4. Kurskoordination mit Standardrecht „Verträge: mit Bestätigung“ entscheidet nicht
select pg_temp.login('00000000-0000-0000-0000-0000000009c1');
select throws_ok(
  $$ select decide_employment_type_change(
       (select id from employment_type_change_requests limit 1), true) $$,
  'P0001', 'not_authorized',
  'Kurskoordination ohne Recht „darf“ kann nicht bestätigen'
);
reset role;

-- 5. Firmen-Admin bestätigt: erst jetzt ändert sich der Vertrag
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select lives_ok(
  $$ select decide_employment_type_change(
       (select id from employment_type_change_requests limit 1), true) $$,
  'Firmen-Admin bestätigt den Antrag'
);
reset role;
select is(
  (select c.employment_type || ' / ' || r.status
   from contracts c join employment_type_change_requests r on r.contract_id = c.id
   where c.id = '00000000-0000-0000-0000-00000000e4c1'),
  'minijob / approved',
  'Vertrag geändert, Antrag bestätigt'
);

-- 6. Firmen-Admin legt Paulas Beschäftigungsart direkt fest (aktiver Vertrag)
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select set_contract_employment_type('00000000-0000-0000-0000-00000000e4c2', 'freelancer');
select ok(
  exists (select 1 from get_audit_log('00000000-0000-0000-0000-00000000e090')
          where area = 'contract' and summary like 'Beschäftigungsart von Paula Offen: ungeklärt → Freiberuflich%'),
  'Änderung steht im Verlauf'
);
reset role;
select is(
  (select employment_type || ' / ' || (confirmed_at is null)::text
   from contracts where id = '00000000-0000-0000-0000-00000000e4c2'),
  'freelancer / true',
  'Aktiver Vertrag geändert, Abrechnung muss neu bestätigt werden'
);

select * from finish();
rollback;
