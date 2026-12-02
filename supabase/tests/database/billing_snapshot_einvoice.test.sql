-- pgTAP-Test für Migration 20261202001000_billing_snapshot_einvoice_fields:
-- Elektronische Adressen (issuer.invoice_email, recipient.email) landen im Snapshot von
-- Gutschrift und Stornogutschrift; alte Belege bleiben bei Firmenänderung unverändert.
begin;
select plan(6);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000035a1', 'admin@einvoice.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000035b1', 'Trainer.Max@EInvoice.Test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city, invoice_email)
values ('00000000-0000-0000-0000-0000000035c0', 'Studio E-Rechnung', 'Hauptstraße', '10', '20095', 'Hamburg',
        '  Rechnung@Studio-E.Test  ');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000035a1', '00000000-0000-0000-0000-0000000035c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-0000000035d1', '00000000-0000-0000-0000-0000000035c0', 'Nord');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-0000000035e1', '00000000-0000-0000-0000-0000000035c0', 'PILATES', 60);

create temp table tmp_einv (k text primary key, d date);
grant all on tmp_einv to authenticated;
insert into tmp_einv values ('m', date_trunc('month', current_date - interval '1 month')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_einv where k = 'm' $$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

update profiles set full_name = 'Max Trainer', street = 'Ring', house_number = '2', postal_code = '20095', city = 'Hamburg'
where id = '00000000-0000-0000-0000-0000000035b1';
insert into trainer_billing_details (user_id, iban, tax_number)
values ('00000000-0000-0000-0000-0000000035b1', 'DE89370400440532013000', '12/345/67890');
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from,
                       status, approval_status, accepted_at, confirmed_at, credit_note_consent_at)
values ('00000000-0000-0000-0000-0000000035c0', '00000000-0000-0000-0000-0000000035b1',
        'freelancer', 'per_course', 50, pg_temp.m() - 60, 'active', 'approved', now(), now(), now());
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-0000000035d1', '00000000-0000-0000-0000-0000000035e1', pg_temp.m() + 2,
        '10:00', '11:00', '00000000-0000-0000-0000-0000000035b1', 'completed');

select pg_temp.login('00000000-0000-0000-0000-0000000035a1');
select is(
  (issue_billing_documents('00000000-0000-0000-0000-0000000035c0', pg_temp.m(), null, 'credit_note') ->> 'created')::integer,
  1, 'Gutschrift erstellt');
reset role;

select is(
  (select snapshot -> 'issuer' ->> 'invoice_email' from billing_documents
   where company_id = '00000000-0000-0000-0000-0000000035c0' and kind = 'credit_note' and status = 'open'),
  'rechnung@studio-e.test',
  'Rechnungs-E-Mail der Firma (BT-49) steht normalisiert im Snapshot');

select is(
  (select snapshot -> 'recipient' ->> 'email' from billing_documents
   where company_id = '00000000-0000-0000-0000-0000000035c0' and kind = 'credit_note' and status = 'open'),
  'trainer.max@einvoice.test',
  'E-Mail der Trainer:in (BT-34) steht normalisiert im Snapshot');

-- Firma ändert Rechnungs-E-Mail → Korrektur erzeugt Storno mit neuer Adresse, alte bleibt eingefroren
update companies set invoice_email = 'buchhaltung@studio-e.test'
where id = '00000000-0000-0000-0000-0000000035c0';
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-0000000035d1', '00000000-0000-0000-0000-0000000035e1', pg_temp.m() + 5,
        '10:00', '11:00', '00000000-0000-0000-0000-0000000035b1', 'completed');

select pg_temp.login('00000000-0000-0000-0000-0000000035a1');
select is(
  (issue_billing_documents('00000000-0000-0000-0000-0000000035c0', pg_temp.m(), null, 'credit_note') ->> 'cancelled')::integer,
  1, 'Korrektur erstellt Stornogutschrift');
reset role;

select is(
  (select snapshot -> 'issuer' ->> 'invoice_email' from billing_documents
   where company_id = '00000000-0000-0000-0000-0000000035c0' and kind = 'cancellation'),
  'buchhaltung@studio-e.test',
  'Storno trägt aktuelle Rechnungs-E-Mail');

select is(
  (select snapshot -> 'issuer' ->> 'invoice_email' from billing_documents
   where company_id = '00000000-0000-0000-0000-0000000035c0' and kind = 'credit_note' and status = 'cancelled'),
  'rechnung@studio-e.test',
  'Stornierte Gutschrift bleibt unverändert');

select * from finish();
rollback;
