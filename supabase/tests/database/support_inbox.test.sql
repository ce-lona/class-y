-- pgTAP-Test für den Support-Posteingang (Migration 20261130190000): beantwortet markieren,
-- Seiten, Filter, Suche und Zahlen. Ausführbar mit `supabase test db`; wird zurückgerollt.
begin;
select plan(16);

delete from support_recipients;
delete from support_messages;

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-00000000f001', 'pa@inbox.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000f0a1', 'admin@inbox.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000f0c1', 'trainer@inbox.test', 'authenticated', 'authenticated');

insert into platform_admins (user_id) values ('00000000-0000-0000-0000-00000000f001');
update profiles set full_name = 'Tilda Trainer' where id = '00000000-0000-0000-0000-00000000f0c1';

-- Fünf Nachrichten mit festen Zeitpunkten: neueste zuerst m5 … m1.
insert into support_messages (id, sender_id, topic, message, role, mail_status, created_at)
values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000f0c1', 'question', 'Wie trage ich Kurse ein?', 'trainer', 'sent',           now() - interval '5 hours'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000f0c1', 'problem',  'Gutschrift fehlt',         'trainer', 'failed',         now() - interval '4 hours'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-00000000f0a1', 'idea',     'Export als Excel',         'admin',   'sent',           now() - interval '3 hours'),
  ('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-00000000f0a1', 'problem',  'Login klappt nicht',       'admin',   'not_configured', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-00000000f0a1', 'question', 'Rechnungsnummer ändern?',  'admin',   'pending',        now() - interval '1 hour');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- Rechte
-- ─────────────────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000f0a1');
select throws_ok(
  $$ select set_support_message_answered('00000000-0000-0000-0000-0000000000a1', true) $$,
  'not_authorized', 'Company-Admin kann nichts als beantwortet markieren'
);
select throws_ok($$ select * from support_inbox() $$, 'not_authorized', 'Posteingang nur für Plattform-Admins');
select throws_ok($$ select support_inbox_counts() $$, 'not_authorized', 'Zahlen nur für Plattform-Admins');
select throws_ok(
  $$ update support_messages set answered_at = now() where id = '00000000-0000-0000-0000-0000000000a3' $$,
  '42501', null, 'Direktes Ändern von support_messages ist gesperrt'
);
reset role;

-- ─────────────────────────────────────────────────────────────────
-- Beantwortet markieren
-- ─────────────────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000f001');
select lives_ok(
  $$ select set_support_message_answered('00000000-0000-0000-0000-0000000000a1', true) $$,
  'Plattform-Admin markiert als beantwortet'
);
select is(
  (select answered_by from support_messages where id = '00000000-0000-0000-0000-0000000000a1'),
  '00000000-0000-0000-0000-00000000f001'::uuid,
  'Wer beantwortet hat, wird gespeichert'
);
select throws_ok(
  $$ select set_support_message_answered('00000000-0000-0000-0000-0000000000ff', true) $$,
  'not_found', 'Unbekannte Nachricht wird gemeldet'
);

-- ─────────────────────────────────────────────────────────────────
-- Posteingang
-- ─────────────────────────────────────────────────────────────────
select is(
  (select array_agg(message) from support_inbox('open')),
  array['Rechnungsnummer ändern?', 'Login klappt nicht', 'Export als Excel', 'Gutschrift fehlt'],
  'Offen: neueste zuerst, beantwortete fehlen'
);
select is(
  (select array_agg(message) from support_inbox('answered')),
  array['Wie trage ich Kurse ein?'],
  'Beantwortet: nur die markierte Nachricht'
);
select is(
  (select array_agg(message) from support_inbox('open', 'all', null, 2, 2)),
  array['Export als Excel', 'Gutschrift fehlt'],
  'Seiten mit limit und offset'
);
select is(
  (select array_agg(message) from support_inbox('all', 'undelivered')),
  array['Login klappt nicht', 'Gutschrift fehlt'],
  'Filter „nicht zugestellt“: failed und not_configured'
);
select is(
  (select array_agg(sender_name) from support_inbox('all', 'all', 'tilda')),
  array['Tilda Trainer', 'Tilda Trainer'],
  'Suche findet den Namen der Absender:in'
);
select is(
  (select array_agg(sender_email) from support_inbox('all', 'problem', 'login')),
  array['admin@inbox.test'],
  'Thema und Suche im Text zusammen'
);
select is(
  support_inbox_counts('open'),
  jsonb_build_object('open', 4, 'answered', 1, 'all', 4, 'undelivered', 2, 'question', 1,
                     'problem', 2, 'idea', 1, 'other', 0, 'undelivered_open', 2),
  'Zahlen für die Filter'
);

select lives_ok(
  $$ select set_support_message_answered('00000000-0000-0000-0000-0000000000a1', false) $$,
  'Beantwortet zurücknehmen'
);
select is(
  (select row(answered_at, answered_by)::text from support_messages where id = '00000000-0000-0000-0000-0000000000a1'),
  row(null::timestamptz, null::uuid)::text,
  'Zurückgenommen: Zeitpunkt und Person sind leer'
);
reset role;

select * from finish();
rollback;
