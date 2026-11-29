-- pgTAP-Test: Nummernkreis „Nach Monat und Lieferantennummer“
-- (Migration 20261130211000_billing_number_scheme). Wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(4);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000029a1', 'admin@nr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000029b1', 'free@nr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000029b2', 'mini@nr.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000a090', 'Nummer GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000029a1', '00000000-0000-0000-0000-00000000a090');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000a191', '00000000-0000-0000-0000-00000000a090', 'Münster');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000a393', '00000000-0000-0000-0000-00000000a090', 'YOGA', 60);

create temp table tmp_nr (k text primary key, d date);
grant all on tmp_nr to authenticated;
insert into tmp_nr values ('m', date_trunc('month', current_date - interval '2 months')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_nr where k = 'm' $$;
create function pg_temp.mon() returns date language sql stable as $$
  select pg_temp.m() + ((8 - extract(isodow from pg_temp.m())::integer) % 7)
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at, supplier_number)
values
  ('00000000-0000-0000-0000-00000000a4c1', '00000000-0000-0000-0000-00000000a090',
   '00000000-0000-0000-0000-0000000029b1', 'freelancer', 'per_course', 30, pg_temp.m() - 30,
   'active', now(), now(), '1234'),
  ('00000000-0000-0000-0000-00000000a4c2', '00000000-0000-0000-0000-00000000a090',
   '00000000-0000-0000-0000-0000000029b2', 'minijob', 'hourly', 15, pg_temp.m() - 30,
   'active', now(), now(), '5678');
update profiles set full_name = 'Frida Frei', street = 'Weg', house_number = '1', postal_code = '48143', city = 'Münster'
where id = '00000000-0000-0000-0000-0000000029b1';
update profiles set full_name = 'Mia Mini' where id = '00000000-0000-0000-0000-0000000029b2';
insert into company_billing_settings (company_id, employee_statements, number_prefix, number_scheme)
values ('00000000-0000-0000-0000-00000000a090', true, 'BFMS', 'monthly');

insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status, participant_count)
values
  ('00000000-0000-0000-0000-00000000a191', '00000000-0000-0000-0000-00000000a393', pg_temp.mon(), '18:30', '19:30',
   '00000000-0000-0000-0000-0000000029b1', 'completed', 25),
  ('00000000-0000-0000-0000-00000000a191', '00000000-0000-0000-0000-00000000a393', pg_temp.mon() + 1, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000029b2', 'completed', 10);

select pg_temp.login('00000000-0000-0000-0000-0000000029a1');
select ok(
  (issue_billing_documents('00000000-0000-0000-0000-00000000a090', pg_temp.m(), null) ->> 'statements')::integer = 1,
  'Belege ausgestellt'
);
reset role;

select is(
  (select number from billing_documents
   where company_id = '00000000-0000-0000-0000-00000000a090' and kind = 'statement'),
  'B-BFMS-' || to_char(pg_temp.m(), 'YYYY-MM') || '-5678',
  'Tätigkeitsnachweis: B-Kürzel-Monat-Lieferantennummer'
);

-- Gutschrift direkt angelegt (wie beim Ausstellen): Nummer kommt aus dem Trigger, Dublette bekommt -2.
insert into billing_documents (company_id, trainer_id, month, kind, purpose, number, status, net, gross, snapshot)
values
  ('00000000-0000-0000-0000-00000000a090', '00000000-0000-0000-0000-0000000029b1', pg_temp.m(), 'credit_note',
   'courses', 'X-1', 'open', 30, 30, '{}'::jsonb),
  ('00000000-0000-0000-0000-00000000a090', '00000000-0000-0000-0000-0000000029b1', pg_temp.m(), 'credit_note',
   'coordination', 'X-2', 'open', 100, 100, '{}'::jsonb),
  ('00000000-0000-0000-0000-00000000a090', '00000000-0000-0000-0000-0000000029b1', pg_temp.m(), 'credit_note',
   'courses', 'X-3', 'open', 30, 30, '{}'::jsonb);
select is(
  (select string_agg(number, ' ' order by created_at, number) from billing_documents
   where company_id = '00000000-0000-0000-0000-00000000a090' and kind = 'credit_note'),
  'G-BFMS-' || to_char(pg_temp.m(), 'YYYY-MM') || '-1234 '
  || 'G-BFMS-' || to_char(pg_temp.m(), 'YYYY-MM') || '-1234-2 '
  || 'G-BFMS-' || to_char(pg_temp.m(), 'YYYY-MM') || '-1234-K',
  'Gutschrift, zweite Gutschrift mit -2, Kurskoordination mit -K'
);

-- Ohne Monats-Schema bleibt der fortlaufende Nummernkreis.
update company_billing_settings set number_scheme = 'sequential'
where company_id = '00000000-0000-0000-0000-00000000a090';
select is(
  (billing_settings_for('00000000-0000-0000-0000-00000000a090')).number_scheme,
  'sequential',
  'Standard ist fortlaufend'
);

select * from finish();
rollback;
