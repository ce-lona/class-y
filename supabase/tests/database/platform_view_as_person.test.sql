-- pgTAP-Test für „Als Person ansehen“ (Migration 20261201010000_platform_view_as_person).
-- Nur Plattform-Admins, nur lesend, „meine“-Funktionen liefern die angesehene Person, sonst
-- niemandem fremde Daten. Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(42);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000007a1', 'plattform@person-view.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007a2', 'admin@person-view.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b1', 'tina@person-view.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007b2', 'uwe@person-view.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007c1', 'ohne@person-view.test', 'authenticated', 'authenticated');
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000007a1');
update profiles set full_name = 'Tina Trainerin' where id = '00000000-0000-0000-0000-0000000007b1';
update profiles set full_name = 'Petra Plattform' where id = '00000000-0000-0000-0000-0000000007a1';

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000c701', 'Personen GmbH'),
  ('00000000-0000-0000-0000-00000000c702', 'Andere GmbH');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000c701');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000c711', '00000000-0000-0000-0000-00000000c701', 'Studio Mitte');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000c721', '00000000-0000-0000-0000-00000000c701', 'Pilates', 60);

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount, valid_from, status)
values
  ('00000000-0000-0000-0000-00000000c731', '00000000-0000-0000-0000-00000000c701',
   '00000000-0000-0000-0000-0000000007b1', 'freelancer', 'per_course', 40, current_date - 60, 'active'),
  ('00000000-0000-0000-0000-00000000c732', '00000000-0000-0000-0000-00000000c701',
   '00000000-0000-0000-0000-0000000007b2', 'freelancer', 'per_course', 35, current_date - 60, 'active');

insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values
  ('00000000-0000-0000-0000-00000000c711', '00000000-0000-0000-0000-00000000c721', current_date - 3, '10:00', '11:00',
   '00000000-0000-0000-0000-0000000007b1', 'completed'),
  ('00000000-0000-0000-0000-00000000c711', '00000000-0000-0000-0000-00000000c721', current_date - 2, '10:00', '11:00',
   '00000000-0000-0000-0000-0000000007b1', 'completed'),
  ('00000000-0000-0000-0000-00000000c711', '00000000-0000-0000-0000-00000000c721', current_date - 3, '18:00', '19:00',
   '00000000-0000-0000-0000-0000000007b2', 'completed');

insert into trainer_billing_details (user_id, tax_number, iban)
values ('00000000-0000-0000-0000-0000000007b1', '12/345/67890', 'DE02120300000000202051');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ── Regression: die „meine“-Funktionen lesen effective_user_id(), nicht auth.uid() ──
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('get_trainer_studios', 'get_trainer_studio_slots', 'get_my_course_sessions',
                       'get_my_substitutions', 'get_open_substitutions', 'get_my_team_teach_invites',
                       'get_company_colleagues', 'get_my_contracts', 'get_my_billing_documents',
                       'get_my_billing_companies', 'get_billing_export', 'get_my_billed_months',
                       'get_my_managed_companies', 'get_my_substitution_reports', 'get_substitution_candidates')
     and (p.prosrc like '%auth.uid()%' or p.prosrc not like '%effective_user_id()%')),
  0,
  '„Meine“-Lesefunktionen nutzen effective_user_id() statt auth.uid()'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('get_company_team', 'get_company_people', 'get_company_contracts',
                       'get_company_coordinators', 'get_company_active_trainers', 'get_company_colleagues',
                       'get_company_monitoring', 'get_company_open_substitutions', 'get_course_reviews',
                       'get_plan_slots_detailed', 'get_studio_admin_permissions',
                       'get_company_billing_settings', 'get_billing_comments', 'billing_can_issue',
                       'get_company_substitution_reports')
     and (p.prosrc like '%is_platform_admin()%' or p.prosrc like '%auth.uid()%')),
  0,
  'Firmen-Lesefunktionen nutzen acts_as_platform_admin() und effective_user_id() (Migration 20261201113000)'
);
select ok(not has_function_privilege('authenticated', 'effective_user_id()', 'execute'),
  'effective_user_id() ist nicht direkt aufrufbar');

