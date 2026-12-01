-- pgTAP-Test für Migration 20261201153000_billing_three_columns:
--   * admin_update_course_session: Admin ändert Trainer:in (Korrektur), Team Teach hinzufügen und
--     entfernen, Rechte, Plan-Termine behalten Datum.
--   * admin_approve_billing_document: „Jetzt freigeben“ nur für Admins, nur offene Belege.
--   * reject_billing_correction_request: Gutschrift freigegeben, Korrekturwunsch erledigt, Mail
--     correction_rejected mit Kommentar in der Outbox.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(22);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000031a1', 'admin@cols.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000031b1', 'lena@cols.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000031b2', 'anna@cols.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000031b3', 'tom@cols.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000031c1', 'outsider@cols.test', 'authenticated', 'authenticated');

update profiles set full_name = 'Lena H.' where id = '00000000-0000-0000-0000-0000000031b1';

insert into companies (id, name) values ('00000000-0000-0000-0000-0000000031c0', 'Cols GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000031a1', '00000000-0000-0000-0000-0000000031c0');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-0000000031d1', '00000000-0000-0000-0000-0000000031c0', 'Studio A');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-0000000031e1', '00000000-0000-0000-0000-0000000031c0', 'Pilates', 60);
insert into company_course_settings (company_id, team_teach)
values ('00000000-0000-0000-0000-0000000031c0', true);
insert into contracts (company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status, approval_status)
values
  ('00000000-0000-0000-0000-0000000031c0', '00000000-0000-0000-0000-0000000031b1',
   'freelancer', 'per_course', 40, current_date - 120, 'active', 'approved'),
  ('00000000-0000-0000-0000-0000000031c0', '00000000-0000-0000-0000-0000000031b2',
   'freelancer', 'per_course', 40, current_date - 120, 'active', 'approved'),
  ('00000000-0000-0000-0000-0000000031c0', '00000000-0000-0000-0000-0000000031b3',
   'freelancer', 'per_course', 40, current_date - 120, 'active', 'approved');

-- Kurs vom Vormonat, eingetragen für Anna (eigentlich hat Lena übernommen).
insert into course_sessions (id, studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-0000000031f1', '00000000-0000-0000-0000-0000000031d1',
        '00000000-0000-0000-0000-0000000031e1',
        date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:00',
        '00000000-0000-0000-0000-0000000031b2', 'completed');

-- Gutschriften: Lena mit Korrekturwunsch, Tom in Prüfung.
insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, net, gross, snapshot)
values
  ('00000000-0000-0000-0000-0000000031aa', '00000000-0000-0000-0000-0000000031c0',
   '00000000-0000-0000-0000-0000000031b1', date_trunc('month', current_date - interval '1 month')::date,
   'credit_note', 'GS-COLS-1', 'correction_requested', 80, 80, '{}'),
  ('00000000-0000-0000-0000-0000000031ab', '00000000-0000-0000-0000-0000000031c0',
   '00000000-0000-0000-0000-0000000031b3', date_trunc('month', current_date - interval '1 month')::date,
   'credit_note', 'GS-COLS-2', 'open', 40, 40, '{}');
insert into billing_comments (id, document_id, author_id, kind, body)
values ('00000000-0000-0000-0000-0000000031ac', '00000000-0000-0000-0000-0000000031aa',
        '00000000-0000-0000-0000-0000000031b1', 'correction_request', 'Der Kurs am 14. fehlt, ich hatte für Anna übernommen.');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ── admin_update_course_session ─────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000031c1');
