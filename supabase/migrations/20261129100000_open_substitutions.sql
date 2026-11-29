-- Redesign Phase 3: Offene Vertretungen.
-- Eine Vertretung kann ohne bestimmte Person „ausgeschrieben“ werden (is_open, substitute_trainer_id NULL).
-- Alle für das Studio freigegebenen Kolleg:innen sehen sie; wer zuerst übernimmt, bekommt den Kurs.
-- Doppelvergabe verhindert eine Zeilensperre (select … for update) plus der bestehende Unique-Index
-- auf (course_plan_slot_id, date) für pending/accepted.

alter table substitute_assignments
  alter column substitute_trainer_id drop not null,
  add column is_open boolean not null default false,
  add column taken_at timestamptz;

alter table substitute_assignments
  add constraint substitute_assignments_open_or_person
    check (substitute_trainer_id is not null or (is_open and status in ('pending', 'cancelled')));

-- Freigabe-Prüfung nur, wenn eine Person eingetragen ist (offene Ausschreibung hat noch niemanden).
create or replace function check_substitute_cleared()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_studio_id uuid;
begin
  if new.substitute_trainer_id is null then
    return new;
  end if;

  select cp.studio_id into v_studio_id
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  where sl.id = new.course_plan_slot_id;

  -- Gleiche Prüfung wie bisher (nicht trainer_cleared_for_studio: die prüft zusätzlich den Aufrufer).
  if not exists (
    select 1
    from contracts c
    join studios s on s.company_id = c.company_id
    where s.id = v_studio_id
      and c.trainer_id = new.substitute_trainer_id
      and c.status = 'active'
      and c.approval_status = 'approved'
      and (c.valid_to is null or c.valid_to >= new.date)
      and (
        not exists (select 1 from contract_studios cs where cs.contract_id = c.id)
        or exists (select 1 from contract_studios cs where cs.contract_id = c.id and cs.studio_id = v_studio_id)
      )
  ) then
    raise exception 'substitute_not_cleared_for_studio';
  end if;

  return new;
end;
$$;

-- Ausschreiben: eingeteilte Trainer:in oder wer das Studio verwalten darf.
create or replace function open_substitution(
  p_slot_id uuid,
  p_date date,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_studio_id uuid;
  v_original_trainer_id uuid;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select cp.studio_id, sl.trainer_id
  into v_studio_id, v_original_trainer_id
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  where sl.id = p_slot_id;

  if v_studio_id is null then
    raise exception 'slot_not_found';
  end if;
  if not (auth.uid() = v_original_trainer_id or can_manage_studio(v_studio_id)) then
    raise exception 'not_authorized';
  end if;
  if p_date is null or p_date < current_date then
    raise exception 'date_in_past';
  end if;
  if exists (
    select 1 from substitute_assignments
    where course_plan_slot_id = p_slot_id and date = p_date and status in ('pending', 'accepted')
  ) then
    raise exception 'substitution_already_exists';
  end if;

  insert into substitute_assignments (
    course_plan_slot_id, date, original_trainer_id, substitute_trainer_id,
    status, notes, requested_by, is_open
  )
  values (
    p_slot_id, p_date, v_original_trainer_id, null,
    'pending', nullif(trim(coalesce(p_notes, '')), ''), auth.uid(), true
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Übernehmen: nur für das Studio freigegebene Trainer:innen, nie die eingeteilte Person selbst.
-- Die Zeilensperre sorgt dafür, dass bei gleichzeitigem Klick nur eine Person den Kurs bekommt.
create or replace function take_open_substitution(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row substitute_assignments%rowtype;
  v_studio_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select * into v_row from substitute_assignments where id = p_assignment_id for update;
  if not found or not v_row.is_open then
    raise exception 'substitution_not_found';
  end if;
  if v_row.status <> 'pending' or v_row.substitute_trainer_id is not null then
    raise exception 'substitution_already_taken';
  end if;
  if v_row.original_trainer_id = auth.uid() then
    raise exception 'invalid_substitute_trainer';
  end if;
  if v_row.date < current_date then
    raise exception 'date_in_past';
  end if;

  select cp.studio_id into v_studio_id
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  where sl.id = v_row.course_plan_slot_id;

  if not trainer_cleared_for_studio(auth.uid(), v_studio_id, v_row.date) then
    raise exception 'substitute_not_cleared_for_studio';
  end if;

  update substitute_assignments
  set substitute_trainer_id = auth.uid(),
      status = 'accepted',
      responded_at = now(),
      taken_at = now()
  where id = p_assignment_id;
end;
$$;

-- Offene Ausschreibungen, die die aufrufende Person übernehmen dürfte (eigene Studios, ab heute).
create or replace function get_open_substitutions()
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
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    sa.id, sa.course_plan_slot_id, sa.date, s.id, s.name, c.id, c.name,
    sl.start_time, sl.end_time, sl.course_type_id, ct.name,
    coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1)),
    sa.notes, sa.created_at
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
    and sa.original_trainer_id <> auth.uid()
    and trainer_cleared_for_studio(auth.uid(), s.id, sa.date)
  order by sa.date, sl.start_time;
$$;

-- Admin-Übersicht: offene Ausschreibungen einer Company (Studio-Admins nur ihre Studios).
create or replace function get_company_open_substitutions(target_company_id uuid)
returns table (
  id uuid,
  date date,
  studio_id uuid,
  studio_name text,
  start_time time,
  course_type_name text,
  original_trainer_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id) or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select sa.id, sa.date, s.id, s.name, sl.start_time, ct.name,
      coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1)),
      sa.created_at
    from substitute_assignments sa
    join course_plan_slots sl on sl.id = sa.course_plan_slot_id
    join course_plans cp on cp.id = sl.course_plan_id
    join studios s on s.id = cp.studio_id
    join course_types ct on ct.id = sl.course_type_id
    join auth.users ou on ou.id = sa.original_trainer_id
    left join profiles op on op.id = sa.original_trainer_id
    where s.company_id = target_company_id
      and sa.is_open and sa.status = 'pending' and sa.substitute_trainer_id is null
      and sa.date >= current_date
      and can_manage_studio(s.id)
    order by sa.date, sl.start_time;
