-- Überfällige Plan-Termine: Company-Admins und Studio-Admins (Koordination) erledigen einen
-- vergangenen, nicht erfassten Plan-Termin stellvertretend für die Trainer:in – als gegeben
-- (mit geplanter oder anderer Trainer:in, Teilnehmerzahl) oder als ausgefallen.
--
-- Der Eintrag gehört der Trainer:in (trainer_id) und läuft damit ganz normal in Gutschrift,
-- Provision und Lohnexport. logged_by hält fest, wer ihn angelegt hat; die Trainer:in und das
-- Monitoring zeigen „Eingetragen von …“. Weicht der Eintrag vom Plan ab (z. B. andere
-- Trainer:in), gilt er als vom Admin geprüft und muss nicht zusätzlich bestätigt werden.

create or replace function resolve_overdue_course(
  p_slot_id uuid,
  p_date date,
  p_status text,
  p_trainer_id uuid default null,
  p_course_type_id uuid default null,
  p_participant_count integer default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot course_plan_slots%rowtype;
  v_studio_id uuid;
  v_trainer_id uuid;
  v_course_type_id uuid;
  v_session_id uuid;
  v_review_status text;
begin
  select sl.* into v_slot from course_plan_slots sl where sl.id = p_slot_id;
  if not found then
    raise exception 'slot_not_found';
  end if;

  select cp.studio_id into v_studio_id from course_plans cp where cp.id = v_slot.course_plan_id;

  if not (is_platform_admin()
          or is_company_admin((select company_id from studios where id = v_studio_id))
          or is_studio_coordinator(v_studio_id)) then
    raise exception 'not_authorized';
  end if;

  if p_date is null or p_date > current_date then
    raise exception 'not_overdue';
  end if;

  if v_slot.weekday <> extract(isodow from p_date)::smallint or not exists (
    select 1 from course_plans cp
    where cp.id = v_slot.course_plan_id
      and cp.valid_from <= p_date
      and (cp.valid_to is null or cp.valid_to >= p_date)
  ) then
    raise exception 'slot_date_mismatch';
  end if;

  if p_status is null or p_status not in ('completed', 'cancelled') then
    raise exception 'invalid_status';
  end if;

  if exists (
    select 1 from course_sessions cs
    where cs.course_plan_slot_id = p_slot_id and cs.date = p_date
  ) then
    raise exception 'already_logged';
  end if;

  -- Ohne Angabe: angenommene Vertretung, sonst die Trainer:in aus dem Plan.
  v_trainer_id := coalesce(
    p_trainer_id,
    (select sa.substitute_trainer_id from substitute_assignments sa
     where sa.course_plan_slot_id = p_slot_id and sa.date = p_date and sa.status = 'accepted'
     limit 1),
    v_slot.trainer_id
  );
  if v_trainer_id is null then
    raise exception 'trainer_required';
  end if;

  if not trainer_cleared_for_studio(v_trainer_id, v_studio_id, p_date) then
    raise exception 'trainer_not_cleared';
  end if;

  v_course_type_id := coalesce(v_slot.course_type_id, p_course_type_id);
  if v_course_type_id is null then
    raise exception 'course_type_required';
  end if;

  if p_notes is not null and length(p_notes) > 1000 then
    raise exception 'notes_too_long';
  end if;

  insert into course_sessions (
    studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time,
    trainer_id, status, notes, participant_count, logged_by
  ) values (
    v_studio_id, p_slot_id, v_course_type_id, p_date, v_slot.start_time, v_slot.end_time,
    v_trainer_id, p_status, nullif(trim(coalesce(p_notes, '')), ''),
    case when p_status = 'completed' then p_participant_count end,
    auth.uid()
  )
  returning id, review_status into v_session_id, v_review_status;

  -- Der Admin hat die Abweichung selbst eingetragen, also gleich als geprüft markieren.
  if v_review_status = 'pending' then
    update course_sessions
    set review_status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = v_session_id;
  end if;

  return v_session_id;
end;
$$;

revoke all on function resolve_overdue_course(uuid, date, text, uuid, uuid, integer, text) from public, anon;
grant execute on function resolve_overdue_course(uuid, date, text, uuid, uuid, integer, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- „Eingetragen von …“ für Trainer:innen und Monitoring
-- ─────────────────────────────────────────────────────────────────

drop function if exists get_my_course_sessions(date, date);
create function get_my_course_sessions(
  p_from date default null,
  p_to date default null
)
returns table (
  id uuid,
  studio_id uuid,
  studio_name text,
  company_id uuid,
  company_name text,
  course_plan_slot_id uuid,
  course_type_id uuid,
  course_type_name text,
  date date,
  start_time time,
  end_time time,
  trainer_id uuid,
  is_substitution boolean,
  scheduled_trainer_name text,
  status text,
  notes text,
  logged_at timestamptz,
  locked_at timestamptz,
  participant_count integer,
  team_teach_invite_id uuid,
  team_teach_partner_name text,
  team_teach_status text,
  team_teach_lead_name text,
  logged_by_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    cs.id,
    cs.studio_id,
    s.name as studio_name,
    c.id as company_id,
    c.name as company_name,
    cs.course_plan_slot_id,
    coalesce(cs.course_type_id, sl.course_type_id) as course_type_id,
    ct.name as course_type_name,
    cs.date,
    cs.start_time,
    cs.end_time,
    cs.trainer_id,
    cs.is_substitution,
    case
      when cs.team_teach_of is null and sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id then
        coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1))
      else null
    end as scheduled_trainer_name,
    cs.status,
    cs.notes,
    cs.logged_at,
    cs.locked_at,
    cs.participant_count,
    tti.id as team_teach_invite_id,
    case when tti.id is not null then
      coalesce(nullif(trim(pp.full_name), ''), split_part(pu.email::text, '@', 1))
    end as team_teach_partner_name,
    tti.status as team_teach_status,
    case when cs.team_teach_of is not null then
      coalesce(nullif(trim(lp.full_name), ''), split_part(lu.email::text, '@', 1))
    end as team_teach_lead_name,
    case when cs.logged_by is not null and cs.logged_by <> cs.trainer_id and cs.team_teach_of is null then
      coalesce(nullif(trim(gp.full_name), ''), split_part(gu.email::text, '@', 1))
    end as logged_by_name
  from course_sessions cs
  join studios s on s.id = cs.studio_id
  join companies c on c.id = s.company_id
  left join course_plan_slots sl on sl.id = cs.course_plan_slot_id
  left join course_types ct on ct.id = coalesce(cs.course_type_id, sl.course_type_id)
  left join auth.users su on su.id = sl.trainer_id
  left join profiles sp on sp.id = sl.trainer_id
  left join team_teach_invites tti on tti.session_id = cs.id
  left join auth.users pu on pu.id = tti.partner_id
  left join profiles pp on pp.id = tti.partner_id
  left join course_sessions lead on lead.id = cs.team_teach_of
  left join auth.users lu on lu.id = lead.trainer_id
  left join profiles lp on lp.id = lead.trainer_id
  left join auth.users gu on gu.id = cs.logged_by
  left join profiles gp on gp.id = cs.logged_by
  where cs.trainer_id = auth.uid()
    and (p_from is null or cs.date >= p_from)
    and (p_to is null or cs.date <= p_to)
  order by cs.date desc, cs.start_time desc, cs.logged_at desc;
$$;

revoke all on function get_my_course_sessions(date, date) from public, anon;
grant execute on function get_my_course_sessions(date, date) to authenticated;

drop function if exists get_company_monitoring(uuid, date, date, uuid);
create function get_company_monitoring(
  target_company_id uuid,
  p_from date,
  p_to date,
  p_studio_id uuid default null
)
returns table (
  row_key text,
  session_id uuid,
  course_plan_slot_id uuid,
  studio_id uuid,
  studio_name text,
  course_date date,
  start_time time,
  end_time time,
  course_type_id uuid,
  course_type_name text,
  trainer_id uuid,
  trainer_name text,
  trainer_email text,
  scheduled_trainer_name text,
  is_substitution boolean,
  is_ad_hoc boolean,
  status text,
  notes text,
  employment_type text,
  rate_model text,
  rate_amount numeric,
  pending_substitute_name text,
  participant_count integer,
  review_status text,
  review_reasons text[],
  is_special boolean,
  slot_title text,
  team_teach_lead_name text,
  logged_by_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_full_admin boolean;
begin
  v_is_full_admin := is_platform_admin() or is_company_admin(target_company_id);

  if not (v_is_full_admin or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  if not v_is_full_admin and p_studio_id is not null and not is_studio_coordinator(p_studio_id) then
    raise exception 'not_authorized';
  end if;

  if p_from is null or p_to is null or p_to < p_from or (p_to - p_from) > 366 then
    raise exception 'invalid_date_range';
  end if;

  return query
    with allowed_studios as (
      select s.id, s.name
      from studios s
      where s.company_id = target_company_id
        and (p_studio_id is null or s.id = p_studio_id)
        and (v_is_full_admin or is_studio_coordinator(s.id))
    ),
    logged as (
      select
        'session:' || cs.id::text as row_key,
        cs.id as session_id,
        cs.course_plan_slot_id,
        cs.studio_id,
        s.name as studio_name,
        cs.date as course_date,
        cs.start_time,
        cs.end_time,
        coalesce(cs.course_type_id, sl.course_type_id) as course_type_id,
        coalesce(ct.name, 'Ad-hoc') as course_type_name,
        cs.trainer_id,
        p.full_name as trainer_name,
        u.email::text as trainer_email,
        case
          when sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id then
            coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1))
          else null
        end as scheduled_trainer_name,
        (cs.is_substitution and cs.team_teach_of is null) as is_substitution,
        (cs.course_plan_slot_id is null) as is_ad_hoc,
        cs.status,
        cs.notes,
        ct_rate.employment_type,
        ct_rate.rate_model,
        ct_rate.rate_amount,
        null::text as pending_substitute_name,
        cs.participant_count,
        cs.review_status,
        cs.review_reasons,
        coalesce(sl.is_special, false) as is_special,
        sl.title as slot_title,
        case when cs.team_teach_of is not null then
          coalesce(nullif(trim(lp.full_name), ''), split_part(lu.email::text, '@', 1))
        end as team_teach_lead_name,
        case when cs.logged_by is not null and cs.logged_by <> cs.trainer_id and cs.team_teach_of is null then
          coalesce(nullif(trim(gp.full_name), ''), split_part(gu.email::text, '@', 1))
        end as logged_by_name
      from course_sessions cs
      join allowed_studios s on s.id = cs.studio_id
      left join course_plan_slots sl on sl.id = cs.course_plan_slot_id
      left join course_types ct on ct.id = coalesce(cs.course_type_id, sl.course_type_id)
      join auth.users u on u.id = cs.trainer_id
      left join profiles p on p.id = cs.trainer_id
      left join auth.users su on su.id = sl.trainer_id
      left join profiles sp on sp.id = sl.trainer_id
      left join course_sessions lead on lead.id = cs.team_teach_of
      left join auth.users lu on lu.id = lead.trainer_id
      left join profiles lp on lp.id = lead.trainer_id
      left join auth.users gu on gu.id = cs.logged_by
      left join profiles gp on gp.id = cs.logged_by
      left join lateral (
        select c.employment_type, c.rate_model, c.rate_amount
        from contracts c
        where c.trainer_id = cs.trainer_id
          and c.company_id = target_company_id
          and c.status in ('active', 'ended')
          and c.valid_from <= cs.date
          and (c.valid_to is null or c.valid_to >= cs.date)
        order by (c.status = 'active') desc, c.valid_from desc, c.created_at desc
        limit 1
      ) ct_rate on true
      where cs.date between p_from and p_to
    ),
    unlogged_planned as (
      select
        'slot:' || sl.id::text || ':' || d::text as row_key,
        null::uuid as session_id,
        sl.id as course_plan_slot_id,
        s.id as studio_id,
        s.name as studio_name,
        d as course_date,
        sl.start_time,
        sl.end_time,
        sl.course_type_id,
        ct.name as course_type_name,
        eff.trainer_id,
        p.full_name as trainer_name,
        u.email::text as trainer_email,
        case
          when accepted_sa.id is not null then
            coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1))
          else null
        end as scheduled_trainer_name,
        (accepted_sa.id is not null) as is_substitution,
        false as is_ad_hoc,
        case
          when d < current_date then 'overdue'
          else 'planned'
        end as status,
        coalesce(accepted_sa.notes, pending_sa.notes) as notes,
        ct_rate.employment_type,
        ct_rate.rate_model,
        ct_rate.rate_amount,
        case
          when pending_sa.id is not null then
            coalesce(nullif(trim(pp.full_name), ''), split_part(pu.email::text, '@', 1))
          else null
        end as pending_substitute_name,
        null::integer as participant_count,
        null::text as review_status,
        '{}'::text[] as review_reasons,
        sl.is_special,
        sl.title as slot_title,
        null::text as team_teach_lead_name,
        null::text as logged_by_name
      from generate_series(p_from, p_to, interval '1 day') as gs(day_ts)
      cross join lateral (select gs.day_ts::date as d) day_row
      join allowed_studios s on true
      join lateral (
        select cp.id
        from course_plans cp
        where cp.studio_id = s.id
          and cp.valid_from <= d
          and (cp.valid_to is null or cp.valid_to >= d)
        order by (cp.status = 'active') desc, cp.valid_from desc, cp.created_at desc
        limit 1
      ) active_cp on true
      join course_plan_slots sl
        on sl.course_plan_id = active_cp.id
        and sl.weekday = extract(isodow from d)::smallint
      left join substitute_assignments accepted_sa
        on accepted_sa.course_plan_slot_id = sl.id
        and accepted_sa.date = d
        and accepted_sa.status = 'accepted'
      left join substitute_assignments pending_sa
        on pending_sa.course_plan_slot_id = sl.id
        and pending_sa.date = d
        and pending_sa.status = 'pending'
      cross join lateral (
        select coalesce(accepted_sa.substitute_trainer_id, sl.trainer_id) as trainer_id
      ) eff
      -- Kursspecials dürfen Kurstyp und Trainer:in offen lassen.
      left join course_types ct on ct.id = sl.course_type_id
      left join auth.users u on u.id = eff.trainer_id
      left join profiles p on p.id = eff.trainer_id
      left join auth.users ou on ou.id = sl.trainer_id
      left join profiles op on op.id = sl.trainer_id
      left join auth.users pu on pu.id = pending_sa.substitute_trainer_id
      left join profiles pp on pp.id = pending_sa.substitute_trainer_id
      left join lateral (
        select c.employment_type, c.rate_model, c.rate_amount
        from contracts c
        where c.trainer_id = eff.trainer_id
          and c.company_id = target_company_id
          and c.status in ('active', 'ended')
          and c.valid_from <= d
          and (c.valid_to is null or c.valid_to >= d)
        order by (c.status = 'active') desc, c.valid_from desc, c.created_at desc
        limit 1
      ) ct_rate on true
      where not exists (
        select 1
        from course_sessions cs
        where cs.course_plan_slot_id = sl.id
          and cs.date = d
      )
    )
    select *
    from (
      select * from logged
      union all
      select * from unlogged_planned
    ) combined
    order by combined.course_date asc, combined.start_time asc, combined.studio_name asc;
end;
$$;

revoke all on function get_company_monitoring(uuid, date, date, uuid) from public, anon;
grant execute on function get_company_monitoring(uuid, date, date, uuid) to authenticated;

notify pgrst, 'reload schema';
