-- Prüfliste: Kurse, die vom veröffentlichten Kursplan abweichen, prüft das Studio.
--
-- Eingeschaltet je Company (company_course_settings.review_deviations). Gilt nur an Tagen, für
-- die das Studio einen Kursplan hat. Beim Eintragen bzw. Ändern berechnet ein Trigger die Gründe:
--   * adhoc       Kurs ohne Plan-Slot
--   * trainer     andere Trainer:in als im Plan (ohne angenommene Vertretungsanfrage)
--   * type        anderer Kurstyp als im Plan
--   * time        Beginn oder Ende weicht um mehr als review_time_tolerance_min ab
--   * team_teach  zweite Trainer:in (Team Teach)
-- Ein befülltes Kursspecial (Slot ohne Trainer:in/Kurstyp) ist keine Abweichung.
-- Mit Gründen steht der Kurs auf review_status = 'pending'. Company-Admins und Studio-Admins
-- des Studios bestätigen ('approved') oder lehnen ab ('rejected'). Abgelehnte Kurse werden
-- nicht abgerechnet, ungeprüfte je nach review_hold_unreviewed erst nach der Prüfung.

alter table course_sessions
  add column review_status text check (review_status in ('pending', 'approved', 'rejected')),
  add column review_reasons text[] not null default '{}',
  add column review_note text check (review_note is null or length(review_note) <= 500),
  add column reviewed_by uuid references profiles(id) on delete set null,
  add column reviewed_at timestamptz;

create index course_sessions_review_pending_idx on course_sessions (studio_id, date)
  where review_status = 'pending';

-- Gründe für eine Session (leer = planmäßig oder Prüfung aus / kein Plan an dem Tag).
create or replace function course_session_review_reasons(
  p_studio_id uuid,
  p_slot_id uuid,
  p_date date,
  p_start time,
  p_end time,
  p_course_type_id uuid,
  p_trainer_id uuid,
  p_team_teach_of uuid
)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  v_settings company_course_settings;
  v_slot course_plan_slots%rowtype;
  v_reasons text[] := '{}';
begin
  select (course_settings_for(s.company_id)).* into v_settings
  from studios s where s.id = p_studio_id;

  if v_settings.company_id is null or not v_settings.review_deviations then
    return '{}';
  end if;

  if not exists (
    select 1 from course_plans cp
    where cp.studio_id = p_studio_id
      and cp.valid_from <= p_date
      and (cp.valid_to is null or cp.valid_to >= p_date)
  ) then
    return '{}';
  end if;

  if p_slot_id is null then
    return array['adhoc'];
  end if;

  select * into v_slot from course_plan_slots where id = p_slot_id;
  if not found then
    return array['adhoc'];
  end if;

  if p_team_teach_of is not null then
    v_reasons := array_append(v_reasons, 'team_teach');
  elsif v_slot.trainer_id is not null
        and v_slot.trainer_id <> p_trainer_id
        and not exists (
          select 1 from substitute_assignments sa
          where sa.course_plan_slot_id = p_slot_id
            and sa.date = p_date
            and sa.status = 'accepted'
            and sa.substitute_trainer_id = p_trainer_id
        ) then
    v_reasons := array_append(v_reasons, 'trainer');
  end if;

  if v_slot.course_type_id is not null and p_course_type_id is distinct from v_slot.course_type_id then
    v_reasons := array_append(v_reasons, 'type');
  end if;

  if abs(extract(epoch from (p_start - v_slot.start_time)) / 60) > v_settings.review_time_tolerance_min
     or abs(extract(epoch from (p_end - v_slot.end_time)) / 60) > v_settings.review_time_tolerance_min then
    v_reasons := array_append(v_reasons, 'time');
  end if;

  return v_reasons;
end;
$$;