end;
$$;

-- Eigene Vertretungen: offene Ausschreibungen haben noch keine Vertretung (left join).
create or replace function get_my_substitutions(
  p_from date default null,
  p_to date default null
)
returns table (
  id uuid,
  course_plan_slot_id uuid,
  date date,
  studio_id uuid,
  studio_name text,
  company_id uuid,
  company_name text,
  weekday smallint,
  start_time time,
  end_time time,
  course_type_id uuid,
  course_type_name text,
  original_trainer_id uuid,
  original_trainer_name text,
  substitute_trainer_id uuid,
  substitute_trainer_name text,
  status text,
  notes text,
  direction text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    sa.id,
    sa.course_plan_slot_id,
    sa.date,
    s.id as studio_id,
    s.name as studio_name,
    c.id as company_id,
    c.name as company_name,
    sl.weekday,
    sl.start_time,
    sl.end_time,
    sl.course_type_id,
    ct.name as course_type_name,
    sa.original_trainer_id,
    coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1)) as original_trainer_name,
    sa.substitute_trainer_id,
    case when sa.substitute_trainer_id is null then null
      else coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1)) end as substitute_trainer_name,
    sa.status,
    sa.notes,
    case when sa.substitute_trainer_id = auth.uid() then 'incoming' else 'outgoing' end as direction,
    sa.created_at
  from substitute_assignments sa
  join course_plan_slots sl on sl.id = sa.course_plan_slot_id
  join course_plans cp on cp.id = sl.course_plan_id
  join studios s on s.id = cp.studio_id
  join companies c on c.id = s.company_id
  join course_types ct on ct.id = sl.course_type_id
  join auth.users ou on ou.id = sa.original_trainer_id
  left join profiles op on op.id = sa.original_trainer_id
  left join auth.users su on su.id = sa.substitute_trainer_id
  left join profiles sp on sp.id = sa.substitute_trainer_id
  where (sa.original_trainer_id = auth.uid() or sa.substitute_trainer_id = auth.uid())
    and (p_from is null or sa.date >= p_from)
    and (p_to is null or sa.date <= p_to)
  order by sa.date asc, sl.start_time asc, sa.created_at desc;
$$;

revoke execute on function open_substitution(uuid, date, text) from public, anon;
revoke execute on function take_open_substitution(uuid) from public, anon;
revoke execute on function get_open_substitutions() from public, anon;
revoke execute on function get_company_open_substitutions(uuid) from public, anon;
revoke execute on function get_my_substitutions(date, date) from public, anon;
grant execute on function open_substitution(uuid, date, text) to authenticated;
grant execute on function take_open_substitution(uuid) to authenticated;
grant execute on function get_open_substitutions() to authenticated;
grant execute on function get_company_open_substitutions(uuid) to authenticated;
grant execute on function get_my_substitutions(date, date) to authenticated;
