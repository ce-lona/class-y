-- Kursspecials im Kursplan: ein Slot mit fester Zeit, bei dem Kurstyp und Trainer:in offen
-- bleiben dürfen. Wer den Kurs gibt, trägt ihn ein und wählt dabei ggf. den Kurstyp.
-- Ein offenes Special (ohne Trainer:in) sehen alle Trainer:innen, die für das Studio
-- freigegeben sind. Specials sind Teil des Wochenplans, Änderungen laufen wie bei allen
-- Slots über Archivieren + Neuanlage (publish_course_plan).

alter table course_plan_slots
  add column is_special boolean not null default false,
  add column title text check (title is null or length(trim(title)) between 1 and 80);

alter table course_plan_slots alter column course_type_id drop not null;
alter table course_plan_slots alter column trainer_id drop not null;

alter table course_plan_slots
  add constraint course_plan_slots_regular_complete
    check (is_special or (course_type_id is not null and trainer_id is not null));

-- Eintrag zu einem Special ohne Kurstyp braucht einen eigenen Kurstyp.
create or replace function derive_course_session_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot_trainer_id uuid;
  v_slot_course_type_id uuid;
  v_found boolean := false;
begin
  if tg_op = 'INSERT' and new.logged_by is null then
    new.logged_by := auth.uid();
  end if;

  if new.course_plan_slot_id is not null then
    select sl.trainer_id, sl.course_type_id, true
    into v_slot_trainer_id, v_slot_course_type_id, v_found
    from course_plan_slots sl
    where sl.id = new.course_plan_slot_id;

    if v_found then
      -- Offenes Special: niemand ist eingeplant, also keine Vertretung.
      new.is_substitution := v_slot_trainer_id is not null and new.trainer_id <> v_slot_trainer_id;
      if new.course_type_id is null then
        new.course_type_id := v_slot_course_type_id;
      end if;
      if new.course_type_id is null then
        raise exception 'course_type_required';
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function derive_course_session_fields() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- Plan veröffentlichen: Slots mit is_special/title, Kurstyp und Trainer:in optional
-- ─────────────────────────────────────────────────────────────────

create or replace function publish_course_plan(
  target_studio_id uuid,
  p_valid_from date,
  p_slots jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
  v_plan_id uuid;
  v_slot jsonb;
  v_weekday smallint;
  v_start_time time;
  v_end_time time;
  v_course_type_id uuid;
  v_trainer_id uuid;
  v_is_special boolean;
  v_title text;
begin
  select company_id into v_company_id
  from studios
  where id = target_studio_id;

  if v_company_id is null then
    raise exception 'studio_not_found';
  end if;

  if not can_manage_studio(target_studio_id) then
    raise exception 'not_authorized';
  end if;

  if p_valid_from is null then
    raise exception 'valid_from_required';
  end if;

  if p_slots is null or jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) = 0 then
    raise exception 'slots_required';
  end if;

  update course_plans
  set status = 'archived',
      valid_to = greatest(valid_from, p_valid_from - 1)
  where studio_id = target_studio_id
    and status = 'active';

  insert into course_plans (studio_id, valid_from, valid_to, status, created_by)
  values (target_studio_id, p_valid_from, null, 'active', auth.uid())
  returning id into v_plan_id;

  for v_slot in select * from jsonb_array_elements(p_slots)
  loop
    v_weekday := (v_slot->>'weekday')::smallint;
    v_start_time := (v_slot->>'start_time')::time;
    v_end_time := (v_slot->>'end_time')::time;
    v_course_type_id := nullif(v_slot->>'course_type_id', '')::uuid;
    v_trainer_id := nullif(v_slot->>'trainer_id', '')::uuid;
    v_is_special := coalesce((v_slot->>'is_special')::boolean, false);
    v_title := nullif(trim(coalesce(v_slot->>'title', '')), '');

    if v_weekday is null or v_weekday < 1 or v_weekday > 7 then
      raise exception 'invalid_weekday';
    end if;

    if v_start_time is null or v_end_time is null or v_end_time <= v_start_time then
      raise exception 'invalid_time_range';
    end if;

    if not v_is_special and (v_course_type_id is null or v_trainer_id is null) then
      raise exception 'slot_incomplete';
    end if;

    if v_is_special then
      if v_title is not null and length(v_title) > 80 then
        raise exception 'title_too_long';
      end if;
    else
      v_title := null;
    end if;

    if v_course_type_id is not null then
      if not exists (
        select 1 from course_types
        where id = v_course_type_id
          and company_id = v_company_id
      ) then
        raise exception 'course_type_company_mismatch';
      end if;

      if exists (
        select 1 from course_type_studios
        where course_type_id = v_course_type_id
      ) and not exists (
        select 1 from course_type_studios
        where course_type_id = v_course_type_id
          and studio_id = target_studio_id
      ) then
        raise exception 'course_type_studio_mismatch';
      end if;
    end if;

    if v_trainer_id is not null and not exists (
      select 1 from contracts c
      where c.trainer_id = v_trainer_id
        and c.company_id = v_company_id
        and c.status = 'active'
        and (c.valid_to is null or c.valid_to >= p_valid_from)
        and (
          not exists (select 1 from contract_studios cs where cs.contract_id = c.id)
          or exists (
            select 1 from contract_studios cs
            where cs.contract_id = c.id
              and cs.studio_id = target_studio_id
          )
        )
    ) then
      raise exception 'trainer_without_active_contract';
    end if;

    insert into course_plan_slots (
      course_plan_id,
      weekday,
      start_time,
      end_time,
      course_type_id,
      trainer_id,
      is_special,
      title
    )
    values (
      v_plan_id,
      v_weekday,
      v_start_time,
      v_end_time,
      v_course_type_id,
      v_trainer_id,
      v_is_special,
      v_title
    );
  end loop;

  return v_plan_id;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- Slot-Listen: Kurstyp/Trainer:in per left join, plus is_special/title
