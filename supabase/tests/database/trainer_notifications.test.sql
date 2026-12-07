-- pgTAP-Test für Benachrichtigungen Stufe 1 (Migration 20261207130000_trainer_notifications).
begin;
select plan(43);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000009a1', 'admin@notify.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'sabine@notify.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b2', 'marco@notify.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b3', 'lena@notify.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b4', 'nord@notify.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b5', 'yoga@notify.test', 'authenticated', 'authenticated');

insert into companies (id, name) values ('00000000-0000-0000-0000-00000000a901', 'Notify GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000a901');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000b901', '00000000-0000-0000-0000-00000000a901', 'Süd'),
  ('00000000-0000-0000-0000-00000000b902', '00000000-0000-0000-0000-00000000a901', 'Nord');
insert into course_types (id, company_id, name, default_duration_min) values
  ('00000000-0000-0000-0000-00000000c901', '00000000-0000-0000-0000-00000000a901', 'Pilates', 60),
  ('00000000-0000-0000-0000-00000000c902', '00000000-0000-0000-0000-00000000a901', 'Yoga', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create temp table tmp_ids (k text primary key, id uuid);
grant all on tmp_ids to authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
insert into tmp_ids select 'c1', offer_contract('00000000-0000-0000-0000-00000000a901', 'sabine@notify.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids select 'c2', offer_contract('00000000-0000-0000-0000-00000000a901', 'marco@notify.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids select 'c3', offer_contract('00000000-0000-0000-0000-00000000a901', 'lena@notify.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids select 'c4', offer_contract('00000000-0000-0000-0000-00000000a901', 'nord@notify.test', 'freelancer', 'per_course', 40, current_date - 10, null,
  array['00000000-0000-0000-0000-00000000b902']::uuid[]);
insert into tmp_ids select 'c5', offer_contract('00000000-0000-0000-0000-00000000a901', 'yoga@notify.test', 'freelancer', 'per_course', 40, current_date - 10, null);
reset role;

do $$
declare v_k text; v_u uuid;
begin
  for v_k, v_u in values ('c1', '00000000-0000-0000-0000-0000000009b1'::uuid), ('c2', '00000000-0000-0000-0000-0000000009b2'::uuid),
                      ('c3', '00000000-0000-0000-0000-0000000009b3'::uuid), ('c4', '00000000-0000-0000-0000-0000000009b4'::uuid),
                      ('c5', '00000000-0000-0000-0000-0000000009b5'::uuid)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
    perform accept_contract((select id from tmp_ids where tmp_ids.k = v_k));
  end loop;
end $$;

-- Yoga-Person darf laut Vereinbarung nur Yoga
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select set_contract_course_types((select id from tmp_ids where k = 'c5'), array['00000000-0000-0000-0000-00000000c902']::uuid[], '{}');
insert into tmp_ids
select 'plan', publish_course_plan(
  '00000000-0000-0000-0000-00000000b901',
  current_date - 7,
  jsonb_build_array(jsonb_build_object(
    'weekday', extract(isodow from current_date + 2)::int,
    'start_time', '18:00', 'end_time', '19:00',
    'course_type_id', '00000000-0000-0000-0000-00000000c901',
    'trainer_id', '00000000-0000-0000-0000-0000000009b1'))
);
insert into tmp_ids
select 'slot', id from course_plan_slots where course_plan_id = (select id from tmp_ids where k = 'plan') limit 1;
reset role;

-- ── Einstellungen ──
select pg_temp.login('00000000-0000-0000-0000-0000000009b2');
select ok((select sub_direct_push and sub_direct_mail and sub_open_push and not sub_open_mail and quiet_enabled
           from get_my_notification_settings()), 'Ohne Zeile gelten die Standardwerte');
select lives_ok($$ select save_my_notification_settings('{"sub_open_mail": true, "quiet_enabled": false}') $$,
  'Einstellungen speichern');
select ok((select sub_open_mail and not quiet_enabled and sub_direct_push from get_my_notification_settings()),
  'Nur genannte Schlüssel ändern sich');
select throws_ok($$ select save_my_notification_settings('{"quiet_from": "25:00"}') $$,
  'invalid_quiet_time', 'Ungültige Ruhezeit wird abgelehnt');
reset role;

-- ── Ruhezeit ──
select is(notification_quiet_until('22:00', '07:00', '2026-12-07 23:30 Europe/Berlin'::timestamptz),
  '2026-12-08 07:00 Europe/Berlin'::timestamptz, 'Abends in der Ruhezeit: bis morgen 07:00');
select is(notification_quiet_until('22:00', '07:00', '2026-12-08 05:00 Europe/Berlin'::timestamptz),
  '2026-12-08 07:00 Europe/Berlin'::timestamptz, 'Früh in der Ruhezeit: bis 07:00');
select is(notification_quiet_until('22:00', '07:00', '2026-12-08 12:00 Europe/Berlin'::timestamptz),
  '2026-12-08 12:00 Europe/Berlin'::timestamptz, 'Außerhalb der Ruhezeit sofort');

-- ── Filter ──
select pg_temp.login('00000000-0000-0000-0000-0000000009b3');
select throws_ok($$ select save_my_open_sub_filter('{"availability": [{"days": [9]}]}') $$,
  'invalid_time_rows', 'Ungültiger Wochentag wird abgelehnt');
-- Lena kann nie an diesem Wochentag ab 17 Uhr (Blocker)
select lives_ok(format($$ select save_my_open_sub_filter('{"blockers": [{"days": [%s], "from": "17:00", "to": null}]}') $$,
  extract(isodow from current_date + 2)::int), 'Filter mit „kann nicht“ speichern');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009b2');
-- Marco: nur abends ab 18 (passt)
select lives_ok($$ select save_my_open_sub_filter('{"availability": [{"days": [1,2,3,4,5,6,7], "from": "18:00", "to": ""}]}') $$,
  'Leere Uhrzeit (wie aus der App) gilt als „bis Tagesende“');
select lives_ok($$ select save_my_open_sub_filter('{"availability": [{"days": [1,2,3,4,5,6,7], "from": "18:00"}]}') $$,
  'Filter mit „kann“ speichern');
reset role;

insert into push_subscriptions (user_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-0000000009b2', 'https://push.example/marco', 'k', 'a');

-- ── Ausschreibung ──
select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
insert into tmp_ids select 'open', open_substitution((select id from tmp_ids where k = 'slot'), current_date + 2, 'Bin krank');
reset role;

select is((select count(*)::int from app_notifications where ref_id = (select id from tmp_ids where k = 'open') and event = 'sub_open'
           and user_id = '00000000-0000-0000-0000-0000000009b2'), 1, 'Passender Filter: Marco bekommt die Ausschreibung');
select is((select count(*)::int from app_notifications where ref_id = (select id from tmp_ids where k = 'open')
           and user_id = '00000000-0000-0000-0000-0000000009b3'), 0, '„Kann nicht“ gewinnt: Lena bekommt nichts');
select is((select count(*)::int from app_notifications where ref_id = (select id from tmp_ids where k = 'open')
           and user_id = '00000000-0000-0000-0000-0000000009b4'), 0, 'Nicht für das Studio freigegeben: nichts');
select is((select count(*)::int from app_notifications where ref_id = (select id from tmp_ids where k = 'open')
           and user_id = '00000000-0000-0000-0000-0000000009b5'), 0, 'Format nicht in der Vereinbarung: nie');
select is((select count(*)::int from app_notifications where ref_id = (select id from tmp_ids where k = 'open')
           and user_id = '00000000-0000-0000-0000-0000000009b1'), 0, 'Wer ausschreibt, bekommt nichts');
select is((select array_agg(o.channel order by o.channel) from notification_outbox o
           join app_notifications n on n.id = o.notification_id
           where n.ref_id = (select id from tmp_ids where k = 'open') and n.user_id = '00000000-0000-0000-0000-0000000009b2'),
  array['mail', 'push'], 'Marco: Push (Gerät vorhanden) und Mail (eingeschaltet)');
select ok((select o.send_after <= now() from notification_outbox o join app_notifications n on n.id = o.notification_id
           where n.user_id = '00000000-0000-0000-0000-0000000009b2' and o.channel = 'push'),
  'Ruhezeit aus: Push sofort fällig');

-- Liste „Passend/Alle“
select pg_temp.login('00000000-0000-0000-0000-0000000009b3');
select is((select matches from get_open_substitutions() where id = (select id from tmp_ids where k = 'open')), false,
  'Lena sieht die Ausschreibung hinter „weitere“, nicht als passend');
select is((select reason from get_open_substitutions() where id = (select id from tmp_ids where k = 'open')), 'blocked',
  'Mit Grund: Zeit unter „kann nicht“');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009b5');
select is((select count(*)::int from get_open_substitutions() where id = (select id from tmp_ids where k = 'open')), 0,
  'Format nicht in der Vereinbarung: gar nicht in der Liste');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000009b2');
select is((select matches from get_open_substitutions() where id = (select id from tmp_ids where k = 'open')), true,
  'Marco sieht sie als passend');
select ok((select reason is null from get_open_substitutions() where id = (select id from tmp_ids where k = 'open')),
  'Passend: kein Grund');
select is((select count(*)::int from get_my_notifications() where event = 'sub_open' and done_at is null), 1,
  'Glocke zeigt die Ausschreibung');
select lives_ok($$ select mark_my_notifications_read(null) $$, 'Alle gelesen');
select is((select count(*)::int from get_my_notifications() where read_at is null), 0, 'Nichts mehr ungelesen');

-- Versand aus: nichts fällig
reset role;
select is((select count(*)::int from get_pending_notifications(50)), 0, 'Versand ist aus: nichts wird geliefert');
update notification_delivery set push_enabled = true;
select is((select count(*)::int from get_pending_notifications(50) where channel = 'push'), 1,
  'Mit eingeschaltetem Push wird die fällige Nachricht geliefert');
update notification_delivery set push_enabled = false;

-- Übernehmen: andere Hinweise erledigt, Ausschreibende bekommt Bescheid
select pg_temp.login('00000000-0000-0000-0000-0000000009b2');
select take_open_substitution((select id from tmp_ids where k = 'open'));
reset role;
select is((select count(*)::int from app_notifications where user_id = '00000000-0000-0000-0000-0000000009b1'
           and event = 'sub_open_taken'), 1, 'Ausschreibende erfährt, wer übernommen hat');
select ok((select coalesce(data ->> 'person', '') <> '' from app_notifications where user_id = '00000000-0000-0000-0000-0000000009b1'
           and event = 'sub_open_taken'), 'Mit Namen der Vertretung');
select is((select count(*)::int from notification_outbox o join app_notifications n on n.id = o.notification_id
           where n.ref_id = (select id from tmp_ids where k = 'open') and n.event = 'sub_open' and o.sent_at is null), 0,
  'Offene Push/Mails zur vergebenen Ausschreibung entfallen');

-- ── Direkte Anfrage ──
select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
insert into tmp_ids select 'req', request_substitution((select id from tmp_ids where k = 'slot'), current_date + 9,
  '00000000-0000-0000-0000-0000000009b3', null);
reset role;
select is((select count(*)::int from app_notifications where user_id = '00000000-0000-0000-0000-0000000009b3'
           and event = 'sub_request'), 1, 'Angefragte Person bekommt die Anfrage (Filter gilt nicht)');
select pg_temp.login('00000000-0000-0000-0000-0000000009b3');
select respond_substitution((select id from tmp_ids where k = 'req'), 'declined');
reset role;
select is((select count(*)::int from app_notifications where user_id = '00000000-0000-0000-0000-0000000009b1'
           and event = 'sub_declined'), 1, 'Anfragende erfährt die Absage');
select ok((select done_at is not null from app_notifications where user_id = '00000000-0000-0000-0000-0000000009b3'
           and event = 'sub_request'), 'Beantwortete Anfrage ist erledigt');

-- ── Rechte ──
select ok(not has_function_privilege('authenticated', 'get_pending_notifications(integer)', 'execute'),
  'Versand-Funktion ist nur für service_role');
select ok(not has_function_privilege('authenticated', 'notify_user(uuid, uuid, text, text, text, uuid, jsonb, text)', 'execute'),
  'notify_user ist intern');
select ok((select not (push_enabled or mail_enabled) from notification_delivery),
  'Versand-Schalter stehen auf aus');

select pg_temp.login('00000000-0000-0000-0000-0000000009b2');
select is(get_notification_delivery_live(), false, 'App sieht: Versand ist noch aus (kein Assistent von selbst)');
reset role;

-- ── Fail-safe: Fehler beim Benachrichtigen verhindern nie die eigentliche Aktion ──
create or replace function notify_user(p_user_id uuid, p_company_id uuid, p_category text, p_event text,
  p_ref_type text, p_ref_id uuid, p_data jsonb, p_url text)
returns uuid language plpgsql as $$ begin raise exception 'notify kaputt (Test)'; end; $$;

select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
select lives_ok($$ insert into tmp_ids select 'req2', request_substitution((select id from tmp_ids where k = 'slot'),
  current_date + 16, '00000000-0000-0000-0000-0000000009b2', null) $$, 'Anfrage klappt trotz kaputtem notify_user');
select lives_ok($$ insert into tmp_ids select 'open2', open_substitution((select id from tmp_ids where k = 'slot'),
  current_date + 23, 'Test') $$, 'Ausschreibung klappt trotz kaputtem notify_user');
reset role;
select is((select count(*)::int from substitute_assignments
           where id in (select id from tmp_ids where k in ('req2', 'open2'))), 2, 'Beide Vertretungen sind gespeichert');
select lives_ok($$ insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, net, gross, snapshot)
  values ('00000000-0000-0000-0000-00000000d901', '00000000-0000-0000-0000-00000000a901',
          '00000000-0000-0000-0000-0000000009b2', date_trunc('month', current_date - interval '1 month')::date,
          'credit_note', 'GS-NOTIFY-1', 'open', 40, 40, '{}') $$, 'Beleg wird trotz kaputtem notify_user angelegt');
select is((select count(*)::int from billing_documents where id = '00000000-0000-0000-0000-00000000d901'), 1,
  'Beleg ist gespeichert');

select * from finish();
rollback;
