-- pgTAP-Test für Migration 20261201016000_course_session_billed_lock:
-- Nach einer gültigen Gutschrift dürfen Trainer:innen abgerechnete Einträge weder löschen noch den
-- Status ändern. Stornierte Belege sperren nicht.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(8);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000016b1', 'birgit@lock.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000016a1', 'admin@lock.test', 'authenticated', 'authenticated');

insert into companies (id, name) values ('00000000-0000-0000-0000-0000000016c0', 'Lock Company');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000016a1', '00000000-0000-0000-0000-0000000016c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-0000000016d1', '00000000-0000-0000-0000-0000000016c0', 'Studio A');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-0000000016e1', '00000000-0000-0000-0000-0000000016c0', 'Pump', 60);
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status, approval_status)
values ('00000000-0000-0000-0000-0000000016c0', '00000000-0000-0000-0000-0000000016b1',
        'freelancer', 'per_course', 40, current_date - 90, 'active', 'approved');

insert into course_sessions (id, studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values
  ('00000000-0000-0000-0000-0000000016f1', '00000000-0000-0000-0000-0000000016d1', '00000000-0000-0000-0000-0000000016e1',
   date_trunc('month', current_date - interval '1 month')::date + 3, '10:00', '11:00',
   '00000000-0000-0000-0000-0000000016b1', 'completed'),
  ('00000000-0000-0000-0000-0000000016f2', '00000000-0000-0000-0000-0000000016d1', '00000000-0000-0000-0000-0000000016e1',
   date_trunc('month', current_date - interval '1 month')::date + 4, '10:00', '11:00',
   '00000000-0000-0000-0000-0000000016b1', 'completed');

insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, net, gross, snapshot)
values ('00000000-0000-0000-0000-0000000016aa', '00000000-0000-0000-0000-0000000016c0',
        '00000000-0000-0000-0000-0000000016b1', date_trunc('month', current_date - interval '1 month')::date,
        'credit_note', 'GS-LOCK-1', 'open', 80, 80, '{}');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

select pg_temp.login('00000000-0000-0000-0000-0000000016b1');
select throws_ok(
  $$ delete from course_sessions where id = '00000000-0000-0000-0000-0000000016f1' $$,
  'P0001', 'course_session_billed',
  'Mit Gutschrift: Trainerin kann den Eintrag nicht löschen'
);
select throws_ok(
  $$ update course_sessions set status = 'cancelled' where id = '00000000-0000-0000-0000-0000000016f1' $$,
  'P0001', 'course_session_billed',
  'Mit Gutschrift: kein Statuswechsel auf ausgefallen'
);
select lives_ok(
  $$ update course_sessions set notes = 'Notiz' where id = '00000000-0000-0000-0000-0000000016f1' $$,
  'Andere Felder (ohne Status) bleiben änderbar'
);

reset role;
select is(
  (select notes || ':' || status from course_sessions where id = '00000000-0000-0000-0000-0000000016f1'),
  'Notiz:completed',
  'Notiz gespeichert, Status unverändert'
);

-- Storniert: wieder frei.
reset role;
update billing_documents set status = 'cancelled' where id = '00000000-0000-0000-0000-0000000016aa';
select pg_temp.login('00000000-0000-0000-0000-0000000016b1');
select lives_ok(
  $$ update course_sessions set status = 'cancelled' where id = '00000000-0000-0000-0000-0000000016f1' $$,
  'Stornierter Beleg: Statuswechsel möglich'
);
reset role;
select is((select status from course_sessions where id = '00000000-0000-0000-0000-0000000016f1'), 'cancelled',
  'Status ist jetzt ausgefallen');
select pg_temp.login('00000000-0000-0000-0000-0000000016b1');
select lives_ok(
  $$ delete from course_sessions where id = '00000000-0000-0000-0000-0000000016f1' $$,
  'Stornierter Beleg: Löschen möglich'
);
reset role;
select is(
  (select count(*)::int from course_sessions where id = '00000000-0000-0000-0000-0000000016f1'),
  0,
  'Eintrag ist gelöscht'
);

select * from finish();
rollback;
