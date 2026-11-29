-- pgTAP-Test: Einstellungen › Abrechnung neu (Migration 20261130210000_billing_settings_redesign).
-- Provisionsfenster und Formate je Studio, Zusammengefasste Gutschrift mit Bezeichnung,
-- Korrekturwunsch-Empfänger, Tätigkeitsnachweis zum Gutschrift-Preis. Wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(13);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000019a1', 'admin1@bsr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000019a2', 'admin2@bsr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000019b1', 'free@bsr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000019b2', 'mini@bsr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000019c1', 'other@bsr.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values
  ('00000000-0000-0000-0000-00000000f090', 'Redesign GmbH', 'Musterstraße', '1', '48143', 'Münster'),
  ('00000000-0000-0000-0000-00000000f091', 'Fremd GmbH', 'Musterstraße', '2', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values
  ('00000000-0000-0000-0000-0000000019a1', '00000000-0000-0000-0000-00000000f090'),
  ('00000000-0000-0000-0000-0000000019a2', '00000000-0000-0000-0000-00000000f090'),
  ('00000000-0000-0000-0000-0000000019c1', '00000000-0000-0000-0000-00000000f091');
insert into studios (id, company_id, name)
values
  ('00000000-0000-0000-0000-00000000f191', '00000000-0000-0000-0000-00000000f090', 'Nord'),
  ('00000000-0000-0000-0000-00000000f192', '00000000-0000-0000-0000-00000000f090', 'Süd'),
  ('00000000-0000-0000-0000-00000000f193', '00000000-0000-0000-0000-00000000f091', 'Fremd');
insert into course_types (id, company_id, name, default_duration_min)
values
  ('00000000-0000-0000-0000-00000000f393', '00000000-0000-0000-0000-00000000f090', 'YOGA', 60),
  ('00000000-0000-0000-0000-00000000f394', '00000000-0000-0000-0000-00000000f090', 'CYCLING', 60);

create temp table tmp_bsr (k text primary key, d date);
grant all on tmp_bsr to authenticated;
insert into tmp_bsr values ('m', date_trunc('month', current_date - interval '2 months')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_bsr where k = 'm' $$;
create function pg_temp.mon() returns date language sql stable as $$
  select pg_temp.m() + ((8 - extract(isodow from pg_temp.m())::integer) % 7)
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- 1) Neue Company bekommt die fünf Standard-Zeitfenster.
select is(
  (select string_agg(days || ':' || coalesce(to_char(start_time, 'HH24'), '-') || ':' || threshold, ' ' order by position)
   from company_provision_rules where company_id = '00000000-0000-0000-0000-00000000f090'),
  'wd:07:25 wd:12:35 wd:18:35 wd:21:35 we:-:35',
  'Standard-Zeitfenster werden angelegt'
);

-- Abweichung für Studio Süd im Fenster 18–21, CYCLING nur in Nord.
insert into company_provision_rule_studios (rule_id, studio_id, threshold)
select id, '00000000-0000-0000-0000-00000000f192', 50
from company_provision_rules
where company_id = '00000000-0000-0000-0000-00000000f090' and start_time = '18:00';
insert into company_provision_rules (id, company_id, kind, course_type_id, threshold)
values ('00000000-0000-0000-0000-00000000f5a1', '00000000-0000-0000-0000-00000000f090', 'format',
        '00000000-0000-0000-0000-00000000f394', null);
insert into company_provision_rule_studios (rule_id, studio_id, threshold)
values ('00000000-0000-0000-0000-00000000f5a1', '00000000-0000-0000-0000-00000000f191', 20);

select is(
  billing_provision_threshold('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-00000000f191',
                              'YOGA', pg_temp.mon(), '18:30'),
  35, 'Nord 18:30: Standardschwelle des Fensters'
);
select is(
  billing_provision_threshold('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-00000000f192',
                              'YOGA', pg_temp.mon(), '18:30'),
  50, 'Süd 18:30: Abweichung des Studios'
);
select is(
  billing_provision_threshold('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-00000000f191',
                              'CYCLING', pg_temp.mon(), '18:30'),
  20, 'Format geht vor der Uhrzeit'
);
select is(
  billing_provision_threshold('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-00000000f192',
                              'CYCLING', pg_temp.mon(), '18:30'),
  50, 'Format ohne Wert für das Studio: Zeitfenster gilt'
);
select is(
  billing_provision_threshold('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-00000000f191',
                              'YOGA', pg_temp.mon(), '06:30'),
  null::integer, 'Außerhalb aller Fenster: keine Schwelle'
);

-- 2) Fremde Studios und Formate werden abgelehnt.
select throws_ok(
  $$ insert into company_provision_rule_studios (rule_id, studio_id, threshold)
     values ('00000000-0000-0000-0000-00000000f5a1', '00000000-0000-0000-0000-00000000f193', 10) $$,
  'studio_not_in_company', 'Studio einer anderen Company wird abgelehnt'
);