-- ── Nur Plattform-Admins ──
select pg_temp.login('00000000-0000-0000-0000-0000000007a2');
select throws_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000c701') $$,
  'not_authorized', 'Firmen-Admins können keine Personen-Ansicht starten');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');
select throws_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000c701') $$,
  'not_authorized', 'Trainer:innen auch nicht');
reset role;

-- Eine von Hand angelegte Sitzung eines Nicht-Plattform-Admins (gibt es über die API nicht) wirkt nicht.
insert into platform_view_sessions (user_id, company_id, viewed_user_id)
values ('00000000-0000-0000-0000-0000000007b2', '00000000-0000-0000-0000-00000000c701', '00000000-0000-0000-0000-0000000007b1');
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');
select is((select count(*)::int from get_my_course_sessions()), 1,
  'Ohne Plattform-Rolle bleibt es bei den eigenen Kursen');
select is((select viewed_user_id from get_my_view_session()), '00000000-0000-0000-0000-0000000007b1'::uuid,
  '(Sitzungszeile selbst ist lesbar)');
select lives_ok($$ update profiles set phone = '0251 1' where id = auth.uid() $$,
  'und das eigene Profil bleibt änderbar');
reset role;
delete from platform_view_sessions where user_id = '00000000-0000-0000-0000-0000000007b2';

-- ── Plattform-Admin: Ziel prüfen ──
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
select throws_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-00000000c701') $$,
  'person_not_found', 'Nur Personen mit Vereinbarung in der Firma');
select throws_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000c702') $$,
  'person_not_found', 'Vereinbarung muss zur angegebenen Firma gehören');
select is((select count(*)::int from get_my_managed_companies()), 0, 'Vorher: keine eigenen Firmen');
select throws_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000c701') $$,
  'invalid_target', 'Nicht sich selbst');

-- ── Ansicht starten ──
select is((select count(*)::int from get_my_course_sessions()), 0, 'Vorher: keine eigenen Kurse');
select lives_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000c701') $$,
  'Personen-Ansicht starten');
select is(
  (select viewed_user_id::text || '|' || viewed_name from get_my_view_session()),
  '00000000-0000-0000-0000-0000000007b1|Tina Trainerin',
  'Sitzung nennt die angesehene Person'
);
select ok(is_read_only_view(), 'Ansicht ist nur lesend');
reset role;
select is(
  (select summary from audit_log where company_id = '00000000-0000-0000-0000-00000000c701' and action = 'view_person_start'),
  'Als Tina Trainerin angesehen (nur lesend) durch Petra Plattform',
  'Start steht im Verlauf der Firma'
);
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');

-- ── „Meine“-Daten sind die der Person ──
select is((select count(*)::int from get_my_course_sessions()), 2, 'Kurse der Person, nicht die von Uwe');
select is((select count(*)::int from get_my_contracts()), 1, 'Vereinbarung der Person');
select is((select count(*)::int from get_trainer_studios()), 1, 'Studios der Person');
select is((select iban from get_my_billing_details()), '•••• 2051', 'IBAN nur gekürzt');

-- ── Schreiben ist gesperrt ──
select throws_ok($$ insert into studios (company_id, name) values ('00000000-0000-0000-0000-00000000c701', 'Während') $$,
  'read_only_view', 'Firmendaten bleiben gesperrt');
select throws_ok($$ insert into trainer_billing_details (user_id, tax_number) values (auth.uid(), '1') $$,
  'read_only_view', 'Keine Steuer-/Bankdaten speichern');
select throws_ok($$ update profiles set full_name = 'Überschrieben' where id = auth.uid() $$,
  'read_only_view', 'Keine Stammdaten im eigenen Profil (gegen versehentliches Übernehmen)');
select lives_ok($$ update profiles set locale = 'en' where id = auth.uid() $$,
  'Sprache umschalten geht weiter');

-- ── Beenden ──
select lives_ok($$ select end_view_as_company() $$, 'Ansicht beenden');
select is((select count(*)::int from get_my_course_sessions()), 0, 'Danach wieder die eigenen (keine) Kurse');
reset role;
select is(
  (select summary from audit_log where company_id = '00000000-0000-0000-0000-00000000c701' and action = 'view_person_end'),
  'Ansicht als Tina Trainerin beendet',
  'Ende steht im Verlauf'
);