select throws_ok(
  $$ select admin_update_course_session('00000000-0000-0000-0000-0000000031f1',
       '00000000-0000-0000-0000-0000000031b1', '00000000-0000-0000-0000-0000000031d1',
       '00000000-0000-0000-0000-0000000031e1',
       date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:00') $$,
  'P0001', 'not_authorized', 'Fremde Person darf den Kurs nicht bearbeiten'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000031b2');
select throws_ok(
  $$ select admin_update_course_session('00000000-0000-0000-0000-0000000031f1',
       '00000000-0000-0000-0000-0000000031b1', '00000000-0000-0000-0000-0000000031d1',
       '00000000-0000-0000-0000-0000000031e1',
       date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:00') $$,
  'P0001', 'not_authorized', 'Trainerin selbst nutzt die Admin-Funktion nicht'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000031a1');
select throws_ok(
  $$ select admin_update_course_session('00000000-0000-0000-0000-0000000031f1',
       '00000000-0000-0000-0000-0000000031b1', '00000000-0000-0000-0000-0000000031d1',
       '00000000-0000-0000-0000-0000000031e1',
       date_trunc('month', current_date - interval '1 month')::date + 13, '19:00', '18:00') $$,
  'P0001', 'invalid_time_range', 'Ende vor Beginn'
);
select throws_ok(
  $$ select admin_update_course_session('00000000-0000-0000-0000-0000000031f1',
       '00000000-0000-0000-0000-0000000031b1', '00000000-0000-0000-0000-0000000031d1',
       '00000000-0000-0000-0000-0000000031e1',
       date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:00',
       null, null, '00000000-0000-0000-0000-0000000031b1') $$,
  'P0001', 'team_teach_invalid', 'Team Teach mit derselben Person'
);
select lives_ok(
  $$ select admin_update_course_session('00000000-0000-0000-0000-0000000031f1',
       '00000000-0000-0000-0000-0000000031b1', '00000000-0000-0000-0000-0000000031d1',
       '00000000-0000-0000-0000-0000000031e1',
       date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:15',
       12, 'Übernommen für Anna') $$,
  'Admin trägt Lena statt Anna ein'
);

reset role;
select is(
  (select trainer_id::text || '|' || end_time::text || '|' || participant_count || '|' || notes
   from course_sessions where id = '00000000-0000-0000-0000-0000000031f1'),
  '00000000-0000-0000-0000-0000000031b1|19:15:00|12|Übernommen für Anna',
  'Trainerin, Ende, Teilnehmer:innen und Notiz gespeichert'
);

select pg_temp.login('00000000-0000-0000-0000-0000000031a1');
select lives_ok(
  $$ select admin_update_course_session('00000000-0000-0000-0000-0000000031f1',
       '00000000-0000-0000-0000-0000000031b1', '00000000-0000-0000-0000-0000000031d1',
       '00000000-0000-0000-0000-0000000031e1',
       date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:15',
       12, 'Übernommen für Anna', '00000000-0000-0000-0000-0000000031b2') $$,
  'Anna als Team Teach dazu'
);

reset role;
select is(
  (select count(*)::int from course_sessions
   where team_teach_of = '00000000-0000-0000-0000-0000000031f1'
     and trainer_id = '00000000-0000-0000-0000-0000000031b2' and status = 'completed'),
  1,
  'Eigener Team-Teach-Eintrag für Anna'
);
select is(
  (select status from team_teach_invites where session_id = '00000000-0000-0000-0000-0000000031f1'),
  'accepted',
  'Team-Teach-Anfrage als angenommen'
);

-- Bearbeiten über den Eintrag der zweiten Person ändert das ganze Paar; ohne Partner:in entfällt er.
select pg_temp.login('00000000-0000-0000-0000-0000000031a1');
select lives_ok(
  $$ select admin_update_course_session(
       (select id from course_sessions where team_teach_of = '00000000-0000-0000-0000-0000000031f1'),
       '00000000-0000-0000-0000-0000000031b1', '00000000-0000-0000-0000-0000000031d1',
       '00000000-0000-0000-0000-0000000031e1',
       date_trunc('month', current_date - interval '1 month')::date + 13, '18:00', '19:00',
       12, null, null) $$,
  'Team Teach wieder entfernt'
);
reset role;
select is(
  (select count(*)::int from course_sessions where team_teach_of = '00000000-0000-0000-0000-0000000031f1'),
  0,
  'Team-Teach-Eintrag gelöscht'
);
select is(
  (select end_time::text || '|' || coalesce(notes, '-') from course_sessions where id = '00000000-0000-0000-0000-0000000031f1'),
  '19:00:00|-',
  'Erster Eintrag mitgeändert'
);

-- ── admin_approve_billing_document ──────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000031b3');
select throws_ok(
  $$ select admin_approve_billing_document('00000000-0000-0000-0000-0000000031ab') $$,
  'P0001', 'not_authorized', 'Trainer gibt nicht über die Admin-Funktion frei'
);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000031a1');
select lives_ok(
  $$ select admin_approve_billing_document('00000000-0000-0000-0000-0000000031ab') $$,
  'Admin gibt Toms Gutschrift jetzt frei'
);
select throws_ok(
  $$ select admin_approve_billing_document('00000000-0000-0000-0000-0000000031ab') $$,
  'P0001', 'document_not_found_or_not_open', 'Nur offene Gutschriften'
);
reset role;
select is((select status from billing_documents where id = '00000000-0000-0000-0000-0000000031ab'), 'approved',
  'Toms Gutschrift ist freigegeben');

-- ── reject_billing_correction_request ───────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-0000000031c1');
select throws_ok(
  $$ select reject_billing_correction_request('00000000-0000-0000-0000-0000000031aa', 'nein') $$,
  'P0001', 'not_authorized', 'Fremde Person darf nicht ablehnen'
);
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000031a1');
select lives_ok(
  $$ select reject_billing_correction_request('00000000-0000-0000-0000-0000000031aa',
       '  Laut Liste hat Anna gegeben.  ') $$,
  'Admin lehnt den Korrekturwunsch mit Kommentar ab'
);
select throws_ok(
  $$ select reject_billing_correction_request('00000000-0000-0000-0000-0000000031aa', null) $$,
  'P0001', 'document_not_correction_requested', 'Kein zweites Ablehnen'
);
reset role;
select is((select status from billing_documents where id = '00000000-0000-0000-0000-0000000031aa'), 'approved',
  'Gutschrift unverändert freigegeben');
select isnt((select resolved_at from billing_comments where id = '00000000-0000-0000-0000-0000000031ac'), null,
  'Korrekturwunsch als erledigt markiert');
select is(
  (select message from billing_notifications
   where document_id = '00000000-0000-0000-0000-0000000031aa'
     and kind = 'correction_rejected'
     and recipient_id = '00000000-0000-0000-0000-0000000031b1'),
  'Laut Liste hat Anna gegeben.',
  'Mail an Lena mit Kommentar in der Outbox'
);

select * from finish();
rollback;
