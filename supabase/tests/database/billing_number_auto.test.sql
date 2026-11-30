-- pgTAP-Test für Migration 20261201001000_billing_number_auto_provision_company:
-- Abrechnungsnummer wird fortlaufend je Firma vergeben, bleibt bei neuen Vereinbarungen derselben
-- Person gleich, lässt sich nicht leeren; Provision steht immer an (nur Firmenregeln zählen).
begin;
select plan(7);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-000000000ab1', 'eins@nr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ab2', 'zwei@nr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ab3', 'drei@nr.test', 'authenticated', 'authenticated');

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000ab01', 'Nummern GmbH'),
  ('00000000-0000-0000-0000-00000000ab02', 'Andere GmbH');

-- Bestand: eine Nummer von Hand, eine nicht numerische (zählt nicht mit).
insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status, supplier_number)
values
  ('00000000-0000-0000-0000-00000000ab11', '00000000-0000-0000-0000-00000000ab01',
   '00000000-0000-0000-0000-000000000ab1', 'freelancer', 'per_course', 30, current_date - 60, 'active', '70031'),
  ('00000000-0000-0000-0000-00000000ab12', '00000000-0000-0000-0000-00000000ab01',
   '00000000-0000-0000-0000-000000000ab3', 'minijob', 'hourly', 15, current_date - 60, 'active', 'M-9');

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status, provision_enabled)
values
  ('00000000-0000-0000-0000-00000000ab13', '00000000-0000-0000-0000-00000000ab01',
   '00000000-0000-0000-0000-000000000ab2', 'freelancer', 'per_course', 30, current_date, 'pending', false),
  ('00000000-0000-0000-0000-00000000ab14', '00000000-0000-0000-0000-00000000ab01',
   '00000000-0000-0000-0000-000000000ab1', 'freelancer', 'per_course', 35, current_date + 30, 'pending', false),
  ('00000000-0000-0000-0000-00000000ab15', '00000000-0000-0000-0000-00000000ab02',
   '00000000-0000-0000-0000-000000000ab2', 'freelancer', 'per_course', 30, current_date, 'pending', false);

select is((select supplier_number from contracts where id = '00000000-0000-0000-0000-00000000ab13'),
  '70032', 'Neue Person bekommt die nächste Nummer der Firma');
select is((select supplier_number from contracts where id = '00000000-0000-0000-0000-00000000ab14'),
  '70031', 'Neue Vereinbarung derselben Person behält ihre Nummer');
select is((select supplier_number from contracts where id = '00000000-0000-0000-0000-00000000ab15'),
  '1', 'Jede Firma zählt für sich');
select is((select supplier_number from contracts where id = '00000000-0000-0000-0000-00000000ab12'),
  'M-9', 'Vorhandene Nummern bleiben');

update contracts set supplier_number = null where id = '00000000-0000-0000-0000-00000000ab11';
select is((select supplier_number from contracts where id = '00000000-0000-0000-0000-00000000ab11'),
  '70031', 'Nummer lässt sich nicht leeren');

select is((select bool_and(provision_enabled) from contracts where company_id in
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000ab02')),
  true, 'Provision steht immer an');

update contracts set provision_enabled = false where id = '00000000-0000-0000-0000-00000000ab11';
select is((select provision_enabled from contracts where id = '00000000-0000-0000-0000-00000000ab11'),
  true, 'Provision lässt sich je Vereinbarung nicht mehr abschalten');

select * from finish();
rollback;
