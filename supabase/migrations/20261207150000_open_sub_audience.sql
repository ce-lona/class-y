-- Benachrichtigungen Stufe 2 (Plan design/prototypes/benachrichtigungen-PLAN.md, Abschnitt 2 und
-- „Fragen an jd – entschieden“).
--
-- A) Liste „Offene Vertretungen“ (Entscheidung jd 07.12.2026)
--   * Statt „Passend / Alle“ eine Zeile unter der Liste: „N weitere passen nicht zu deinem Filter –
--     anzeigen“. Dafür liefert get_open_substitutions den Grund (reason), warum eine Ausschreibung
--     nicht zum Filter passt.
--   * Formate, die laut Vereinbarung nicht freigegeben sind, erscheinen gar nicht mehr (auch nicht
--     hinter der Zeile).

-- ─────────────────────────────────────────────────────────────────
-- 1. GRUND, WARUM EIN TERMIN NICHT ZUM FILTER PASST
-- ─────────────────────────────────────────────────────────────────
-- null = passt. Sonst der erste Grund in dieser Reihenfolge:
--   slots (nur bestimmte Kurse), studio, format, time („Wann kannst du?“), blocked („Wann kannst du
--   nicht?“), lead (zu kurzfristig), conflict (eigener Kurs zur selben Zeit).
create or replace function open_sub_filter_reason(
  f open_sub_filters,
  p_slot_id uuid,
  p_studio_id uuid,
  p_course_type_id uuid,
  p_date date,
  p_start time,
  p_end time,
  p_today date default (now() at time zone 'Europe/Berlin')::date
)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_slot_id = any (f.slot_ids) then null
    when f.only_slots then 'slots'
    when not (cardinality(f.studio_ids) = 0 or p_studio_id = any (f.studio_ids)) then 'studio'
    when not (
      (cardinality(f.course_type_ids) = 0 and cardinality(f.course_type_group_ids) = 0)
      or p_course_type_id = any (f.course_type_ids)
      or exists (
        select 1 from course_type_group_members m
        where m.group_id = any (f.course_type_group_ids) and m.course_type_id = p_course_type_id
      )
    ) then 'format'
    when not (
      jsonb_array_length(f.availability) = 0
      or notification_rows_cover(f.availability, extract(isodow from p_date)::int, p_start, p_end)
    ) then 'time'
    -- „Wann kannst du nicht?“ gewinnt.
    when notification_rows_overlap(f.blockers, extract(isodow from p_date)::int, p_start, p_end) then 'blocked'
    when f.min_lead_days is not null and p_date - p_today < f.min_lead_days then 'lead'
    when f.skip_conflicts and trainer_busy_at(f.user_id, p_date, p_start, p_end) then 'conflict'
    else null
  end;
$$;

-- Eine Quelle für „passt“: der Filter passt, wenn es keinen Grund dagegen gibt.
create or replace function open_sub_filter_matches(
  f open_sub_filters,
  p_slot_id uuid,
  p_studio_id uuid,
  p_course_type_id uuid,
  p_date date,
  p_start time,
  p_end time,
  p_today date default (now() at time zone 'Europe/Berlin')::date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select open_sub_filter_reason(f, p_slot_id, p_studio_id, p_course_type_id, p_date, p_start, p_end, p_today) is null;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 2. LISTE „OFFENE VERTRETUNGEN“
-- ─────────────────────────────────────────────────────────────────
-- Wie bisher, aber ohne Formate außerhalb der Vereinbarung; dazu reason (null = passt).
drop function if exists get_open_substitutions();
create function get_open_substitutions()
returns table (
  id uuid,
  course_plan_slot_id uuid,
  date date,
  studio_id uuid,
  studio_name text,
  company_id uuid,
  company_name text,
  start_time time,
  end_time time,
  course_type_id uuid,
  course_type_name text,
  original_trainer_name text,
  notes text,
  created_at timestamptz,
  matches boolean,
  reason text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    x.id, x.course_plan_slot_id, x.date, x.studio_id, x.studio_name, x.company_id, x.company_name,
    x.start_time, x.end_time, x.course_type_id, x.course_type_name, x.original_trainer_name,
    x.notes, x.created_at,
    x.reason is null,
    x.reason
  from (
    select
      sa.id, sa.course_plan_slot_id, sa.date, s.id as studio_id, s.name as studio_name,
      c.id as company_id, c.name as company_name,
      sl.start_time, sl.end_time, sl.course_type_id, ct.name as course_type_name,
      coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1)) as original_trainer_name,
      sa.notes, sa.created_at,
      open_sub_filter_reason(open_sub_filter_for(effective_user_id()), sl.id, s.id, sl.course_type_id,
                             sa.date, sl.start_time, sl.end_time) as reason
    from substitute_assignments sa
    join course_plan_slots sl on sl.id = sa.course_plan_slot_id
    join course_plans cp on cp.id = sl.course_plan_id
    join studios s on s.id = cp.studio_id
    join companies c on c.id = s.company_id
    join course_types ct on ct.id = sl.course_type_id
    join auth.users ou on ou.id = sa.original_trainer_id
    left join profiles op on op.id = sa.original_trainer_id
    where sa.is_open
      and sa.status = 'pending'
      and sa.substitute_trainer_id is null
      and sa.date >= current_date
      and sa.original_trainer_id <> effective_user_id()
      -- Die andere Person eines Team-Teach-Slots gibt den Kurs schon, sie sieht die Ausschreibung nicht.
      and effective_user_id() is distinct from sl.trainer_id
      and effective_user_id() is distinct from sl.team_teach_trainer_id
      and trainer_cleared_for_studio(effective_user_id(), s.id, sa.date)
      -- Formate außerhalb der Vereinbarung gar nicht zeigen.
      and trainer_cleared_for_course_type(effective_user_id(), sl.course_type_id, sa.date)
  ) x
  order by x.date, x.start_time;
$$;

-- ─────────────────────────────────────────────────────────────────
-- RECHTE
-- ─────────────────────────────────────────────────────────────────
revoke all on function
  open_sub_filter_reason(open_sub_filters, uuid, uuid, uuid, date, time, time, date),
  open_sub_filter_matches(open_sub_filters, uuid, uuid, uuid, date, time, time, date),
  get_open_substitutions()
from public, anon, authenticated;

grant execute on function get_open_substitutions() to authenticated;

notify pgrst, 'reload schema';