create or replace function set_course_session_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_reasons text[];
begin
  -- Ausgefallene Kurse werden nicht abgerechnet, also nichts zu prüfen.
  if new.status <> 'completed' then
    new.review_reasons := '{}';
    new.review_status := null;
    new.review_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    return new;
  end if;

  v_reasons := course_session_review_reasons(
    new.studio_id, new.course_plan_slot_id, new.date, new.start_time, new.end_time,
    new.course_type_id, new.trainer_id, new.team_teach_of
  );

  if tg_op = 'UPDATE'
     and new.studio_id is not distinct from old.studio_id
     and new.course_plan_slot_id is not distinct from old.course_plan_slot_id
     and new.date is not distinct from old.date
     and new.start_time is not distinct from old.start_time
     and new.end_time is not distinct from old.end_time
     and new.course_type_id is not distinct from old.course_type_id
     and new.trainer_id is not distinct from old.trainer_id
     and new.status is not distinct from old.status then
    -- Nichts Prüfrelevantes geändert: Entscheidung bleibt bestehen.
    return new;
  end if;

  new.review_reasons := v_reasons;
  if cardinality(v_reasons) = 0 then
    new.review_status := null;
  else
    new.review_status := 'pending';
  end if;
  new.review_note := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end;
$$;

-- Prüffelder setzen nur Trigger und review_course_sessions, nie der Client direkt.
create or replace function guard_course_session_review()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.review_status is distinct from old.review_status
    or new.review_note is distinct from old.review_note
    or new.reviewed_by is distinct from old.reviewed_by
    or new.reviewed_at is distinct from old.reviewed_at
  ) and pg_trigger_depth() = 1 then
    raise exception 'review_readonly';
  end if;
  return new;
end;
$$;

revoke all on function
  course_session_review_reasons(uuid, uuid, date, time, time, uuid, uuid, uuid),
  set_course_session_review(),
  guard_course_session_review()
from public, anon, authenticated;

-- Reihenfolge: Trigger laufen alphabetisch. „course_sessions_derive_fields“ (Kurstyp aus dem
-- Slot) muss vor „course_sessions_review“ laufen; der Guard vor beiden (nur UPDATE).
create trigger course_sessions_a_guard_review
  before update on course_sessions
  for each row execute function guard_course_session_review();

create trigger course_sessions_review
  before insert or update on course_sessions
  for each row execute function set_course_session_review();

-- ─────────────────────────────────────────────────────────────────
-- RPCs für Admins und Studio-Admins
-- ─────────────────────────────────────────────────────────────────

create or replace function get_course_reviews(
  target_company_id uuid,
  p_status text default 'pending',
  p_from date default null,
  p_to date default null
)
returns table (
  session_id uuid,
  studio_id uuid,
  studio_name text,
  course_date date,
  start_time time,
  end_time time,
  course_type_name text,
  trainer_id uuid,
  trainer_name text,
  status text,
  notes text,
  participant_count integer,
  review_status text,
  review_reasons text[],
  review_note text,
  reviewed_at timestamptz,
  reviewer_name text,
  plan_start_time time,
  plan_end_time time,
  plan_course_type_name text,
  plan_trainer_name text,
  plan_is_special boolean,
  team_teach_lead_name text,
  logged_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_full boolean := is_platform_admin() or is_company_admin(target_company_id);
begin
  if not (v_full or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;
  if p_status is not null and p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'invalid_status';
  end if;

  return query
    select
      cs.id,
      s.id,
      s.name,
      cs.date,
      cs.start_time,
      cs.end_time,
      ct.name,
      cs.trainer_id,
      coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)),
      cs.status,
      cs.notes,
      cs.participant_count,
      cs.review_status,
      cs.review_reasons,
      cs.review_note,
      cs.reviewed_at,
      coalesce(nullif(trim(rp.full_name), ''), split_part(ru.email::text, '@', 1)),
      sl.start_time,
      sl.end_time,
      sct.name,
      case when sl.trainer_id is not null then
        coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1))
      end,
      coalesce(sl.is_special, false),
      case when cs.team_teach_of is not null then
        coalesce(nullif(trim(lp.full_name), ''), split_part(lu.email::text, '@', 1))
      end,
      cs.logged_at
    from course_sessions cs
    join studios s on s.id = cs.studio_id
    left join course_types ct on ct.id = cs.course_type_id
    join auth.users u on u.id = cs.trainer_id
    left join profiles p on p.id = cs.trainer_id
    left join auth.users ru on ru.id = cs.reviewed_by
    left join profiles rp on rp.id = cs.reviewed_by
    left join course_plan_slots sl on sl.id = cs.course_plan_slot_id
    left join course_types sct on sct.id = sl.course_type_id
    left join auth.users su on su.id = sl.trainer_id
    left join profiles sp on sp.id = sl.trainer_id
    left join course_sessions lead on lead.id = cs.team_teach_of
    left join auth.users lu on lu.id = lead.trainer_id
    left join profiles lp on lp.id = lead.trainer_id
    where s.company_id = target_company_id
      and (v_full or is_studio_coordinator(s.id))
      and cs.review_status is not null
      and (p_status is null or cs.review_status = p_status)
      and (p_from is null or cs.date >= p_from)
      and (p_to is null or cs.date <= p_to)
    order by cs.date asc, cs.start_time asc, s.name asc;
