-- pgTAP-Test für Migrationen 20261201014500_participants_edit_after_billing (+ _fix):
-- Trainer:innen ändern die Teilnehmerzahl gegebener Kurse, bis für den Monat ein gültiger Beleg
-- existiert. Stornierte Belege sperren nicht, Belege eines anderen Studios auch nicht.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(9);

insert into auth.users (id, email, aud, role)
values ('00000000-0000-0000-0000-0000000014b1', 'birgit@tn.test', 'authenticated', 'authenticated');

insert into companies (id, name) values ('00000000-0000-0000-0000-0000000014c0', 'TN Company');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-0000000014d1', '00000000-0000-0000-0000-0000000014c0', 'Studio A'),
  ('00000000-0000-0000-0000-0000000014d2', '00000000-0000-0000-0000-0000000014c0', 'Studio B');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-0000000014e1', '00000000-0000-0000-0000-0000000014c0', 'Pump', 60);
insert into company_course_settings (company_id, participants_mode)
values ('00000000-0000-0000-0000-0000000014c0', 'optional');
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status, approval_status)
values ('00000000-0000-0000-0000-0000000014c0', '00000000-0000-0000-0000-0000000014b1',
        'freelancer', 'per_course', 40, current_date - 90, 'active', 'approved');

-- Je Studio ein gegebener Kurs im Vormonat.
insert into course_sessions (id, studio_id, course_type_id, date, start_time, end_time, trainer_id, status, participant_count)
values
  ('00000000-0000-0000-0000-0000000014f1', '00000000-0000-0000-0000-0000000014d1', '00000000-0000-0000-0000-0000000014e1',
   date_trunc('month', current_date - interval '1 month')::date + 3, '10:00', '11:00',
   '00000000-0000-0000-0000-0000000014b1', 'completed', 10),
  ('00000000-0000-0000-0000-0000000014f2', '00000000-0000-0000-0000-0000000014d2', '00000000-0000-0000-0000-0000000014e1',
   date_trunc('month', current_date - interval '1 month')::date + 4, '10:00', '11:00',
   '00000000-0000-0000-0000-0000000014b1', 'completed', 10);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

select pg_temp.login('00000000-0000-0000-0000-0000000014b1');
select lives_ok(
  $$ update course_sessions set participant_count = 12 where id = '00000000-0000-0000-0000-0000000014f1' $$,
  'Ohne Beleg: TN-Zahl nachträglich änderbar'
);
select is((select count(*)::int from get_my_billed_months()), 0, 'Noch keine abgerechneten Monate');
select is((select participant_count from course_sessions where id = '00000000-0000-0000-0000-0000000014f1'), 12,
  'TN-Zahl ist geändert');

-- Gutschrift für Studio A (Abrechnung je Studio).
reset role;
insert into billing_documents (id, company_id, studio_id, trainer_id, month, kind, number, status, net, gross, snapshot)
values ('00000000-0000-0000-0000-0000000014a1', '00000000-0000-0000-0000-0000000014c0', '00000000-0000-0000-0000-0000000014d1',
        '00000000-0000-0000-0000-0000000014b1', date_trunc('month', current_date - interval '1 month')::date,
        'credit_note', 'GS-TN-1', 'open', 40, 40, '{}');

select pg_temp.login('00000000-0000-0000-0000-0000000014b1');
select throws_ok(
  $$ update course_sessions set participant_count = 13 where id = '00000000-0000-0000-0000-0000000014f1' $$,
  'P0001', 'course_session_billed',
  'Mit Gutschrift: TN-Zahl gesperrt'
);
select lives_ok(
  $$ update course_sessions set participant_count = 13 where id = '00000000-0000-0000-0000-0000000014f2' $$,
  'Beleg eines anderen Studios sperrt nicht'
);
select is(
  (select studio_id from get_my_billed_months()),
  '00000000-0000-0000-0000-0000000014d1'::uuid,
  'get_my_billed_months liefert den Monat mit Studio'
);
select lives_ok(
  $$ update course_sessions set notes = 'ok' where id = '00000000-0000-0000-0000-0000000014f1' $$,
  'Andere Felder bleiben änderbar'
);

-- Storniert: wieder frei.
reset role;
update billing_documents set status = 'cancelled' where id = '00000000-0000-0000-0000-0000000014a1';
select pg_temp.login('00000000-0000-0000-0000-0000000014b1');
select lives_ok(
  $$ update course_sessions set participant_count = 14 where id = '00000000-0000-0000-0000-0000000014f1' $$,
  'Stornierter Beleg sperrt nicht'
);

-- Für fremde Personen verrät course_session_billed nichts (immer false).
reset role;
update billing_documents set status = 'open' where id = '00000000-0000-0000-0000-0000000014a1';
insert into auth.users (id, email, aud, role)
values ('00000000-0000-0000-0000-0000000014b2', 'neugier@tn.test', 'authenticated', 'authenticated');
select pg_temp.login('00000000-0000-0000-0000-0000000014b2');
select ok(
  not course_session_billed('00000000-0000-0000-0000-0000000014b1', '00000000-0000-0000-0000-0000000014d1',
                            date_trunc('month', current_date - interval '1 month')::date),
  'course_session_billed liefert für fremde Personen false'
);

select * from finish();
rollback;