-- ─────────────────────────────────────────────────────────────────

drop function if exists get_plan_slots_detailed(uuid);
create function get_plan_slots_detailed(target_plan_id uuid)
returns table (
  id uuid,
  course_plan_id uuid,
  weekday smallint,
  start_time time,
  end_time time,
  course_type_id uuid,
  course_type_name text,
  course_type_duration_min integer,
  trainer_id uuid,
  trainer_name text,
  trainer_email text,
  is_special boolean,
  title text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
  v_studio_id uuid;
begin
  select s.company_id, cp.studio_id into v_company_id, v_studio_id
  from course_plans cp
  join studios s on s.id = cp.studio_id
  where cp.id = target_plan_id;

  if v_company_id is null then
    return;
  end if;

  if not (
    is_platform_admin()
    or is_company_admin(v_company_id)
    or is_studio_coordinator(v_studio_id)
    or has_active_contract(auth.uid(), v_company_id)
  ) then
    raise exception 'not_authorized';
  end if;

  return query
    select
      sl.id,
      sl.course_plan_id,
      sl.weekday,
      sl.start_time,
      sl.end_time,
      sl.course_type_id,
      ct.name as course_type_name,
      ct.default_duration_min as course_type_duration_min,
      sl.trainer_id,
      p.full_name as trainer_name,
      u.email::text as trainer_email,
      sl.is_special,
      sl.title
    from course_plan_slots sl
    left join course_types ct on ct.id = sl.course_type_id
    left join auth.users u on u.id = sl.trainer_id
    left join profiles p on p.id = sl.trainer_id
    where sl.course_plan_id = target_plan_id
    order by sl.weekday asc, sl.start_time asc, sl.end_time asc;
end;
$$;

drop function if exists get_trainer_studio_slots();
create function get_trainer_studio_slots()
returns table (
  slot_id uuid,
  studio_id uuid,
  studio_name text,
  company_id uuid,
  company_name text,
  course_plan_id uuid,
  plan_valid_from date,
  weekday smallint,
  start_time time,
  end_time time,
  course_type_id uuid,
  course_type_name text,
  scheduled_trainer_id uuid,
  scheduled_trainer_name text,
  is_special boolean,
  title text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    sl.id as slot_id,
    s.id as studio_id,
    s.name as studio_name,
    c.id as company_id,
    c.name as company_name,
    cp.id as course_plan_id,
    cp.valid_from as plan_valid_from,
    sl.weekday,
    sl.start_time,
    sl.end_time,
    sl.course_type_id,
    ct.name as course_type_name,
    sl.trainer_id as scheduled_trainer_id,
    case
      when sl.trainer_id is null then null
      else coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1))
    end as scheduled_trainer_name,
    sl.is_special,
    sl.title
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id and cp.status = 'active'
  join studios s on s.id = cp.studio_id
  join companies c on c.id = s.company_id
  left join course_types ct on ct.id = sl.course_type_id
  left join auth.users u on u.id = sl.trainer_id
  left join profiles p on p.id = sl.trainer_id
  where trainer_cleared_for_studio(auth.uid(), s.id)
  order by sl.weekday asc, sl.start_time asc, s.name asc;
$$;

revoke all on function
  get_plan_slots_detailed(uuid),
  get_trainer_studio_slots(),
  publish_course_plan(uuid, date, jsonb)
from public, anon;

grant execute on function
  get_plan_slots_detailed(uuid),
  get_trainer_studio_slots(),
  publish_course_plan(uuid, date, jsonb)
to authenticated;

notify pgrst, 'reload schema';
