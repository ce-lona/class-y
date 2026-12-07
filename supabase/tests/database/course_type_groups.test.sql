-- pgTAP-Test für Formatgruppen und Formate in Vereinbarungen (Migration 20261207120000_course_type_groups).
begin;
select plan(17);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000008a1', 'admin@formats.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b1', 'mia@formats.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b2', 'tom@formats.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008a9', 'fremd@formats.test', 'authenticated', 'authenticated');

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000a801', 'Formate GmbH'),
  ('00000000-0000-0000-0000-00000000a802', 'Andere GmbH');
insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000a801'),
  ('00000000-0000-0000-0000-0000000008a9', '00000000-0000-0000-0000-00000000a802');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000b801', '00000000-0000-0000-0000-00000000a801', 'Nord');
insert into course_types (id, company_id, name, default_duration_min) values
  ('00000000-0000-0000-0000-00000000c801', '00000000-0000-0000-0000-00000000a801', 'Zumba', 60),
  ('00000000-0000-0000-0000-00000000c802', '00000000-0000-0000-0000-00000000a801', 'SH''BAM', 45),
  ('00000000-0000-0000-0000-00000000c803', '00000000-0000-0000-0000-00000000a801', 'Yoga', 75),
  ('00000000-0000-0000-0000-00000000c809', '00000000-0000-0000-0000-00000000a802', 'Fremdformat', 60);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create temp table tmp_ids (k text primary key, id uuid);
grant all on tmp_ids to authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
insert into tmp_ids select 'c_mia', offer_contract('00000000-0000-0000-0000-00000000a801', 'mia@formats.test', 'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_ids select 'c_tom', offer_contract('00000000-0000-0000-0000-00000000a801', 'tom@formats.test', 'freelancer', 'per_course', 40, current_date - 10, null);
reset role;

do $$
declare v_k text; v_u uuid;
begin
  for v_k, v_u in values ('c_mia', '00000000-0000-0000-0000-0000000008b1'::uuid), ('c_tom', '00000000-0000-0000-0000-0000000008b2'::uuid)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
    perform accept_contract((select id from tmp_ids where tmp_ids.k = v_k));
  end loop;
end $$;

-- 1–4: Gruppen anlegen (Admin), Name eindeutig, fremde Formate abgelehnt
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
insert into tmp_ids select 'g_tanz', save_course_type_group(null, '00000000-0000-0000-0000-00000000a801', 'Tanz', '#D08A5A',
  array['00000000-0000-0000-0000-00000000c801', '00000000-0000-0000-0000-00000000c802']::uuid[]);
select is((select count(*)::int from course_type_group_members where group_id = (select id from tmp_ids where k = 'g_tanz')), 2,
  'Gruppe mit zwei Formaten angelegt');
select throws_ok($$ select save_course_type_group(null, '00000000-0000-0000-0000-00000000a801', ' tanz ', null, '{}') $$,
  'group_name_taken', 'Gruppenname ist je Firma eindeutig');
select throws_ok($$ select save_course_type_group(null, '00000000-0000-0000-0000-00000000a801', 'Mix', null,
  array['00000000-0000-0000-0000-00000000c809']::uuid[]) $$,
  'course_type_company_mismatch', 'Formate einer anderen Firma gehen nicht');
-- SH'BAM wird zusätzlich in eine zweite Gruppe gelegt (ein Format in mehreren Gruppen)
insert into tmp_ids select 'g_lm', save_course_type_group(null, '00000000-0000-0000-0000-00000000a801', 'Les Mills', null,
  array['00000000-0000-0000-0000-00000000c802']::uuid[]);
select is((select count(*)::int from course_type_group_members where course_type_id = '00000000-0000-0000-0000-00000000c802'), 2,
  'Ein Format kann in mehreren Gruppen sein');
reset role;

-- 5–6: Andere dürfen nicht
select pg_temp.login('00000000-0000-0000-0000-0000000008a9');
select throws_ok($$ select save_course_type_group(null, '00000000-0000-0000-0000-00000000a801', 'Fremd', null, '{}') $$,
  'not_authorized', 'Admins anderer Firmen legen keine Gruppen an');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000008b1');
select throws_ok($$ select set_contract_course_types((select id from tmp_ids where k = 'c_mia'), '{}', '{}') $$,
  'not_authorized', 'Trainer:innen ändern ihre Formate nicht selbst');
select is((select count(*)::int from course_type_groups), 2, 'Trainer:in mit Vereinbarung sieht die Gruppen der Firma');
reset role;

-- 8–10: ohne Eintrag = alle Formate; Gruppe ganz und einzelnes Format
select ok(trainer_cleared_for_course_type('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000c803'),
  'Ohne eingetragene Formate sind alle Formate erlaubt (Bestand)');
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select lives_ok($$ select set_contract_course_types((select id from tmp_ids where k = 'c_mia'),
  array['00000000-0000-0000-0000-00000000c803']::uuid[], array[(select id from tmp_ids where k = 'g_tanz')]) $$,
  'Admin trägt Yoga einzeln und die Gruppe Tanz ein');
select is((select count(*)::int from audit_log where summary like 'Formate der Vereinbarung%'), 1,
  'Änderung steht im Verlauf');
reset role;
select ok(trainer_cleared_for_course_type('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000c801'),
  'Format aus der Gruppe ist erlaubt');

-- 11: neues Format in der Gruppe zählt automatisch dazu
insert into course_types (id, company_id, name, default_duration_min) values
  ('00000000-0000-0000-0000-00000000c804', '00000000-0000-0000-0000-00000000a801', 'Dance Fitness', 60);
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select save_course_type_group((select id from tmp_ids where k = 'g_tanz'), null, 'Tanz', '#D08A5A',
  array['00000000-0000-0000-0000-00000000c801', '00000000-0000-0000-0000-00000000c802', '00000000-0000-0000-0000-00000000c804']::uuid[]);
reset role;
select ok(trainer_cleared_for_course_type('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000c804'),
  'Neues Format der ganzen Gruppe ist automatisch erlaubt');

-- 12: Format außerhalb ist nicht erlaubt
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select set_contract_course_types((select id from tmp_ids where k = 'c_tom'),
  array['00000000-0000-0000-0000-00000000c803']::uuid[], '{}');
reset role;
select ok(not trainer_cleared_for_course_type('00000000-0000-0000-0000-0000000008b2', '00000000-0000-0000-0000-00000000c801'),
  'Nicht eingetragenes Format ist nicht erlaubt');

-- 13: Trainer:in sieht die eigenen Formate, nicht die der anderen
select pg_temp.login('00000000-0000-0000-0000-0000000008b2');
select is((select count(*)::int from contract_course_types), 1, 'Trainer:in sieht nur die eigenen Formate');
reset role;

-- 14: Gruppe löschen → Formate bleiben einzeln in der Vereinbarung
select pg_temp.login('00000000-0000-0000-0000-0000000008a1');
select delete_course_type_group((select id from tmp_ids where k = 'g_tanz'));
reset role;
select is((select count(*)::int from contract_course_types where contract_id = (select id from tmp_ids where k = 'c_mia')), 4,
  'Nach dem Löschen der Gruppe stehen deren Formate einzeln in der Vereinbarung');

-- 15–16: Rechte
select ok(not has_function_privilege('anon', 'set_contract_course_types(uuid, uuid[], uuid[])', 'execute'),
  'anon darf Formate nicht setzen');
select ok(not has_function_privilege('authenticated', 'trainer_cleared_for_course_type(uuid, uuid, date)', 'execute'),
  'trainer_cleared_for_course_type ist intern');

select * from finish();
rollback;
