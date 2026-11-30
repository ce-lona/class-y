-- Push nach Kursende: Das Zeitfenster (15–75 Minuten nach Ende) wurde als Uhrzeit verglichen.
-- time + interval läuft um Mitternacht über, daher war ein Kurs, der ab 22:45 endet, nie fällig
-- (aufgefallen im pgTAP-Test course_end_push um 23:17 Berliner Zeit). Jetzt Vergleich als Zeitpunkt,
-- und auch die Kurse von gestern werden geprüft, damit ein Kurs bis 23:59 nach Mitternacht noch
-- erinnert. Sonst unverändert gegenüber 20261130111000_course_plan_team_teach_followup.sql.

create or replace function get_due_course_pushes()
returns table (
  course_plan_slot_id uuid,
  date date,
  trainer_id uuid,
  course_type_name text,
  studio_name text,
  start_time time,
  end_time time,
  endpoint text,
  p256dh text,
  auth text
)
language sql
stable
security definer
set search_path = public
as $$
  with now_local as (
    select (now() at time zone 'Europe/Berlin') as ts
  ),
  -- Heute und gestern: Ein Kurs, der kurz vor Mitternacht endet, wird erst am Folgetag fällig.
  days as (
    select n.ts, ((n.ts)::date - k) as d
    from now_local n
    cross join (values (0), (1)) as off(k)
  ),
  due as (
    select
      sl.id as slot_id,
      n.d,
      who.person,
      ct.name as course_type_name,
      s.name as studio_name,
      sl.start_time,
      sl.end_time
    from days n
    join course_plan_slots sl on sl.weekday = extract(isodow from n.d)::int
    join course_plans cp on cp.id = sl.course_plan_id
      and cp.status = 'active' and cp.valid_from <= n.d
      and (cp.valid_to is null or cp.valid_to >= n.d)
    join studios s on s.id = cp.studio_id
    join course_types ct on ct.id = sl.course_type_id
    left join substitute_assignments sa
      on sa.course_plan_slot_id = sl.id and sa.date = n.d and sa.status = 'accepted'
      and sa.original_trainer_id = sl.trainer_id
    left join substitute_assignments psa
      on psa.course_plan_slot_id = sl.id and psa.date = n.d and psa.status = 'accepted'
      and psa.original_trainer_id = sl.team_teach_trainer_id
    -- Team Teach im Plan: auch die zweite Trainer:in bekommt die Erinnerung.
    cross join lateral (
      values (coalesce(sa.substitute_trainer_id, sl.trainer_id)),
             (coalesce(psa.substitute_trainer_id, sl.team_teach_trainer_id))
    ) as who(person)
    where who.person is not null
      -- Als Zeitpunkt vergleichen, nicht als Uhrzeit: time + interval läuft um Mitternacht über
      -- (Ende 22:57 + 75 min = 00:12), dann war ein Kurs ab 22:45 nie fällig.
      and n.ts >= (n.d + sl.end_time) + interval '15 minutes'
      and n.ts < (n.d + sl.end_time) + interval '75 minutes'
      and not exists (
        select 1 from course_sessions cs
        where cs.course_plan_slot_id = sl.id and cs.date = n.d
      )
  )
  select d.slot_id, d.d, d.person, d.course_type_name, d.studio_name, d.start_time, d.end_time,
         ps.endpoint, ps.p256dh, ps.auth
  from due d
  join profiles p on p.id = d.person and p.push_course_end
  join push_subscriptions ps on ps.user_id = d.person
  where not exists (
    select 1 from course_push_log l
    where l.course_plan_slot_id = d.slot_id and l.date = d.d and l.trainer_id = d.person
  );
$$;

revoke execute on function get_due_course_pushes() from public, anon, authenticated;
grant execute on function get_due_course_pushes() to service_role;
