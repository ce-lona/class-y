-- pgTAP-Test: Erstellen getrennt nach neuen Belegen und Korrekturen
-- (Migration 20261201011000_billing_issue_split_change). Wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(7);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000032a1', 'admin@split.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000032b1', 'anna@split.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000032b2', 'ben@split.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000a0b0', 'Split GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000032a1', '00000000-0000-0000-0000-00000000a0b0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000a1b1', '00000000-0000-0000-0000-00000000a0b0', 'Münster');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000a3b3', '00000000-0000-0000-0000-00000000a0b0', 'YOGA', 60);

create temp table tmp_sp (k text primary key, d date);
grant all on tmp_sp to authenticated;
insert into tmp_sp values ('m', date_trunc('month', current_date - interval '2 months')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_sp where k = 'm' $$;
create function pg_temp.mon() returns date language sql stable as $$
  select pg_temp.m() + ((8 - extract(isodow from pg_temp.m())::integer) % 7)
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create function pg_temp.versions(uid uuid) returns text language sql stable as $$
  select coalesce(string_agg(version || ':' || status, ' ' order by version), '-')
  from billing_documents where trainer_id = uid and kind = 'statement'
$$;

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at)
values
  ('00000000-0000-0000-0000-00000000a4e1', '00000000-0000-0000-0000-00000000a0b0',
   '00000000-0000-0000-0000-0000000032b1', 'minijob', 'hourly', 15, pg_temp.m() - 30, 'active', now(), now()),
  ('00000000-0000-0000-0000-00000000a4e2', '00000000-0000-0000-0000-00000000a0b0',
   '00000000-0000-0000-0000-0000000032b2', 'minijob', 'hourly', 15, pg_temp.m() - 30, 'active', now(), now());
update profiles set full_name = 'Anna Alt' where id = '00000000-0000-0000-0000-0000000032b1';
update profiles set full_name = 'Ben Neu' where id = '00000000-0000-0000-0000-0000000032b2';
insert into company_billing_settings (company_id, employee_statements, review_days)
values ('00000000-0000-0000-0000-00000000a0b0', true, 7);

-- Anna hat schon einen Nachweis (Version 1).
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000a1b1', '00000000-0000-0000-0000-00000000a3b3', pg_temp.mon(), '09:00', '10:00',
        '00000000-0000-0000-0000-0000000032b1', 'completed');
select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select issue_billing_documents('00000000-0000-0000-0000-00000000a0b0', pg_temp.m(), null, 'statement');
reset role;

-- Danach: Anna bekommt einen Kurs dazu (Korrektur), Ben ist neu.
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values
  ('00000000-0000-0000-0000-00000000a1b1', '00000000-0000-0000-0000-00000000a3b3', pg_temp.mon() + 1, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000032b1', 'completed'),
  ('00000000-0000-0000-0000-00000000a1b1', '00000000-0000-0000-0000-00000000a3b3', pg_temp.mon() + 2, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000032b2', 'completed');

select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select throws_ok(
  $$ select issue_billing_documents('00000000-0000-0000-0000-00000000a0b0', pg_temp.m(), null, 'statement', 'all') $$,
  'invalid_change',
  'Unbekannter Wert für p_change wird abgelehnt'
);
select is(
  (issue_billing_documents('00000000-0000-0000-0000-00000000a0b0', pg_temp.m(), null, 'statement', 'changed')
     ->> 'statements')::integer,
  1,
  'Korrekturen erstellen: ein Nachweis'
);
reset role;
select is(pg_temp.versions('00000000-0000-0000-0000-0000000032b1'), '1:superseded 2:open', 'Anna: neue Version');
select is(pg_temp.versions('00000000-0000-0000-0000-0000000032b2'), '-', 'Ben bleibt bei „Korrekturen erstellen“ offen');

select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select is(
  (issue_billing_documents('00000000-0000-0000-0000-00000000a0b0', pg_temp.m(), null, 'statement', 'new')
     ->> 'statements')::integer,
  1,
  'Neue erstellen: ein Nachweis'
);
reset role;
select is(pg_temp.versions('00000000-0000-0000-0000-0000000032b2'), '1:open', 'Ben: Nachweis erstellt');
select is(pg_temp.versions('00000000-0000-0000-0000-0000000032b1'), '1:superseded 2:open', 'Anna unverändert');

select * from finish();
rollback;