-- ── Firmen-Ansicht setzt die Person zurück ──
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
select start_view_as_person('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000c701');
select start_view_as_company('00000000-0000-0000-0000-00000000c701');
select is((select count(*)::int from get_my_course_sessions()), 0,
  'Firmen-Ansicht nach Personen-Ansicht zeigt keine Personendaten mehr');
reset role;

-- ── Firmen-Admin, Kurskoordination, Buchhaltung ansehen ──
reset role;
-- Ohne Login-Claims anlegen (die laufende Firmen-Ansicht von Petra würde sonst sperren).
select set_config('request.jwt.claims', '', true);
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000c712', '00000000-0000-0000-0000-00000000c701', 'Studio Hafen');
insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status)
values ('00000000-0000-0000-0000-00000000c712', '00000000-0000-0000-0000-00000000c721', current_date - 3, '12:00', '13:00',
        '00000000-0000-0000-0000-0000000007b1', 'completed');
insert into studio_coordinators (user_id, studio_id)
values ('00000000-0000-0000-0000-0000000007b2', '00000000-0000-0000-0000-00000000c711');
insert into company_bookkeepers (user_id, company_id)
values ('00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-00000000c701');
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');

select lives_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000c701') $$,
  'Firmen-Admin ohne Vereinbarung ansehen');
select is(
  (select string_agg(id::text || '|' || role, ',') from get_my_managed_companies()),
  '00000000-0000-0000-0000-00000000c701|company_admin',
  'Firmen der angesehenen Person mit ihrer Rolle'
);
select is((select count(*)::int from get_my_contracts()), 0, 'Firmen-Admin hat keine Vereinbarung');
select throws_ok($$ insert into studios (company_id, name) values ('00000000-0000-0000-0000-00000000c701', 'Während') $$,
  'read_only_view', 'Auch als Firmen-Admin nur lesend');
select is(
  (select count(distinct studio_id)::int
   from get_company_monitoring('00000000-0000-0000-0000-00000000c701', current_date - 10, current_date)),
  2,
  'Firmen-Admin sieht Kurse aller Studios'
);

select lives_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007b2', '00000000-0000-0000-0000-00000000c701') $$,
  'Kurskoordination ansehen');
select is(
  (select role || '|' || array_to_string(studio_ids, ',') from get_my_managed_companies()),
  'coordinator|00000000-0000-0000-0000-00000000c711',
  'Kurskoordination mit ihren Studios'
);
select is(
  (select string_agg(distinct studio_id::text, ',')
   from get_company_monitoring('00000000-0000-0000-0000-00000000c701', current_date - 10, current_date)),
  '00000000-0000-0000-0000-00000000c711',
  'Kurskoordination sieht nur Kurse ihrer Studios, nicht alles wie Plattform-Admins'
);

select lives_ok($$ select start_view_as_person('00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-00000000c701') $$,
  'Buchhaltung ansehen');
select is((select role from get_my_managed_companies()), 'bookkeeper', 'Buchhaltung mit ihrer Rolle');

select end_view_as_company();
select is((select count(*)::int from get_my_managed_companies()), 0, 'Danach wieder die eigenen (keine) Firmen');
select is(
  (select count(distinct studio_id)::int
   from get_company_monitoring('00000000-0000-0000-0000-00000000c701', current_date - 10, current_date)),
  2,
  'Ohne Ansicht sieht die Plattform-Admin wieder alle Studios'
);
reset role;

-- ── Ohne Ansicht ändert sich für echte Rollen nichts ──
select pg_temp.login('00000000-0000-0000-0000-0000000007b2');
select is(
  (select string_agg(distinct studio_id::text, ',')
   from get_company_monitoring('00000000-0000-0000-0000-00000000c701', current_date - 10, current_date)),
  '00000000-0000-0000-0000-00000000c711',
  'Echte Kurskoordination sieht weiter nur ihre Studios'
);
reset role;

select * from finish();
rollback;
