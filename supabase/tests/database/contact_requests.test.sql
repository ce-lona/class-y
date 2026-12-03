-- pgTAP-Test für das Rate-Limit des Kontaktformulars (Migration 20261204010000).
-- Ausführbar mit `supabase test db`; läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(10);

select ok(
  not has_function_privilege('anon', 'public.contact_request_allowed(text, text)', 'execute'),
  'anon darf das Rate-Limit nicht direkt aufrufen'
);
select ok(
  not has_function_privilege('authenticated', 'public.contact_request_allowed(text, text)', 'execute'),
  'authenticated darf das Rate-Limit nicht direkt aufrufen'
);
select ok(
  has_function_privilege('service_role', 'public.contact_request_allowed(text, text)', 'execute'),
  'service_role (Edge Function) darf das Rate-Limit aufrufen'
);
select ok(
  not has_table_privilege('anon', 'public.contact_request_log', 'select'),
  'anon kann das Protokoll nicht lesen'
);
select ok(
  not has_table_privilege('authenticated', 'public.contact_request_log', 'insert'),
  'authenticated kann nichts ins Protokoll schreiben'
);

-- Drei Anfragen derselben E-Mail pro Stunde, die vierte wird abgelehnt (auch von anderer IP).
select ok(
  contact_request_allowed('ip-aaaaaaaaaaaaaaaaaa', 'mail-xxxxxxxxxxxxxxxx')
  and contact_request_allowed('ip-aaaaaaaaaaaaaaaaaa', 'mail-xxxxxxxxxxxxxxxx')
  and contact_request_allowed('ip-bbbbbbbbbbbbbbbbbb', 'mail-xxxxxxxxxxxxxxxx'),
  'drei Anfragen je E-Mail-Adresse und Stunde sind erlaubt'
);
select ok(
  not contact_request_allowed('ip-cccccccccccccccccc', 'mail-xxxxxxxxxxxxxxxx'),
  'die vierte Anfrage derselben E-Mail-Adresse wird abgelehnt'
);

-- Fünf Anfragen je IP und Stunde, die sechste wird abgelehnt.
select ok(
  contact_request_allowed('ip-dddddddddddddddddd', 'mail-1111111111111111')
  and contact_request_allowed('ip-dddddddddddddddddd', 'mail-2222222222222222')
  and contact_request_allowed('ip-dddddddddddddddddd', 'mail-3333333333333333')
  and contact_request_allowed('ip-dddddddddddddddddd', 'mail-4444444444444444')
  and contact_request_allowed('ip-dddddddddddddddddd', 'mail-5555555555555555')
  and not contact_request_allowed('ip-dddddddddddddddddd', 'mail-6666666666666666'),
  'höchstens fünf Anfragen je IP und Stunde'
);

-- Alte Einträge werden beim nächsten Aufruf gelöscht.
insert into contact_request_log (ip_hash, email_hash, created_at)
values ('ip-eeeeeeeeeeeeeeeeee', 'mail-7777777777777777', now() - interval '25 hours');
select ok(
  contact_request_allowed('ip-ffffffffffffffffff', 'mail-8888888888888888'),
  'neue Anfrage erlaubt'
);
select is(
  (select count(*) from contact_request_log where created_at < now() - interval '24 hours'),
  0::bigint,
  'Einträge älter als 24 Stunden werden gelöscht'
);

select * from finish();
rollback;
