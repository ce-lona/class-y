-- pgTAP-Test: Provision nach Teilnehmerzahl auch für Minijob und Festanstellung
-- (Migration 20261129212000_provision_employees). Wird zurückgerollt.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(6);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000009a1', 'admin@prov.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'mini@prov.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b2', 'fest@prov.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000e090', 'Provision GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000e090');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000e191', '00000000-0000-0000-0000-00000000e090', 'Studio Hafen');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000e393', '00000000-0000-0000-0000-00000000e090', 'Spinning', 60);

create temp table tmp_pe (k text primary key, d date);
grant all on tmp_pe to authenticated;
insert into tmp_pe values ('m', date_trunc('month', current_date - interval '2 months')::date);

create function pg_temp.m() returns date language sql stable as $$ select d from tmp_pe where k = 'm' $$;
-- erster Montag im Abrechnungsmonat
create function pg_temp.mon() returns date language sql stable as $$
  select pg_temp.m() + ((8 - extract(isodow from pg_temp.m())::integer) % 7)
$$;

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Angestellte wie nach dem Import: aktiv, bestätigt, Provision im Vertrag.
insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at, provision_enabled, supplier_number)
values
  ('00000000-0000-0000-0000-00000000e4c1', '00000000-0000-0000-0000-00000000e090',
   '00000000-0000-0000-0000-0000000009b1', 'minijob', 'hourly', 15, pg_temp.m() - 30,
   'active', now(), now(), true, 'M-1'),
  ('00000000-0000-0000-0000-00000000e4c2', '00000000-0000-0000-0000-00000000e090',
   '00000000-0000-0000-0000-0000000009b2', 'festangestellt', 'fixed', 2400, pg_temp.m() - 30,
   'active', now(), now(), true, 'F-1');
update profiles set full_name = 'Mia Mini' where id = '00000000-0000-0000-0000-0000000009b1';
update profiles set full_name = 'Fred Fest' where id = '00000000-0000-0000-0000-0000000009b2';

insert into company_billing_settings (company_id, employee_statements) values ('00000000-0000-0000-0000-00000000e090', true);
insert into company_billing_rules (company_id, provision_enabled) values ('00000000-0000-0000-0000-00000000e090', true);

-- Mo 09:30 (Schwelle 25): Mia 30 TN → 5 €, Fred 75 Min. mit 26 TN → 2 angef. Std. → 10 €
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status, participant_count)
values
  ('00000000-0000-0000-0000-00000000e191', '00000000-0000-0000-0000-00000000e393', pg_temp.mon(), '09:30', '10:30',
   '00000000-0000-0000-0000-0000000009b1', 'completed', 30),
  ('00000000-0000-0000-0000-00000000e191', '00000000-0000-0000-0000-00000000e393', pg_temp.mon() + 7, '09:30', '10:45',
   '00000000-0000-0000-0000-0000000009b2', 'completed', 26);

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');

select is(
  (select net || ' / ' || (extras -> 'provision' ->> 'amount') from get_billing_preview(
     '00000000-0000-0000-0000-00000000e090', pg_temp.m(), null) where trainer_name = 'Mia Mini'),
  '20.00 / 5.00',
  'Minijob: Tätigkeitsnachweis enthält 15 € Stundenlohn + 5 € Provision'
);

select is(
  (select net || ' / ' || (extras -> 'provision' ->> 'amount') from get_billing_preview(
     '00000000-0000-0000-0000-00000000e090', pg_temp.m(), null) where trainer_name = 'Fred Fest'),
  '2410.00 / 10.00',
  'Festanstellung: Festgehalt plus Provision als eigene Position'
);

select is(
  (select issue_billing_documents('00000000-0000-0000-0000-00000000e090', pg_temp.m(), null) ->> 'statements'),
  '2',
  'Zwei Tätigkeitsnachweise ausgestellt'
);

select is(
  (select amount from get_payroll('00000000-0000-0000-0000-00000000e090', pg_temp.m())
   where trainer_name = 'Fred Fest' and row_type = 'provision'),
  10.00::numeric,
  'Lohnliste: Provision bei Festgehalt als eigener Betrag'
);

select is(
  (select string_agg(trainer_name || ':' || participant_count || ':' || provision, ', ' order by trainer_name)
   from get_billing_export('00000000-0000-0000-0000-00000000e090', pg_temp.m(), 'company', null, null)),
  'Fred Fest:26:10.00, Mia Mini:30:5.00',
  'Monats-Export: Teilnehmerzahl und Provision je Kurs'
);

reset role;
-- Provision gilt nur nach Firmenregeln (20261201001000): ausschalten nur über die Regel.
update company_billing_rules set provision_enabled = false where company_id = '00000000-0000-0000-0000-00000000e090';
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select is(
  (select change || ' / ' || net from get_billing_preview(
     '00000000-0000-0000-0000-00000000e090', pg_temp.m(), null) where trainer_name = 'Mia Mini'),
  'changed / 15.00',
  'Ohne Provision in den Firmenregeln nur der Stundenlohn'
);

reset role;
select * from finish();
rollback;
