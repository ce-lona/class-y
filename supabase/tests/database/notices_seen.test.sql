-- pgTAP-Test für einmalige Hinweise (Migration 20261204020000_notices_seen).
-- Ausführbar mit `supabase test db`; läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(7);

select ok(
  not has_function_privilege('anon', 'public.mark_notice_seen(text)', 'execute'),
  'anon darf keine Hinweise abhaken'
);
select ok(
  has_function_privilege('authenticated', 'public.mark_notice_seen(text)', 'execute'),
  'angemeldete Personen dürfen Hinweise abhaken'
);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000009a1', 'a@notices.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'b@notices.test', 'authenticated', 'authenticated');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

select is(
  (select notices_seen from profiles where id = '00000000-0000-0000-0000-0000000009a1'),
  '{}'::text[],
  'neue Profile haben noch keine Hinweise gesehen'
);

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select mark_notice_seen('referral-bonus-2026');
select mark_notice_seen('referral-bonus-2026');
reset role;

select is(
  (select notices_seen from profiles where id = '00000000-0000-0000-0000-0000000009a1'),
  array['referral-bonus-2026']::text[],
  'Hinweis wird einmal vermerkt, auch bei doppeltem Klick'
);
select is(
  (select notices_seen from profiles where id = '00000000-0000-0000-0000-0000000009b1'),
  '{}'::text[],
  'andere Personen bleiben unberührt'
);

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select throws_ok(
  $$ select mark_notice_seen('Böse Eingabe; drop table x') $$,
  'invalid_notice_key',
  'ungültige Schlüssel werden abgelehnt'
);
reset role;

select set_config('request.jwt.claims', '', true);
set local role authenticated;
select throws_ok(
  $$ select mark_notice_seen('referral-bonus-2026') $$,
  'not_authorized',
  'ohne Anmeldung nicht möglich'
);
reset role;

select * from finish();
rollback;
