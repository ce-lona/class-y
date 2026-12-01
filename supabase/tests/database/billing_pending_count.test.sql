-- pgTAP-Test: Zähler „Abrechnung“ in der Sidebar (Migration 20261201220000_billing_pending_count).
-- Wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(9);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000032a1', 'admin@pc.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000032b1', 'mini@pc.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000032b2', 'fest@pc.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000b0b0', 'Zähl GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000032a1', '00000000-0000-0000-0000-00000000b0b0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000b1b1', '00000000-0000-0000-0000-00000000b0b0', 'Münster');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000b3b3', '00000000-0000-0000-0000-00000000b0b0', 'YOGA', 60);

create temp table tmp_pc (k text primary key, d date);
grant all on tmp_pc to authenticated;
insert into tmp_pc values ('m', date_trunc('month', current_date - interval '2 months')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_pc where k = 'm' $$;
create function pg_temp.mon() returns date language sql stable as $$
  select pg_temp.m() + ((8 - extract(isodow from pg_temp.m())::integer) % 7)
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
-- Zusammenfassung als Text: Monatsabstand:Art:Kategorie=Anzahl
create function pg_temp.summary(p_today date default current_date) returns text language sql as $$
  select coalesce(string_agg(
           ((extract(year from age(date_trunc('month', p_today), c.month)) * 12
             + extract(month from age(date_trunc('month', p_today), c.month)))::integer)
           || ':' || c.kind || ':' || c.category || '=' || c.count, ' '
           order by c.month, c.kind, c.category), '')
  from get_billing_pending_count('00000000-0000-0000-0000-00000000b0b0', p_today) c
$$;

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at)
values
  ('00000000-0000-0000-0000-00000000b4d1', '00000000-0000-0000-0000-00000000b0b0',
   '00000000-0000-0000-0000-0000000032b1', 'minijob', 'hourly', 15, pg_temp.m() - 30, 'active', now(), now()),
  ('00000000-0000-0000-0000-00000000b4d2', '00000000-0000-0000-0000-00000000b0b0',
   '00000000-0000-0000-0000-0000000032b2', 'minijob', 'hourly', 15, pg_temp.m() - 30, 'active', now(), now());
update profiles set full_name = 'Mia Mini' where id = '00000000-0000-0000-0000-0000000032b1';
update profiles set full_name = 'Fritz Fest' where id = '00000000-0000-0000-0000-0000000032b2';

insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values
  ('00000000-0000-0000-0000-00000000b1b1', '00000000-0000-0000-0000-00000000b3b3', pg_temp.mon(), '09:00', '10:00',
   '00000000-0000-0000-0000-0000000032b1', 'completed'),
  ('00000000-0000-0000-0000-00000000b1b1', '00000000-0000-0000-0000-00000000b3b3', pg_temp.mon() + 1, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000032b2', 'completed'),
  -- Laufender Monat zählt nicht.
  ('00000000-0000-0000-0000-00000000b1b1', '00000000-0000-0000-0000-00000000b3b3', date_trunc('month', current_date)::date, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000032b2', 'completed');

select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select is(pg_temp.summary(), '', 'Tätigkeitsnachweise ausgeschaltet: nichts zu zählen');
reset role;

insert into company_billing_settings (company_id, employee_statements)
values ('00000000-0000-0000-0000-00000000b0b0', true);

select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select is(pg_temp.summary(), '2:statement:new=2', 'Zwei Nachweise zu erstellen, laufender Monat zählt nicht');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000032b1');
select is(pg_temp.summary(), '', 'Ohne Recht zum Erstellen kein Zähler');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select issue_billing_documents('00000000-0000-0000-0000-00000000b0b0', pg_temp.m(), null, 'statement');
select is(pg_temp.summary(), '', 'Nach dem Erstellen ist nichts mehr offen (in Prüfung zählt nicht)');
reset role;

-- Mia wünscht eine Korrektur.
select pg_temp.login('00000000-0000-0000-0000-0000000032b1');
select comment_billing_document((select id from get_my_billing_documents() where kind = 'statement'), 'Ein Kurs fehlt.');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select is(pg_temp.summary(), '2:statement:request=1', 'Offener Korrekturwunsch zählt');
reset role;

-- Kurs nachgetragen: Korrektur zu erstellen, der Wunsch zählt nicht doppelt.
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000b1b1', '00000000-0000-0000-0000-00000000b3b3', pg_temp.mon() + 2, '09:00', '10:00',
        '00000000-0000-0000-0000-0000000032b1', 'completed');
select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select is(pg_temp.summary(), '2:statement:changed=1', 'Korrektur zählt einmal, nicht zusätzlich als Wunsch');
reset role;

-- Automatische Erstellung: neue Belege des Vormonats erst ab dem Stichtag.
update company_billing_settings set mode = 'scheduled', run_day = 5
where company_id = '00000000-0000-0000-0000-00000000b0b0';
update tmp_pc set d = (pg_temp.m() + interval '1 month')::date where k = 'm';
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000b1b1', '00000000-0000-0000-0000-00000000b3b3', pg_temp.mon(), '09:00', '10:00',
        '00000000-0000-0000-0000-0000000032b2', 'completed');
select pg_temp.login('00000000-0000-0000-0000-0000000032a1');
select is(
  pg_temp.summary((date_trunc('month', current_date) + interval '1 day')::date),
  '2:statement:changed=1',
  'Vor dem Stichtag zählt der neue Nachweis des Vormonats nicht'
);
select is(
  pg_temp.summary((date_trunc('month', current_date) + interval '5 days')::date),
  '2:statement:changed=1 1:statement:new=1',
  'Ab dem Stichtag zählt er (Lauf hat ihn nicht erstellt)'
);
reset role;

select set_config('request.jwt.claims', '{}', true);
select is(
  (select count(*)::integer from get_billing_pending_count('00000000-0000-0000-0000-00000000b0b0')),
  0,
  'Ohne Anmeldung leer'
);

select * from finish();
rollback;
