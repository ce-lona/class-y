-- pgTAP-Test: Prüffrist für Tätigkeitsnachweise (Migration 20261130220000_billing_page_redesign).
-- Wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(11);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000031a1', 'admin@sr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000031b1', 'mini@sr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000031b2', 'fest@sr.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000a0a0', 'Prüf GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000031a1', '00000000-0000-0000-0000-00000000a0a0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000a1a1', '00000000-0000-0000-0000-00000000a0a0', 'Münster');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000a3a3', '00000000-0000-0000-0000-00000000a0a0', 'YOGA', 60);

create temp table tmp_sr (k text primary key, d date);
grant all on tmp_sr to authenticated;
insert into tmp_sr values ('m', date_trunc('month', current_date - interval '2 months')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_sr where k = 'm' $$;
create function pg_temp.mon() returns date language sql stable as $$
  select pg_temp.m() + ((8 - extract(isodow from pg_temp.m())::integer) % 7)
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create function pg_temp.doc(uid uuid) returns billing_documents language sql stable as $$
  select * from billing_documents
  where trainer_id = uid and kind = 'statement' and status <> 'superseded'
  order by created_at desc limit 1
$$;

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at)
values
  ('00000000-0000-0000-0000-00000000a4d1', '00000000-0000-0000-0000-00000000a0a0',
   '00000000-0000-0000-0000-0000000031b1', 'minijob', 'hourly', 15, pg_temp.m() - 30, 'active', now(), now()),
  ('00000000-0000-0000-0000-00000000a4d2', '00000000-0000-0000-0000-00000000a0a0',
   '00000000-0000-0000-0000-0000000031b2', 'minijob', 'hourly', 15, pg_temp.m() - 30, 'active', now(), now());
update profiles set full_name = 'Mia Mini' where id = '00000000-0000-0000-0000-0000000031b1';
update profiles set full_name = 'Fritz Fest' where id = '00000000-0000-0000-0000-0000000031b2';
insert into company_billing_settings (company_id, employee_statements, review_days)
values ('00000000-0000-0000-0000-00000000a0a0', true, 4);

insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values
  ('00000000-0000-0000-0000-00000000a1a1', '00000000-0000-0000-0000-00000000a3a3', pg_temp.mon(), '09:00', '10:00',
   '00000000-0000-0000-0000-0000000031b1', 'completed'),
  ('00000000-0000-0000-0000-00000000a1a1', '00000000-0000-0000-0000-00000000a3a3', pg_temp.mon() + 1, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000031b2', 'completed');

select pg_temp.login('00000000-0000-0000-0000-0000000031a1');
select is(
  (select gross || ':' || (snapshot -> 'recipient' ->> 'name') || ':' || (snapshot ->> 'course_count')
   from get_billing_draft('00000000-0000-0000-0000-00000000a0a0', pg_temp.m(),
                          '00000000-0000-0000-0000-0000000031b1', 'statement')),
  '15.00:Mia Mini:1',
  'PDF-Entwurf liefert Betrag und Snapshot wie beim Erstellen'
);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000031b1');
select throws_ok(
  $$select * from get_billing_draft('00000000-0000-0000-0000-00000000a0a0', pg_temp.m(),
                                    '00000000-0000-0000-0000-0000000031b1', 'statement')$$,
  'not_authorized',
  'Entwurf nur für Personen, die erstellen dürfen'
);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000031a1');
select is(
  issue_billing_documents('00000000-0000-0000-0000-00000000a0a0', pg_temp.m(), null, 'credit_note'),
  '{"created": 0, "skipped": 0, "cancelled": 0, "statements": 0}'::jsonb,
  'Nur Gutschriften erstellen lässt die Nachweise aus'
);
select is(
  (issue_billing_documents('00000000-0000-0000-0000-00000000a0a0', pg_temp.m(), null, 'statement') ->> 'statements')::integer,
  2,
  'Zwei Nachweise erstellt'
);
reset role;

select ok(
  (select status = 'open' and review_due = current_date + 4
   from pg_temp.doc('00000000-0000-0000-0000-0000000031b1')),
  'Nachweis startet offen mit Prüffrist aus den Einstellungen'
);

-- Mia fordert eine Korrektur an, Fritz gibt frei.
select pg_temp.login('00000000-0000-0000-0000-0000000031b1');
select comment_billing_document((select id from get_my_billing_documents() where kind = 'statement'), 'Ein Kurs fehlt.');
reset role;
select is(
  (select d.status || ':' || c.kind from billing_documents d
   join billing_comments c on c.document_id = d.id
   where d.trainer_id = '00000000-0000-0000-0000-0000000031b1' and d.kind = 'statement'),
  'correction_requested:correction_request',
  'Korrektur anfordern setzt den Status wie bei Gutschriften'
);

select pg_temp.login('00000000-0000-0000-0000-0000000031b2');
select approve_billing_document((select id from get_my_billing_documents() where kind = 'statement'));
reset role;
select is((pg_temp.doc('00000000-0000-0000-0000-0000000031b2')).status, 'approved', 'Nachweis freigeben');

-- Kurs nachgetragen: neue Version ersetzt den Nachweis, wieder mit Prüffrist.
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000a1a1', '00000000-0000-0000-0000-00000000a3a3', pg_temp.mon() + 2, '09:00', '10:00',
        '00000000-0000-0000-0000-0000000031b1', 'completed');
select pg_temp.login('00000000-0000-0000-0000-0000000031a1');
select issue_billing_documents('00000000-0000-0000-0000-00000000a0a0', pg_temp.m(), null);
reset role;
select is(
  (select string_agg(version || ':' || status, ' ' order by version) from billing_documents
   where trainer_id = '00000000-0000-0000-0000-0000000031b1' and kind = 'statement'),
  '1:superseded 2:open',
  'Korrektur ersetzt den Nachweis durch eine neue offene Version'
);

-- Am letzten Prüftag Erinnerung auch für den offenen Nachweis.
select billing_run_daily(current_date + 4);
select ok(
  exists (select 1 from billing_notifications n join billing_documents d on d.id = n.document_id
          where n.kind = 'review_reminder' and d.kind = 'statement'
            and d.trainer_id = '00000000-0000-0000-0000-0000000031b1'),
  'Erinnerung am letzten Prüftag auch für Nachweise'
);

-- Nach Ablauf der Frist automatisch freigegeben.
select billing_run_daily(current_date + 5);
select is((pg_temp.doc('00000000-0000-0000-0000-0000000031b1')).status, 'auto_approved',
  'Nach der Prüffrist automatisch freigegeben');
select is((pg_temp.doc('00000000-0000-0000-0000-0000000031b2')).status, 'approved',
  'Freigegebener Nachweis bleibt freigegeben');

select * from finish();
rollback;
