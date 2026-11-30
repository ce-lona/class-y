-- pgTAP-Test für interne Notizen im Support-Posteingang und die Absender-Firma
-- (Migration 20261201012000). Ausführbar mit `supabase test db`; wird zurückgerollt.
begin;
select plan(12);

delete from support_messages;

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-00000000e001', 'pa@notes.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000e0a1', 'admin@notes.test', 'authenticated', 'authenticated');

insert into platform_admins (user_id) values ('00000000-0000-0000-0000-00000000e001');
update profiles set full_name = 'Paula Plattform' where id = '00000000-0000-0000-0000-00000000e001';

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000ec01', 'Zebra Studio'),
  ('00000000-0000-0000-0000-00000000ec02', 'Alpha Yoga');
insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000ec01'),
  ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000ec02');

insert into support_messages (id, sender_id, topic, message, role, mail_status)
values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000e0a1', 'problem', 'PDF leer', 'admin', 'sent'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000e001', 'other', 'Test', 'platform', 'failed');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- Rechte
-- ─────────────────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000e0a1');
select throws_ok(
  $$ select add_support_message_note('00000000-0000-0000-0000-0000000000b1', 'x') $$,
  'not_authorized', 'Company-Admin kann keine Notiz anlegen'
);
select throws_ok(
  $$ select * from support_message_notes('00000000-0000-0000-0000-0000000000b1') $$,
  'not_authorized', 'Company-Admin kann keine Notizen lesen'
);
select is((select count(*)::int from support_message_notes), 0, 'Tabelle ist für Nicht-Plattform-Admins leer');
select throws_ok(
  $$ insert into support_message_notes (message_id, body) values ('00000000-0000-0000-0000-0000000000b1', 'x') $$,
  '42501', null, 'Direktes Anlegen ist gesperrt'
);
reset role;

-- ─────────────────────────────────────────────────────────────────
-- Notizen
-- ─────────────────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000e001');
select throws_ok(
  $$ select add_support_message_note('00000000-0000-0000-0000-0000000000b1', '   ') $$,
  'note_required', 'Leere Notiz wird abgelehnt'
);
select throws_ok(
  $$ select add_support_message_note('00000000-0000-0000-0000-0000000000ff', 'x') $$,
  'not_found', 'Unbekannte Nachricht wird gemeldet'
);
select lives_ok(
  $$ select add_support_message_note('00000000-0000-0000-0000-0000000000b1', '  Geprüft, Ticket angelegt  ') $$,
  'Plattform-Admin legt Notiz an'
);
select is(
  (select row(body, author_id, author_name)::text from support_message_notes('00000000-0000-0000-0000-0000000000b1')),
  row('Geprüft, Ticket angelegt', '00000000-0000-0000-0000-00000000e001'::uuid, 'Paula Plattform')::text,
  'Notiz ohne Leerzeichen, mit Autor:in'
);

-- ─────────────────────────────────────────────────────────────────
-- Posteingang: Firma, Notizen, beantwortet von
-- ─────────────────────────────────────────────────────────────────
select set_support_message_answered('00000000-0000-0000-0000-0000000000b1', true);
select is(
  (select row(company_name, company_count, note_count)::text from support_inbox('all')
   where id = '00000000-0000-0000-0000-0000000000b1'),
  row('Alpha Yoga', 2, 1)::text,
  'Erste Firma nach Name, Anzahl der Firmen und Notizen'
);
select is(
  (select company_id from support_inbox('all') where id = '00000000-0000-0000-0000-0000000000b1'),
  '00000000-0000-0000-0000-00000000ec02'::uuid,
  'Firmen-ID passt zum Namen'
);
select is(
  (select answered_by_name from support_inbox('all') where id = '00000000-0000-0000-0000-0000000000b1'),
  'Paula Plattform',
  'Wer als beantwortet markiert hat'
);
select is(
  (select row(company_id, company_count)::text from support_inbox('all')
   where id = '00000000-0000-0000-0000-0000000000b2'),
  row(null::uuid, 0)::text,
  'Ohne Firma: leer und 0'
);
reset role;

select * from finish();
rollback;
