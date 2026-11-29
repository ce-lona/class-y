-- pgTAP-Test für Monate ohne gültigen Vertrag (Migration 20261130201000_billing_no_active_contract):
-- Vertrag beginnt erst nach dem Abrechnungsmonat. Die Kurskoordinations-Pauschale erscheint dann
-- nicht, Kurse ohne Vertrag haben den Grund 'no_active_contract' (nicht „noch nicht bestätigt“).
-- Läuft in einer Transaktion und wird zurückgerollt. Abrechnungsmonat ist der vorletzte Monat.
begin;
set local class_y.allow_future_completed = 'on';
select plan(5);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000009a1', 'admin@nocontract.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'hanna@nocontract.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000e090', 'Ohne Vertrag GmbH', 'Musterstraße', '12', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000e090');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000e191', '00000000-0000-0000-0000-00000000e090', 'Studio Nord');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000e393', '00000000-0000-0000-0000-00000000e090', 'Yoga', 60);

create temp table tmp_nc (k text primary key, id uuid, d date);
grant all on tmp_nc to authenticated;
insert into tmp_nc (k, d) values ('m', date_trunc('month', current_date - interval '2 months')::date);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create function pg_temp.m() returns date language sql stable as $$
  select d from tmp_nc where k = 'm'
$$;

create function pg_temp.id(key text) returns uuid language sql stable as $$
  select id from tmp_nc where k = key
$$;

-- Vertrag (Freiberuflerin, bestätigt) gilt erst ab dem Folgemonat.
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
insert into tmp_nc (k, id)
select 'c_hanna', offer_contract('00000000-0000-0000-0000-00000000e090', 'hanna@nocontract.test', 'freelancer', 'per_course', 50,
                                 (pg_temp.m() + interval '1 month')::date, null);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
select accept_contract_with_master_data(pg_temp.id('c_hanna'), 'Hanna Später', 'Lindenweg', '4', '48143', 'Münster',
                                        'DE02120300000000202051', '99/123/45678', null, false, true);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select confirm_contract(pg_temp.id('c_hanna'));
insert into company_billing_rules (company_id, coordination_enabled, coordination_document)
values ('00000000-0000-0000-0000-00000000e090', true, 'line');
insert into studio_coordination_fees (company_id, studio_id, trainer_id, amount)
values ('00000000-0000-0000-0000-00000000e090', '00000000-0000-0000-0000-00000000e191', '00000000-0000-0000-0000-0000000009b1', 833);

select is(
  (select count(*) from get_billing_preview('00000000-0000-0000-0000-00000000e090', pg_temp.m(), null)),
  0::bigint,
  'Vor Vertragsbeginn: keine Pauschale, keine Vorschau-Zeile'
);

select is(
  (select string_agg(kind || ':' || purpose || ':' || net || ':' || cardinality(skip_reasons), ', ')
   from get_billing_preview('00000000-0000-0000-0000-00000000e090', (pg_temp.m() + interval '1 month')::date, null)),
  'credit_note:courses:833.00:0',
  'Ab Vertragsbeginn: Pauschale auf der Gutschrift, nichts übersprungen'
);

-- Kurs im Monat vor Vertragsbeginn.
reset role;
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000e191', '00000000-0000-0000-0000-00000000e393', pg_temp.m() + 2, '10:00', '11:00',
        '00000000-0000-0000-0000-0000000009b1', 'completed');
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');

select is(
  (select course_count || ':' || net
   from get_billing_preview('00000000-0000-0000-0000-00000000e090', pg_temp.m(), null)),
  '1:0.00',
  'Kurs ohne Vertrag erscheint ohne Pauschale'
);

select ok(
  (select 'no_active_contract' = any(skip_reasons)
   from get_billing_preview('00000000-0000-0000-0000-00000000e090', pg_temp.m(), null)),
  'Grund: kein gültiger Vertrag in diesem Monat'
);

select ok(
  (select not ('contract_not_confirmed' = any(skip_reasons))
   from get_billing_preview('00000000-0000-0000-0000-00000000e090', pg_temp.m(), null)),
  'Nicht „Vertrag noch nicht bestätigt“ (der Vertrag ist bestätigt)'
);

select * from finish();
rollback;
