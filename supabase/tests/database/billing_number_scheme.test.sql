-- pgTAP-Test: Nummernkreise als Vorlagen mit Platzhaltern und Ausstellungsdatum
-- (Migration 20261201235900_number_templates_issue_date). Wird zurückgerollt.
begin;
set local class_y.allow_future_completed = 'on';
select plan(12);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000029a1', 'admin@nr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000029b1', 'free@nr.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000029b2', 'mini@nr.test', 'authenticated', 'authenticated');

insert into companies (id, name, studio_code, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000a090', 'Nummer GmbH', 'BFMS', 'Musterstraße', '1', '48143', 'Münster'),
       ('00000000-0000-0000-0000-00000000a091', 'Standard GmbH', null, 'Weg', '2', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000029a1', '00000000-0000-0000-0000-00000000a090');
insert into studios (id, company_id, name)
values ('00000000-0000-0000-0000-00000000a191', '00000000-0000-0000-0000-00000000a090', 'Münster');
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000a393', '00000000-0000-0000-0000-00000000a090', 'YOGA', 60);

create temp table tmp_nr (k text primary key, d date);
grant all on tmp_nr to authenticated;
insert into tmp_nr values ('m', date_trunc('month', current_date - interval '2 months')::date);
create function pg_temp.m() returns date language sql stable as $$ select d from tmp_nr where k = 'm' $$;
create function pg_temp.mon() returns date language sql stable as $$
  select pg_temp.m() + ((8 - extract(isodow from pg_temp.m())::integer) % 7)
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at, supplier_number)
values
  ('00000000-0000-0000-0000-00000000a4c1', '00000000-0000-0000-0000-00000000a090',
   '00000000-0000-0000-0000-0000000029b1', 'freelancer', 'per_course', 30, pg_temp.m() - 30,
   'active', now(), now(), '1234'),
  ('00000000-0000-0000-0000-00000000a4c2', '00000000-0000-0000-0000-00000000a090',
   '00000000-0000-0000-0000-0000000029b2', 'minijob', 'hourly', 15, pg_temp.m() - 30,
   'active', now(), now(), '5678');
update profiles set full_name = 'Frida Frei', street = 'Weg', house_number = '1', postal_code = '48143', city = 'Münster'
where id = '00000000-0000-0000-0000-0000000029b1';
update profiles set full_name = 'Mia Mini' where id = '00000000-0000-0000-0000-0000000029b2';
insert into company_billing_settings (company_id, employee_statements, number_tpl_credit, number_tpl_coordination,
                                      number_tpl_statement, number_tpl_cancellation, number_tpl_correction)
values ('00000000-0000-0000-0000-00000000a090', true, 'G-{FK}-{YYYY}-{MM}-{ABRNR}', 'G-{FK}-{YYYY}-{MM}-{ABRNR}-K',
        'B-{FK}-{YYYY}-{MM}-{ABRNR}', '{NUMMER}-S', '{NUMMER}-{V}');

-- ── Platzhalter ──
select is(number_template_render('G-{FK}-{YY}{MM}-{NR:4}', '2026-11-01', 'BFMS', 7, null, null, null),
  'G-BFMS-2611-0007', 'Platzhalter Jahr kurz, Monat, Kürzel, Nummer mit 4 Stellen');
select is(number_template_render('{NUMMER}-S{N}/{N:2}/{V}', '2026-11-01', null, null, null, 'CY-X-2026-11', 2),
  'CY-X-2026-11-S2/02/3', 'Storno-Platzhalter {NUMMER}, {N}, {N:2} und {V}');
select is(number_template_problem('G-{FK}-{YYYY}-{ABRNR}', 'base'), 'abrnr_needs_month',
  'Abrechnungsnummer ohne Monat wird abgelehnt');
select is(number_template_problem('{NUMMER}-S{N}', 'follow'), null, 'Storno-Vorlage ist gültig');
select is(number_template_problem('CY-{YYYY}-{MM}', 'platform'), 'platform_needs_code',
  'class-y-Rechnung braucht das Firmenkürzel');

insert into course_sessions (studio_id, course_type_id, date, start_time, end_time, trainer_id, status, participant_count)
values
  ('00000000-0000-0000-0000-00000000a191', '00000000-0000-0000-0000-00000000a393', pg_temp.mon(), '18:30', '19:30',
   '00000000-0000-0000-0000-0000000029b1', 'completed', 25),
  ('00000000-0000-0000-0000-00000000a191', '00000000-0000-0000-0000-00000000a393', pg_temp.mon() + 1, '09:00', '10:00',
   '00000000-0000-0000-0000-0000000029b2', 'completed', 10);

select pg_temp.login('00000000-0000-0000-0000-0000000029a1');
select ok(
  (issue_billing_documents('00000000-0000-0000-0000-00000000a090', pg_temp.m(), null) ->> 'statements')::integer = 1,
  'Belege ausgestellt'
);
reset role;

-- ── Altsystem-Schema ──
select is(
  (select number || ' ' || issue_date from billing_documents
   where company_id = '00000000-0000-0000-0000-00000000a090' and kind = 'statement'),
  'B-BFMS-' || to_char(pg_temp.m(), 'YYYY-MM') || '-5678 ' || (pg_temp.m() + interval '1 month')::date,
  'Tätigkeitsnachweis B-{FK}-{YYYY}-{MM}-{ABRNR}, datiert auf den 1. des Folgemonats'
);

insert into billing_documents (company_id, trainer_id, month, kind, purpose, status, net, gross, snapshot)
values
  ('00000000-0000-0000-0000-00000000a090', '00000000-0000-0000-0000-0000000029b1', pg_temp.m(), 'credit_note',
   'courses', 'open', 30, 30, '{}'::jsonb),
  ('00000000-0000-0000-0000-00000000a090', '00000000-0000-0000-0000-0000000029b1', pg_temp.m(), 'credit_note',
   'coordination', 'open', 100, 100, '{}'::jsonb),
  ('00000000-0000-0000-0000-00000000a090', '00000000-0000-0000-0000-0000000029b1', pg_temp.m(), 'credit_note',
   'courses', 'open', 30, 30, '{}'::jsonb);
select is(
  (select string_agg(number, ' ' order by number) from billing_documents
   where company_id = '00000000-0000-0000-0000-00000000a090' and kind = 'credit_note'),
  'G-BFMS-' || to_char(pg_temp.m(), 'YYYY-MM') || '-1234 '
  || 'G-BFMS-' || to_char(pg_temp.m(), 'YYYY-MM') || '-1234-2 '
  || 'G-BFMS-' || to_char(pg_temp.m(), 'YYYY-MM') || '-1234-K',
  'Gutschrift, zweite Gutschrift mit -2, Kurskoordination mit -K'
);

-- ── Standard für neue Firmen: Storno und Korrektur mehrfach ──
create temp table tmp_doc (k text primary key, id uuid);
create function pg_temp.doc(p_k text, p_kind text, p_purpose text, p_cancels text, p_replaces text)
returns void language plpgsql as $$
declare v uuid;
begin
  insert into billing_documents (company_id, trainer_id, month, kind, purpose, status, net, gross, snapshot,
                                 cancels_id, replaces_id)
  values ('00000000-0000-0000-0000-00000000a091', '00000000-0000-0000-0000-0000000029b1', pg_temp.m(), p_kind,
          p_purpose, case when p_kind = 'cancellation' then 'issued' else 'open' end, 10, 10, '{}'::jsonb,
          (select id from tmp_doc where k = p_cancels), (select id from tmp_doc where k = p_replaces))
  returning id into v;
  insert into tmp_doc values (p_k, v);
end;
$$;
select pg_temp.doc('g1', 'credit_note', 'courses', null, null);
select pg_temp.doc('g2', 'credit_note', 'courses', null, null);
select pg_temp.doc('k1', 'credit_note', 'coordination', null, null);
select pg_temp.doc('s1', 'cancellation', 'courses', 'g1', null);
select pg_temp.doc('c1', 'credit_note', 'courses', null, 'g1');
select pg_temp.doc('s2', 'cancellation', 'courses', 'c1', null);
select pg_temp.doc('c2', 'credit_note', 'courses', null, 'c1');
select is(
  (select string_agg(regexp_replace(d.number, '^(G|GK)-\d{4}-\d{2}-', '\1-'), ' ' order by t.k)
   from tmp_doc t join billing_documents d on d.id = t.id),
  'G-0001-01 G-0001-02 G-0001 G-0002 GK-0001 G-0001-S1 G-0001-S2',
  'Standard G-/GK-{YYYY}-{MM}-{NR:4}, Storno -S1/-S2 und Korrektur -01/-02 an der Originalnummer'
);

update company_billing_settings set issue_date_mode = 'last'
where company_id = '00000000-0000-0000-0000-00000000a090';
insert into billing_documents (company_id, trainer_id, month, kind, purpose, status, net, gross, snapshot)
values ('00000000-0000-0000-0000-00000000a090', '00000000-0000-0000-0000-0000000029b2', pg_temp.m(), 'credit_note',
        'courses', 'open', 5, 5, '{}'::jsonb);
select is(
  (select issue_date from billing_documents where company_id = '00000000-0000-0000-0000-00000000a090'
   and trainer_id = '00000000-0000-0000-0000-0000000029b2' and kind = 'credit_note'),
  (pg_temp.m() + interval '1 month' - interval '1 day')::date,
  'Ausstellungsdatum „Letzter des Monats“'
);

select throws_ok(
  $$ update company_billing_settings set number_tpl_credit = 'G-{YYYY}-{MM}'
     where company_id = '00000000-0000-0000-0000-00000000a090' $$,
  '23514', null, 'Vorlage ohne {NR} oder {ABRNR} wird abgelehnt'
);

select * from finish();
rollback;
