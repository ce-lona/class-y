-- pgTAP-Test für mehrere Zeitformate je Kurstyp (Migration 20261130203000_course_type_durations):
-- durations ist sortiert, ohne Doppelte und enthält immer den Standard; der Company-Admin pflegt
-- die Formate direkt; ein bestätigter Vorschlag übernimmt die Formate aus pending_change.
-- Läuft in einer Transaktion und wird zurückgerollt.
begin;
select plan(6);

insert into auth.users (id, email, aud, role)
values ('00000000-0000-0000-0000-0000000009d1', 'admin@durations.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000d090', 'Formate GmbH', 'Musterstraße', '12', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009d1', '00000000-0000-0000-0000-00000000d090');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Nur der Standard gesetzt (ältere Schreibwege): durations = {Standard}.
insert into course_types (id, company_id, name, default_duration_min)
values ('00000000-0000-0000-0000-00000000d391', '00000000-0000-0000-0000-00000000d090', 'Yoga', 60);

select is(
  (select durations from course_types where id = '00000000-0000-0000-0000-00000000d391'),
  array[60],
  'Ohne Formate enthält durations den Standard'
);

-- Unsortiert, doppelt und ohne Standard: wird normalisiert.
insert into course_types (id, company_id, name, default_duration_min, durations)
values ('00000000-0000-0000-0000-00000000d392', '00000000-0000-0000-0000-00000000d090', 'Pump', 60, array[45, 30, 45]);

select is(
  (select durations from course_types where id = '00000000-0000-0000-0000-00000000d392'),
  array[30, 45, 60],
  'durations wird sortiert, entdoppelt und um den Standard ergänzt'
);

-- Ungültige Formate (0 oder negativ) verwirft der Trigger, bevor der Check greift.
insert into course_types (id, company_id, name, default_duration_min, durations)
values ('00000000-0000-0000-0000-00000000d393', '00000000-0000-0000-0000-00000000d090', 'Kaputt', 60, array[0, -15, 30]);

select is(
  (select durations from course_types where id = '00000000-0000-0000-0000-00000000d393'),
  array[30, 60],
  'Formate müssen größer als 0 sein'
);

-- Company-Admin ändert Formate und Standard direkt.
select pg_temp.login('00000000-0000-0000-0000-0000000009d1');
update course_types set durations = array[45, 90], default_duration_min = 90
where id = '00000000-0000-0000-0000-00000000d391';
reset role;

select is(
  (select durations from course_types where id = '00000000-0000-0000-0000-00000000d391'),
  array[45, 90],
  'Company-Admin setzt Formate und Standard'
);

-- Vorschlag der Kurskoordination (pending_change) mit Formaten bestätigen.
update course_types
set pending_change = jsonb_build_object(
      'name', 'Pump',
      'default_duration_min', 45,
      'durations', jsonb_build_array(30, 45),
      'studio_ids', '[]'::jsonb
    )
where id = '00000000-0000-0000-0000-00000000d392';

select pg_temp.login('00000000-0000-0000-0000-0000000009d1');
select review_course_type('00000000-0000-0000-0000-00000000d392', true);
reset role;

select is(
  (select durations from course_types where id = '00000000-0000-0000-0000-00000000d392'),
  array[30, 45],
  'Bestätigter Vorschlag übernimmt die Formate'
);
select is(
  (select default_duration_min from course_types where id = '00000000-0000-0000-0000-00000000d392'),
  45,
  'Bestätigter Vorschlag übernimmt den Standard'
);

select * from finish();
rollback;
