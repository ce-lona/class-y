-- pgTAP-Test: offene Differenzen aus Vormonaten in der Überweisung (20261206123000).
-- Gutschrift im Monat A bezahlt → Korrektur (Storno + neue Gutschrift) → beides steht in der
-- Überweisung des neuesten Monats B (from_month = A) und nicht mehr offen im Monat A.
begin;
set local class_y.allow_future_completed = 'on';
select plan(8);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-00000000aaa1', 'admin@carry.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000aab1', 'tara@carry.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000ca90', 'Carry GmbH', 'Musterstraße', '12', '70173', 'Stuttgart');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-00000000aaa1', '00000000-0000-0000-0000-00000000ca90');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000ca91', '00000000-0000-0000-0000-00000000ca90', 'Studio Mitte');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000ca93', '00000000-0000-0000-0000-00000000ca90', 'Pilates', 60);

create temp table tmp_co (k text primary key, id uuid, d date);
grant all on tmp_co to authenticated, service_role;
insert into tmp_co (k, d) values
  ('a', date_trunc('month', current_date - interval '2 months')::date),
  ('b', date_trunc('month', current_date - interval '1 month')::date);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create function pg_temp.d(key text) returns date language sql stable as $$ select d from tmp_co where k = key $$;
create function pg_temp.id(key text) returns uuid language sql stable as $$ select id from tmp_co where k = key $$;

select pg_temp.login('00000000-0000-0000-0000-00000000aaa1');
insert into tmp_co (k, id) select 'contract', offer_contract('00000000-0000-0000-0000-00000000ca90', 'tara@carry.test',
  'freelancer', 'per_course', 50, pg_temp.d('a') - 30, null);
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000aab1');
select accept_contract_with_master_data(pg_temp.id('contract'), 'Tara Test', 'Lindenweg', '4', '70190', 'Stuttgart',
  'DE02120300000000202051', '99/123/45678', null, true, true);
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000aaa1');
select confirm_contract(pg_temp.id('contract'));
reset role;

-- Monat A: ein Kurs, Gutschrift freigeben und bezahlen.
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000ca91', '00000000-0000-0000-0000-00000000ca93', pg_temp.d('a') + 3, '10:00', '11:00',
        '00000000-0000-0000-0000-00000000aab1', 'completed');
select pg_temp.login('00000000-0000-0000-0000-00000000aaa1');
select issue_billing_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('a'), null);
reset role;
insert into tmp_co (k, id)
select 'g1', id from billing_documents where trainer_id = '00000000-0000-0000-0000-00000000aab1' and kind = 'credit_note';
select pg_temp.login('00000000-0000-0000-0000-00000000aab1');
select approve_billing_document(pg_temp.id('g1'));
reset role;
select pg_temp.login('00000000-0000-0000-0000-00000000aaa1');
select mark_billing_documents_paid('00000000-0000-0000-0000-00000000ca90', array[pg_temp.id('g1')]);
reset role;

-- Monat A: ein Kurs fehlte → Korrektur (Storno der bezahlten + neue Gutschrift über 2 Kurse).
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000ca91', '00000000-0000-0000-0000-00000000ca93', pg_temp.d('a') + 10, '10:00', '11:00',
        '00000000-0000-0000-0000-00000000aab1', 'completed');
select pg_temp.login('00000000-0000-0000-0000-00000000aaa1');
select issue_billing_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('a'), null);
reset role;
insert into tmp_co (k, id)
select 's1', id from billing_documents where cancels_id = pg_temp.id('g1');
insert into tmp_co (k, id)
select 'g2', id from billing_documents where replaces_id = pg_temp.id('g1');
-- Erwartete Differenz als Superuser festhalten (Firmen-Admins lesen billing_documents nicht direkt).
create temp table tmp_co_gross as
select (select gross from billing_documents where id = pg_temp.id('g2'))
     + (select gross from billing_documents where id = pg_temp.id('s1')) as diff;
grant select on tmp_co_gross to authenticated;
-- Prüffrist der neuen Gutschrift abgelaufen lassen: freigeben.
select pg_temp.login('00000000-0000-0000-0000-00000000aab1');
select approve_billing_document(pg_temp.id('g2'));
reset role;

select pg_temp.login('00000000-0000-0000-0000-00000000aaa1');
select is(
  (select string_agg(kind || ':' || coalesce(from_month::text, '-'), ', ' order by kind)
   from get_payment_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('a'))
   where paid_at is null),
  'cancellation:-, credit_note:-',
  'Solange A der neueste Monat ist, stehen Storno und neue Gutschrift in A'
);
reset role;

-- Monat B: neue Gutschrift → B ist der neueste Monat.
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000ca91', '00000000-0000-0000-0000-00000000ca93', pg_temp.d('b') + 3, '10:00', '11:00',
        '00000000-0000-0000-0000-00000000aab1', 'completed');
select pg_temp.login('00000000-0000-0000-0000-00000000aaa1');
select issue_billing_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('b'), null);

select is(
  (select string_agg(kind || ':' || coalesce(to_char(from_month, 'YYYY-MM'), '-'), ', '
                     order by kind, from_month nulls first)
   from get_payment_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('b'))),
  'cancellation:' || to_char(pg_temp.d('a'), 'YYYY-MM') || ', credit_note:-, credit_note:' || to_char(pg_temp.d('a'), 'YYYY-MM'),
  'Überweisung B enthält Storno und neue Gutschrift aus A (from_month) und die Gutschrift aus B'
);
select is(
  (select sum(gross) from get_payment_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('b'))
   where from_month is not null),
  (select diff from tmp_co_gross),
  'Differenz aus A = neue Gutschrift minus Storno'
);
select ok(
  (select bool_and(cancels_paid) from get_payment_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('b'))
   where kind = 'cancellation'),
  'Storno ist als Verrechnung einer bezahlten Gutschrift erkennbar'
);
select is(
  (select string_agg(kind || ':' || (paid_at is not null)::text, ', ' order by kind)
   from get_payment_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('a'))),
  'credit_note:true',
  'Monat A zeigt nur noch die bezahlte Gutschrift, die offene Differenz steht in B'
);

-- Als bezahlt markieren: Belege aus A werden mit markiert.
select is(
  mark_billing_documents_paid('00000000-0000-0000-0000-00000000ca90',
    array(select id from get_payment_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('b')))),
  2,
  'Storno und neue Gutschrift aus A werden bezahlt markiert (B noch in Prüfung)'
);
select is(
  (select count(*)::int from get_payment_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('b'))
   where from_month is not null),
  0,
  'Bezahlte Posten aus A stehen nicht mehr in B'
);
select is(
  (select count(*)::int from get_payment_documents('00000000-0000-0000-0000-00000000ca90', pg_temp.d('a'))
   where paid_at is not null),
  3,
  'Monat A zeigt alle drei Belege als bezahlt'
);
reset role;

select * from finish();
rollback;