-- 3) RLS: Admin einer anderen Company sieht keine Regeln.
select pg_temp.login('00000000-0000-0000-0000-0000000019c1');
select is(
  (select count(*)::integer from company_provision_rules where company_id = '00000000-0000-0000-0000-00000000f090'),
  0, 'Fremde Admins sehen keine Provisionsregeln'
);
reset role;

-- 4) Zusammengefasste Gutschrift mit eigener Bezeichnung.
insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at, provision_enabled)
values
  ('00000000-0000-0000-0000-00000000f4c1', '00000000-0000-0000-0000-00000000f090',
   '00000000-0000-0000-0000-0000000019b1', 'freelancer', 'per_course', 30, pg_temp.m() - 30,
   'active', now(), now(), true),
  ('00000000-0000-0000-0000-00000000f4c2', '00000000-0000-0000-0000-00000000f090',
   '00000000-0000-0000-0000-0000000019b2', 'minijob', 'hourly', 15, pg_temp.m() - 30,
   'active', now(), now(), false);
update profiles set full_name = 'Frida Frei' where id = '00000000-0000-0000-0000-0000000019b1';
update profiles set full_name = 'Mia Mini' where id = '00000000-0000-0000-0000-0000000019b2';
insert into company_billing_settings (company_id, employee_statements)
values ('00000000-0000-0000-0000-00000000f090', true);
insert into company_billing_rules (company_id, provision_enabled, coordination_document, coordination_label)
values ('00000000-0000-0000-0000-00000000f090', true, 'line', 'Koordination Nord');
insert into studio_coordination_fees (company_id, studio_id, trainer_id, amount)
values ('00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-00000000f191',
        '00000000-0000-0000-0000-0000000019b1', 100);

-- Frida: CYCLING in Nord mit 25 TN (Format-Schwelle 20) → 30 € + 5 € Provision + 100 € Koordination
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status, participant_count)
values
  ('00000000-0000-0000-0000-00000000f191', '00000000-0000-0000-0000-00000000f394', pg_temp.mon(), '18:30', '19:30',
   '00000000-0000-0000-0000-0000000019b1', 'completed', 25),
  ('00000000-0000-0000-0000-00000000f191', '00000000-0000-0000-0000-00000000f393', pg_temp.mon() + 1, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000019b2', 'completed', 10);

select pg_temp.login('00000000-0000-0000-0000-0000000019a1');
select is(
  (select net || ' / ' || (extras -> 'provision' ->> 'amount') || ' / ' || (extras -> 'summary' ->> 'label')
   from get_billing_preview('00000000-0000-0000-0000-00000000f090', pg_temp.m(), null)
   where trainer_name = 'Frida Frei'),
  '135.00 / 5.00 / Koordination Nord',
  'Zusammengefasste Gutschrift: ein Betrag mit eigener Bezeichnung, Format-Provision'
);

-- 5) Korrekturwunsch-Mail nur an ausgewählte Admins.
reset role;
update company_billing_settings set correction_admin_ids = array['00000000-0000-0000-0000-0000000019a2'::uuid]
where company_id = '00000000-0000-0000-0000-00000000f090';
select pg_temp.login('00000000-0000-0000-0000-0000000019a1');
select is(
  (select issue_billing_documents('00000000-0000-0000-0000-00000000f090', pg_temp.m(), null) ->> 'statements'),
  '1', 'Ein Tätigkeitsnachweis ausgestellt'
);
reset role;
insert into billing_comments (document_id, author_id, kind, body)
select d.id, '00000000-0000-0000-0000-0000000019b2', 'comment', 'Bitte prüfen'
from billing_documents d
where d.company_id = '00000000-0000-0000-0000-00000000f090' and d.trainer_id = '00000000-0000-0000-0000-0000000019b2'
limit 1;
select is(
  (select string_agg(recipient_id::text, ',') from billing_notifications
   where company_id = '00000000-0000-0000-0000-00000000f090' and kind = 'correction_request'),
  '00000000-0000-0000-0000-0000000019a2',
  'Korrekturwunsch geht nur an den ausgewählten Admin'
);

-- 6) class-y-Rechnung: Angestellte mit Nachweis zum Gutschrift-Preis.
select is(
  (select l ->> 'quantity' from jsonb_array_elements(
     platform_invoice_compute('00000000-0000-0000-0000-00000000f090', pg_temp.m()) -> 'lines') l
   where l ->> 'key' = 'employees_statement'),
  '1', 'Eigene Position für Angestellte mit Tätigkeitsnachweis'
);
select is(
  (select count(*)::integer from jsonb_array_elements(
     platform_invoice_compute('00000000-0000-0000-0000-00000000f090', pg_temp.m()) -> 'lines') l
   where l ->> 'key' = 'employees'),
  0, 'Keine Position zum Angestellten-Preis mehr für diese Person'
);

select * from finish();
rollback;
