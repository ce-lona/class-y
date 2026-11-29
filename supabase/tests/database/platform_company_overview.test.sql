-- pgTAP-Test für get_platform_company_overview (Migration 20261128170000).
begin;
select plan(8);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000007a1', 'plattform@overview.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a2', 'admin@overview.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b1', 'trainer@overview.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b2', 'neu@overview.test', 'authenticated', 'authenticated');

insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000007a1');
insert into companies (id, name) values ('00000000-0000-0000-0000-00000000e070', 'Overview GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000e070');
insert into studios (id, company_id, name) values
  ('00000000-0000-0000-0000-00000000e170', '00000000-0000-0000-0000-00000000e070', 'Nord'),
  ('00000000-0000-0000-0000-00000000e171', '00000000-0000-0000-0000-00000000e070', 'Süd');
insert into contracts (trainer_id, company_id, employment_type, rate_model, rate_amount, valid_from, status)
values ('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000e070',
        'freelancer', 'per_course', 30, current_date - 30, 'active');
-- Angebot eines Studio-Admins (Guard-Trigger erlaubt pending_approval nur über offer_contract)
set local session_replication_role = replica;
insert into contracts (trainer_id, company_id, employment_type, rate_model, rate_amount, valid_from, status, approval_status)
values ('00000000-0000-0000-0000-0000000007b2', '00000000-0000-0000-0000-00000000e070',
        'freelancer', 'per_course', 30, current_date, 'pending', 'pending_approval');
set local session_replication_role = origin;

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

select ok(not has_function_privilege('anon', 'public.get_platform_company_overview()', 'execute'),
  'anon darf die Plattform-Übersicht nicht ausführen');
select ok(has_function_privilege('authenticated', 'public.get_platform_company_overview()', 'execute'),
  'authenticated darf ausführen, die Funktion prüft die Rolle');

select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
select is((select studio_count from get_platform_company_overview()
           where company_id = '00000000-0000-0000-0000-00000000e070'), 2, 'Studios werden gezählt');
select is((select trainer_count from get_platform_company_overview()
           where company_id = '00000000-0000-0000-0000-00000000e070'), 1, 'Nur aktive Verträge zählen als Trainer:innen');
select is((select open_approvals from get_platform_company_overview()
           where company_id = '00000000-0000-0000-0000-00000000e070'), 1, 'Offenes Angebot eines Studio-Admins zählt als Freigabe');
select ok((select last_activity from get_platform_company_overview()
           where company_id = '00000000-0000-0000-0000-00000000e070') is not null, 'Letzte Aktivität ist gesetzt');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000007a2');
select throws_ok($$ select * from get_platform_company_overview() $$,
  'not_authorized', 'Company-Admins dürfen die Plattform-Übersicht nicht abrufen');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000007b1');
select throws_ok($$ select * from get_platform_company_overview() $$,
  'not_authorized', 'Trainer:innen dürfen nicht');
reset role;

select * from finish();
rollback;
