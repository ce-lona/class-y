-- pgTAP-Test für Benachrichtigungen Stufe 2: Empfänger-Auswahl beim Ausschreiben und Kurzlinks
-- (Migration 20261207150000_open_sub_audience).
begin;
select plan(31);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-000000000ea1', 'admin@audience.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000ea2', 'koord@audience.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000eb1', 'sabine@audience.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000eb2', 'marco@audience.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000eb3', 'yoga@audience.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000eb4', 'nord@audience.test', 'authenticated', 'authenticated');

insert into companies (id, name) values ('00000000-0000-0000-0000-00000000ae01', 'Audience GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-000000000ea1', '00000000-0000-0000-0000-00000000ae01');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-00000000ae01', 'Süd'),
  ('00000000-0000-0000-0000-00000000be02', '00000000-0000-0000-0000-00000000ae01', 'Nord');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-000000000ea2', '00000000-0000-0000-0000-00000000be01');
insert into course_types (id, company_id, name, default_duration_min) values
  ('00000000-0000-0000-0000-00000000ce01', '00000000-0000-0000-0000-00000000ae01', 'Pilates', 60),
  ('00000000-0000-0000-0000-00000000ce02', '00000000-0000-0000-0000-00000000ae01', 'Yoga', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create temp table tmp_ids (k text primary key, id uuid, code text);
grant all on tmp_ids to authenticated;

select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
insert into tmp_ids (k, id) select 'c1', offer_contract('00000000-0000-0000-0000-00000000ae01', 'sabine@audience.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids (k, id) select 'c2', offer_contract('00000000-0000-0000-0000-00000000ae01', 'marco@audience.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids (k, id) select 'c3', offer_contract('00000000-0000-0000-0000-00000000ae01', 'yoga@audience.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids (k, id) select 'c4', offer_contract('00000000-0000-0000-0000-00000000ae01', 'nord@audience.test', 'freelancer', 'per_course', 40, current_date - 10, null,
  array['00000000-0000-0000-0000-00000000be02']::uuid[]);
reset role;

do $$
declare v_k text; v_u uuid;
begin
  for v_k, v_u in values ('c1', '00000000-0000-0000-0000-000000000eb1'::uuid), ('c2', '00000000-0000-0000-0000-000000000eb2'::uuid),
                      ('c3', '00000000-0000-0000-0000-000000000eb3'::uuid), ('c4', '00000000-0000-0000-0000-000000000eb4'::uuid)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
    perform accept_contract((select id from tmp_ids where tmp_ids.k = v_k));
  end loop;
end $$;

-- Yoga-Person darf laut Vereinbarung nur Yoga; Kurs ist Pilates bei Sabine in Süd.
select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
select set_contract_course_types((select id from tmp_ids where k = 'c3'), array['00000000-0000-0000-0000-00000000ce02']::uuid[], '{}');
insert into tmp_ids (k, id)
select 'plan', publish_course_plan(
  '00000000-0000-0000-0000-00000000be01',
  current_date - 7,
  jsonb_build_array(jsonb_build_object(
    'weekday', extract(isodow from current_date + 2)::int,
    'start_time', '18:00', 'end_time', '19:00',
    'course_type_id', '00000000-0000-0000-0000-00000000ce01',
    'trainer_id', '00000000-0000-0000-0000-000000000eb1'))
);
insert into tmp_ids (k, id)
select 'slot', id from course_plan_slots where course_plan_id = (select id from tmp_ids where k = 'plan') limit 1;
reset role;

-- Marco kann an diesem Wochentag nie.
select pg_temp.login('00000000-0000-0000-0000-000000000eb2');
select save_my_open_sub_filter(format('{"blockers": [{"days": [%s]}]}', extract(isodow from current_date + 2)::int)::jsonb);
reset role;
insert into push_subscriptions (user_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-000000000eb3', 'https://push.example/yoga', 'k', 'a');

-- ── Rechte ──
select pg_temp.login('00000000-0000-0000-0000-000000000eb1');
select throws_ok($$ select open_substitution((select id from tmp_ids where k = 'slot'), current_date + 2, null, null, 'studio') $$,
  'not_authorized', 'Trainer:innen können nur „Alle, deren Filter passt“');
select throws_ok($$ select * from preview_open_sub_audience((select id from tmp_ids where k = 'slot'), current_date + 2) $$,
  'not_authorized', 'Vorschau nur für Admins/Koordination');
reset role;

-- ── Vorschau ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
create temp table tmp_prev as
select * from preview_open_sub_audience((select id from tmp_ids where k = 'slot'), current_date + 2);
reset role;
select is((select count(*)::int from tmp_prev where user_id = '00000000-0000-0000-0000-000000000eb1'), 0,
  'Vorschau ohne die eingeteilte Person');
select is((select count(*)::int from tmp_prev where user_id = '00000000-0000-0000-0000-000000000ea1'), 0,
  'Vorschau ohne die ausschreibende Person');
select is((select count(*)::int from tmp_prev where user_id = '00000000-0000-0000-0000-000000000eb4'), 0,
  'Nicht fürs Studio freigegeben: nicht in der Vorschau');
select ok((select is_trainer and not filter_match from tmp_prev where user_id = '00000000-0000-0000-0000-000000000eb2'),
  'Marco: Trainer, Filter passt nicht');
select ok((select is_trainer and not filter_match and push from tmp_prev where user_id = '00000000-0000-0000-0000-000000000eb3'),
  'Yoga: Trainerin, Format nicht in der Vereinbarung, Push-Gerät vorhanden');
select ok((select is_manager and not is_trainer from tmp_prev where user_id = '00000000-0000-0000-0000-000000000ea2'),
  'Kurskoordination ist als Verwaltung dabei');

-- ── Ausgewählte Personen ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
select throws_ok($$ select open_substitution((select id from tmp_ids where k = 'slot'), current_date + 2, null, null, 'selected', '{}') $$,
  'recipients_required', 'Ohne Auswahl nicht möglich');
select throws_ok($$ select open_substitution((select id from tmp_ids where k = 'slot'), current_date + 2, null, null, 'selected',
  array['00000000-0000-0000-0000-000000000eb4']::uuid[]) $$,
  'invalid_recipient', 'Nur Personen mit Vereinbarung für das Studio');
select throws_ok($$ select open_substitution((select id from tmp_ids where k = 'slot'), current_date + 2, null, null, 'alle') $$,
  'invalid_audience', 'Unbekannte Option wird abgelehnt');
insert into tmp_ids (k, id) select 'sel', open_substitution((select id from tmp_ids where k = 'slot'), current_date + 2, 'Bitte', null,
  'selected', array['00000000-0000-0000-0000-000000000eb3']::uuid[]);
reset role;
select is((select open_audience from substitute_assignments where id = (select id from tmp_ids where k = 'sel')), 'selected',
  'Auswahl wird gespeichert');
select is((select count(*)::int from app_notifications where ref_id = (select id from tmp_ids where k = 'sel')
           and user_id = '00000000-0000-0000-0000-000000000eb3'), 1,
  'Ausgewählt: Yoga bekommt Bescheid, obwohl das Format nicht in der Vereinbarung ist');
select is((select count(*)::int from notification_outbox o join app_notifications n on n.id = o.notification_id
           where n.ref_id = (select id from tmp_ids where k = 'sel') and n.user_id = '00000000-0000-0000-0000-000000000eb3'
           and o.channel = 'push'), 1, 'Kanäle laut eigener Einstellung (Push)');
select is((select count(*)::int from app_notifications where ref_id = (select id from tmp_ids where k = 'sel')
           and user_id <> '00000000-0000-0000-0000-000000000eb3'), 0, 'Sonst niemand');
select pg_temp.login('00000000-0000-0000-0000-000000000eb3');
select ok((select matches from get_open_substitutions() where id = (select id from tmp_ids where k = 'sel')),
  'Yoga sieht die Ausschreibung in der Liste (Filter gilt nicht)');
reset role;

-- ── Rundfrage an alle im Studio ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
insert into tmp_ids (k, id) select 'studio', open_substitution((select id from tmp_ids where k = 'slot'), current_date + 9, null, null, 'studio');
reset role;
select is((select array_agg(user_id order by user_id) from app_notifications where ref_id = (select id from tmp_ids where k = 'studio')),
  array['00000000-0000-0000-0000-000000000ea2', '00000000-0000-0000-0000-000000000eb2', '00000000-0000-0000-0000-000000000eb3']::uuid[],
  'Rundfrage: Koordination, Marco (trotz Filter) und Yoga (trotz Format); nicht Nord, nicht die Ausschreibenden');
select is((select url from app_notifications where ref_id = (select id from tmp_ids where k = 'studio')
           and user_id = '00000000-0000-0000-0000-000000000ea2'), '/overview', 'Koordination ohne Vereinbarung landet in der Übersicht');
select is((select data ->> 'audience' from app_notifications where ref_id = (select id from tmp_ids where k = 'studio')
           and user_id = '00000000-0000-0000-0000-000000000eb2'), 'studio', 'Hinweis weiß, dass es eine Rundfrage ist');
select pg_temp.login('00000000-0000-0000-0000-000000000eb3');
select is((select audience from get_open_substitutions() where id = (select id from tmp_ids where k = 'studio')), 'studio',
  'Yoga sieht die Rundfrage mit Kennzeichen');
reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000eb2');
select ok((select matches from get_open_substitutions() where id = (select id from tmp_ids where k = 'studio')),
  'Marco sieht die Rundfrage als passend');
reset role;

-- ── Niemanden aktiv ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
insert into tmp_ids (k, id) select 'none', open_substitution((select id from tmp_ids where k = 'slot'), current_date + 16, null, null, 'none');
reset role;
select is((select count(*)::int from app_notifications where ref_id = (select id from tmp_ids where k = 'none')), 0,
  'Niemanden aktiv: keine Benachrichtigung');
select pg_temp.login('00000000-0000-0000-0000-000000000eb3');
select is((select count(*)::int from get_open_substitutions() where id = (select id from tmp_ids where k = 'none')), 0,
  'Ohne Rundfrage: Format außerhalb der Vereinbarung nicht in der Liste');
reset role;

-- ── Kurzlink ──
select pg_temp.login('00000000-0000-0000-0000-000000000ea1');
update tmp_ids set code = get_open_sub_link((select id from tmp_ids where k = 'studio')) where k = 'studio';
select ok((select code ~ '^[A-Z2-9]{4,8}$' from tmp_ids where k = 'studio'), 'Kurzlink hat einen Code');
select is(get_open_sub_link((select id from tmp_ids where k = 'studio')), (select code from tmp_ids where k = 'studio'),
  'Gleiche Ausschreibung, gleicher Code');
reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000eb2');
select throws_ok($$ select get_open_sub_link((select id from tmp_ids where k = 'studio')) $$,
  'not_authorized', 'Link anlegen nur Verwaltung oder Ausschreibende');
select is((select target from resolve_open_sub_link((select lower(code) from tmp_ids where k = 'studio'))), 'take',
  'Marco: Link führt zum Übernehmen (Groß-/Kleinschreibung egal)');
reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000ea2');
select is((select target from resolve_open_sub_link((select code from tmp_ids where k = 'studio'))), 'manage',
  'Koordination: Link führt zur Übersicht');
reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000eb4');
select is((select target from resolve_open_sub_link((select code from tmp_ids where k = 'studio'))), 'none',
  'Nicht fürs Studio freigegeben: nichts');
reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000eb2');
select take_open_substitution((select id from tmp_ids where k = 'studio'));
select is((select target from resolve_open_sub_link((select code from tmp_ids where k = 'studio'))), 'closed',
  'Nach dem Übernehmen: schon vergeben');
reset role;

select ok(not has_function_privilege('anon', 'resolve_open_sub_link(text)', 'execute'), 'Kurzlink nur nach Login');

select * from finish();
rollback;