end;
$$;

-- Bestätigen oder ablehnen, auch mehrere auf einmal. Gibt die Anzahl geänderter Kurse zurück.
create or replace function review_course_sessions(
  p_session_ids uuid[],
  p_decision text,
  p_note text default null
)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'invalid_decision';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'note_too_long';
  end if;
  if exists (
    select 1 from course_sessions cs
    join studios s on s.id = cs.studio_id
    where cs.id = any(p_session_ids)
      and not (is_platform_admin() or is_company_admin(s.company_id) or is_studio_coordinator(s.id))
  ) then
    raise exception 'not_authorized';
  end if;

  update course_sessions
  set review_status = p_decision,
      review_note = nullif(trim(coalesce(p_note, '')), ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = any(p_session_ids)
    and review_status is not null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function
  get_course_reviews(uuid, text, date, date),
  review_course_sessions(uuid[], text, text)
from public, anon;

grant execute on function
  get_course_reviews(uuid, text, date, date),
  review_course_sessions(uuid[], text, text)
to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- Monitoring: Teilnehmerzahl, Prüfstatus, Kursspecials, Team Teach
-- ─────────────────────────────────────────────────────────────────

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
  team_teach_lead_name text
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
        end as team_teach_lead_name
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
        null::text as team_teach_lead_name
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

-- ─────────────────────────────────────────────────────────────────
-- Abrechnung: abgelehnte und (je nach Einstellung) ungeprüfte Kurse nicht abrechnen
-- ─────────────────────────────────────────────────────────────────

create or replace function billing_export_rows(
  target_company_id uuid,
  p_from date,
  p_to date,
  p_studio_ids uuid[],
  p_trainer_id uuid
)
returns table (
  row_key text,
  session_id uuid,
  studio_id uuid,
  studio_name text,
  course_date date,
  start_time time,
  end_time time,
  duration_min integer,
  course_type_name text,
  trainer_id uuid,
  trainer_name text,
  trainer_email text,
  trainer_kleinunternehmer boolean,
  category text,
  substituted_trainer_name text,
  is_ad_hoc boolean,
  notes text,
  employment_type text,
  rate_model text,
  rate_amount numeric,
  fee numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with allowed_studios as (
    select s.id, s.name
    from studios s
    where s.company_id = target_company_id
      and s.id = any(p_studio_ids)
  ),
  logged as (
    select
      'session:' || cs.id::text as row_key,
      cs.id as session_id,
      cs.studio_id,
      s.name as studio_name,
      cs.date as course_date,
      cs.start_time,
      cs.end_time,
      coalesce(ct.name, 'Ad-hoc') as course_type_name,
      cs.trainer_id,
      case
        when sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id then
          coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1))
        else null
      end as substituted_trainer_name,
      case
        when cs.status = 'cancelled' then 'cancelled'
        -- Prüfliste: abgelehnte Abweichungen werden nie, ungeprüfte je nach Einstellung
        -- (noch) nicht abgerechnet.
        when cs.review_status = 'rejected' then 'rejected'
        when cs.review_status = 'pending'
          and (course_settings_for(target_company_id)).review_hold_unreviewed then 'review_pending'
        when cs.status = 'completed'
          and (cs.is_substitution or (sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id))
          then 'substitution'
        when cs.status = 'completed' then 'given'
        else 'not_logged'
      end as category,
      (cs.course_plan_slot_id is null) as is_ad_hoc,
      cs.notes
    from course_sessions cs
    join allowed_studios s on s.id = cs.studio_id
    left join course_plan_slots sl on sl.id = cs.course_plan_slot_id
    left join course_types ct on ct.id = coalesce(cs.course_type_id, sl.course_type_id)
    left join auth.users su on su.id = sl.trainer_id
    left join profiles sp on sp.id = sl.trainer_id
    where cs.date between p_from and p_to
      and (p_trainer_id is null or cs.trainer_id = p_trainer_id)
      -- vorab erfasste, noch nicht stattgefundene Kurse gehören nicht in die Abrechnung
      and (cs.status <> 'planned' or cs.date < current_date)
  ),
  unlogged_past as (
    select
      'slot:' || sl.id::text || ':' || d::text as row_key,
      null::uuid as session_id,
      s.id as studio_id,
      s.name as studio_name,
      d as course_date,
      sl.start_time,
      sl.end_time,
      ct.name as course_type_name,
      eff.trainer_id,
      case
        when accepted_sa.id is not null then
          coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1))
        else null
      end as substituted_trainer_name,
      'not_logged'::text as category,
      false as is_ad_hoc,
      accepted_sa.notes
    from generate_series(p_from, least(p_to, current_date - 1), interval '1 day') as gs(day_ts)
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
    cross join lateral (
      select coalesce(accepted_sa.substitute_trainer_id, sl.trainer_id) as trainer_id
    ) eff
    join course_types ct on ct.id = sl.course_type_id
    left join auth.users ou on ou.id = sl.trainer_id
    left join profiles op on op.id = sl.trainer_id
    where (p_trainer_id is null or eff.trainer_id = p_trainer_id)
      and not exists (
        select 1
        from course_sessions cs
        where cs.course_plan_slot_id = sl.id
          and cs.date = d
      )
  ),
  combined as (
    select * from logged
    union all
    select * from unlogged_past
  )
  select
    c.row_key,
    c.session_id,
    c.studio_id,
    c.studio_name,
    c.course_date,
    c.start_time,
    c.end_time,
    greatest(0, (extract(epoch from (c.end_time - c.start_time)) / 60)::integer) as duration_min,
    c.course_type_name,
    c.trainer_id,
    coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)) as trainer_name,
    u.email::text as trainer_email,
    coalesce(p.kleinunternehmer, false) as trainer_kleinunternehmer,
    c.category,
    c.substituted_trainer_name,
    c.is_ad_hoc,
    c.notes,
    r.employment_type,
    r.rate_model,
    r.rate_amount,
    case
      when c.category not in ('given', 'substitution') or r.rate_model is null then null
      when r.rate_model = 'per_course' then round(r.rate_amount, 2)
      when r.rate_model = 'hourly' then
        round(r.rate_amount * extract(epoch from (c.end_time - c.start_time)) / 3600.0, 2)
      when r.rate_model = 'per_minute' then
        round(r.rate_amount * extract(epoch from (c.end_time - c.start_time)) / 60.0, 2)
      else null -- fixed: Monatspauschale, nicht je Kurs
    end as fee
  from combined c
  join auth.users u on u.id = c.trainer_id
  left join profiles p on p.id = c.trainer_id
  left join lateral (
    select ct.employment_type, ct.rate_model, ct.rate_amount
    from contracts ct
    where ct.trainer_id = c.trainer_id
      and ct.company_id = target_company_id
      and ct.status in ('active', 'ended')
      and ct.valid_from <= c.course_date
      and (ct.valid_to is null or ct.valid_to >= c.course_date)
    order by (ct.status = 'active') desc, ct.valid_from desc, ct.created_at desc
    limit 1
  ) r on true
  order by trainer_name asc, c.studio_name asc, c.course_date asc, c.start_time asc;
$$;

revoke all on function billing_export_rows(uuid, date, date, uuid[], uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
