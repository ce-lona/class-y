-- pgTAP-Test für übernommene Zustimmungen zum Gutschriftverfahren
-- (Migration 20261129161000_legacy_credit_note_consent). Wird zurückgerollt.
begin;
-- Testdaten enthalten „gegebene“ Kurse in der Zukunft (siehe 20261130130000_no_completed_before_start).
set local class_y.allow_future_completed = 'on';
select plan(8);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000008a1', 'admin@legacy.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b1', 'paula@legacy.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000d090', 'Legacy GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000d090');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000d191', '00000000-0000-0000-0000-00000000d090', 'Studio Altstadt');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000d393', '00000000-0000-0000-0000-00000000d090', 'Yoga', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Import wie das Skript (service_role): aktiver, bestätigter Vertrag mit Stammdaten, ohne Annahme.
insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at)
values ('00000000-0000-0000-0000-00000000d4c1', '00000000-0000-0000-0000-00000000d090',
        '00000000-0000-0000-0000-0000000008b1', 'freelancer', 'per_course', 45,
        date_trunc('month', current_date - interval '2 months')::date - 30, 'active', now(), now());
update profiles set full_name = 'Paula Alt', street = 'Ring', house_number = '3', postal_code = '48143', city = 'Münster',
                    kleinunternehmer = false
where id = '00000000-0000-0000-0000-0000000008b1';
insert into trainer_billing_details (user_id, tax_number, iban)
values ('00000000-0000-0000-0000-0000000008b1', '33/444/55555', 'DE02120300000000202051');
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000d191', '00000000-0000-0000-0000-00000000d393',
        date_trunc('month', current_date - interval '2 months')::date + 5, '10:00', '11:00',
        '00000000-0000-0000-0000-0000000008b1', 'completed');

select is(
  billing_master_data_gaps('00000000-0000-0000-0000-00000000d4c1'),
  array['consent_missing'],
  'Ohne Zustimmung fehlt nur sie'
);

-- Trainer:in darf die Übernahme nicht selbst setzen.
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
select throws_ok(
  $$ select set_legacy_credit_note_consent('00000000-0000-0000-0000-00000000d4c1', current_date - 400) $$,
  'not_authorized',
  'Trainer:in kann keine Altzustimmung setzen'
);
reset role;

-- Import-Skript als service_role
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select lives_ok(
  $$ select set_legacy_credit_note_consent('00000000-0000-0000-0000-00000000d4c1', current_date - 400) $$,
  'Import setzt die bestehende Zustimmung'
);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select is(
  (select skip_reasons::text || ' / ' || gross from get_billing_preview('00000000-0000-0000-0000-00000000d090',
     date_trunc('month', current_date - interval '2 months')::date, null) where trainer_name = 'Paula Alt'),
  '{} / 53.55',
  'Gutschrift lässt sich ohne Annahme durch die Person erstellen'
);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
select is(
  (select credit_note_consent_source from get_my_contracts() where id = '00000000-0000-0000-0000-00000000d4c1'),
  'legacy_import',
  'Trainer:in sieht die übernommene Zustimmung'
);

-- Kein direkter Schreibzugriff (RLS/Trigger): die Quelle bleibt unverändert.
update contracts set credit_note_consent_source = 'user' where id = '00000000-0000-0000-0000-00000000d4c1';
select is(
  (select credit_note_consent_source from get_my_contracts() where id = '00000000-0000-0000-0000-00000000d4c1'),
  'legacy_import',
  'Quelle nur über RPC änderbar'
);

select confirm_credit_note_consent('00000000-0000-0000-0000-00000000d4c1');
select is(
  (select credit_note_consent_source from get_my_contracts() where id = '00000000-0000-0000-0000-00000000d4c1'),
  'user',
  'Nach der Bestätigung ist die Quelle user'
);
reset role;

select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select set_legacy_credit_note_consent('00000000-0000-0000-0000-00000000d4c1', current_date - 10);
reset role;
select is(
  (select credit_note_consent_source || ' / ' || (credit_note_consent_at::date = current_date - 400)::text
   from contracts where id = '00000000-0000-0000-0000-00000000d4c1'),
  'user / true',
  'Eine selbst bestätigte Zustimmung wird vom Import nicht überschrieben'
);

select * from finish();
rollback;
