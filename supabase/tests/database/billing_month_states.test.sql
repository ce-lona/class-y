-- pgTAP-Test: Gebündelter Monatsstatus für Abrechnung (Migration 20261203120000_billing_month_states).
-- Wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(8);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000033a1', 'admin@ms.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000033a2', 'book@ms.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000033b1', 'free@ms.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000c0c0', 'Monatsstatus GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000033a1', '00000000-0000-0000-0000-00000000c0c0');
insert into company_bookkeepers (user_id, company_id)
values ('00000000-0000-0000-0000-0000000033a2', '00000000-0000-0000-0000-00000000c0c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000c1c1', '00000000-0000-0000-0000-00000000c0c0', 'Münster');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000c3c3', '00000000-0000-0000-0000-00000000c0c0', 'YOGA', 60);

create temp table tmp_ms (k text primary key, id uuid, d date);
grant all on tmp_ms to authenticated;
insert into tmp_ms (k, d) values
  ('m1', date_trunc('month', current_date - interval '2 months')::date),
  ('m2', date_trunc('month', current_date - interval '1 month')::date);
create function pg_temp.m1() returns date language sql stable as $$ select d from tmp_ms where k = 'm1' $$;
create function pg_temp.m2() returns date language sql stable as $$ select d from tmp_ms where k = 'm2' $$;
create function pg_temp.id(key text) returns uuid language sql stable as $$ select id from tmp_ms where k = key $$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create function pg_temp.state_of(p_month date) returns text language sql as $$
  select s.has_docs::text || ':' || s.is_open::text
  from get_billing_month_states('00000000-0000-0000-0000-00000000c0c0', array[p_month]) s
$$;

-- Freelancer-Vertrag über echte RPCs anlegen, annehmen und bestätigen.
select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
insert into tmp_ms (k, id)
select 'c_free', offer_contract('00000000-0000-0000-0000-00000000c0c0', 'free@ms.test', 'freelancer', 'per_course', 40, pg_temp.m1() - 30, null);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000033b1');
select accept_contract_with_master_data(pg_temp.id('c_free'), 'Frieda Frei', 'Ring', '2', '48143', 'Münster', 'DE02120300000000202051', '337/1234/5678', null, true, true);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select confirm_contract(pg_temp.id('c_free'));
reset role;

insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values
  ('00000000-0000-0000-0000-00000000c1c1', '00000000-0000-0000-0000-00000000c3c3', pg_temp.m1() + 5, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000033b1', 'completed');

-- 1. Unberechtigte Trainer:in wird abgewiesen.
select pg_temp.login('00000000-0000-0000-0000-0000000033b1');
select throws_ok(
  $$select * from get_billing_month_states('00000000-0000-0000-0000-00000000c0c0', array[pg_temp.m1()])$$,
  'not_authorized',
  'Trainer:in darf Monatsstatus der Firma nicht lesen'
);
reset role;

-- 2. Admin: m1 hat unberechneten Kurs (has_docs=false, is_open=true), m2 leer (false:false).
select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select is(pg_temp.state_of(pg_temp.m1()), 'false:true', 'Admin sieht offenen Monat aus Vorschau');
select is(pg_temp.state_of(pg_temp.m2()), 'false:false', 'Leerer Monat ohne Belege ist nicht offen');
select is(
  (select count(*)::integer from get_billing_month_states('00000000-0000-0000-0000-00000000c0c0', array[]::date[])),
  0,
  'Leeres Monats-Array liefert 0 Zeilen'
);
reset role;

-- 3. Buchhaltung: darf lesen, aber keine Vorschau (is_open erst ab vorhandenem Beleg).
select pg_temp.login('00000000-0000-0000-0000-0000000033a2');
select is(pg_temp.state_of(pg_temp.m1()), 'false:false', 'Buchhaltung ohne Vorschau-Recht sieht m1 vor Erstellung nicht offen');
reset role;

-- 4. Gutschrift erstellen -> has_docs=true, is_open=true (auch für Buchhaltung).
select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select issue_billing_documents('00000000-0000-0000-0000-00000000c0c0', pg_temp.m1(), null, 'credit_note');
reset role;
insert into tmp_ms (k, id)
select 'doc1', id from billing_documents
where company_id = '00000000-0000-0000-0000-00000000c0c0' and month = pg_temp.m1() limit 1;

select pg_temp.login('00000000-0000-0000-0000-0000000033a2');
select is(pg_temp.state_of(pg_temp.m1()), 'true:true', 'Mit offener Gutschrift ist m1 auch für Buchhaltung offen');
reset role;

-- 5. Freigegeben + bezahlt -> has_docs=true, is_open=false.
select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select admin_approve_billing_document(pg_temp.id('doc1'));
select mark_billing_documents_paid('00000000-0000-0000-0000-00000000c0c0', array[pg_temp.id('doc1')]);
select is(pg_temp.state_of(pg_temp.m1()), 'true:false', 'Freigegebene und bezahlte Gutschrift schließt Monat ab');
reset role;

-- 6. Nachträglicher Kurs im bereits bezahlten Monat -> Vorschau meldet Änderung -> is_open=true.
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values
  ('00000000-0000-0000-0000-00000000c1c1', '00000000-0000-0000-0000-00000000c3c3', pg_temp.m1() + 6, '10:00', '11:00',
   '00000000-0000-0000-0000-0000000033b1', 'completed');
select pg_temp.login('00000000-0000-0000-0000-0000000033a1');
select is(pg_temp.state_of(pg_temp.m1()), 'true:true', 'Nachträglicher Kurs öffnet Monat über Vorschau erneut');
reset role;

select * from finish();
rollback;
