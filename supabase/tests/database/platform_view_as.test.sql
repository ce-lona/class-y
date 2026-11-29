-- pgTAP-Test für „Als Company-Admin ansehen“ (Migration 20261129120000_platform_view_as).
begin;
select plan(9);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000003a1', 'plattform@view.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000003a2', 'admin@view.test', 'authenticated', 'authenticated');
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000003a1');
insert into companies (id, name) values ('00000000-0000-0000-0000-00000000a301', 'View GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000003a2', '00000000-0000-0000-0000-00000000a301');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

select pg_temp.login('00000000-0000-0000-0000-0000000003a2');
select throws_ok($$ select start_view_as_company('00000000-0000-0000-0000-00000000a301') $$,
  'not_authorized', 'Nur Plattform-Admins');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000003a1');
select lives_ok($$ insert into studios (company_id, name) values ('00000000-0000-0000-0000-00000000a301', 'Vorher') $$,
  'Ohne Ansicht darf die Plattform schreiben');
select lives_ok($$ select start_view_as_company('00000000-0000-0000-0000-00000000a301') $$, 'Ansicht starten');
select ok(is_read_only_view(), 'Ansicht ist aktiv');
select is((select count(*)::int from get_audit_log('00000000-0000-0000-0000-00000000a301', 'platform')), 1,
  'Start steht im Verlauf');
select throws_ok($$ insert into studios (company_id, name) values ('00000000-0000-0000-0000-00000000a301', 'Während') $$,
  'read_only_view', 'Während der Ansicht kein Schreiben');
select throws_ok($$ update companies set name = 'X' where id = '00000000-0000-0000-0000-00000000a301' $$,
  'read_only_view', 'auch keine Änderungen an der Company');
select lives_ok($$ select end_view_as_company() $$, 'Ansicht beenden');
select ok(not is_read_only_view(), 'Danach wieder schreibbar');
reset role;

select * from finish();
rollback;
