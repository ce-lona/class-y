-- Team Teach im Kursplan, Nacharbeiten (zu 20261129233000_course_plan_team_teach):
--
-- 1. Monitoring: geplante und überfällige Termine eines Team-Teach-Slots zeigen beide Personen
--    (neue Spalten team_teach_partner_id/_name; bei angenommener Vertretung der zweiten Person deren
--    Vertretung).
-- 2. Vertretungen je Person: Beide Trainer:innen eines Team-Teach-Slots können für den Termin
--    eine Vertretung anfragen oder ausschreiben. Ersetzt wird nur die Person, die fragt (bzw. die
--    die Studio-Verwaltung mit p_original_trainer_id angibt); die andere gibt den Kurs weiter.
--    Pro Slot, Datum und Person höchstens eine offene/angenommene Vertretung (bisher: pro Slot und
--    Datum). Die andere Person des Slots kann nicht als Vertretung gefragt werden und keine
--    Ausschreibung übernehmen.
-- 3. Überfällig selbst erledigen: optional p_team_teach_trainer_id. Damit legt der Admin bei
--    „beide“ zusätzlich den Eintrag der zweiten Person an – im bestehenden Team-Teach-Modell
--    (eigener Eintrag mit team_teach_of, angenommene Einladung). Beide werden nach ihrem eigenen
--    Vertrag vergütet. Wer allein gegeben hat (erste oder zweite Person), wird wie bisher über
--    p_trainer_id gewählt.
-- 4. add_session_to_course_plan kopiert beim Neuveröffentlichen team_teach_trainer_id mit, sonst
--    ginge die zweite Person verloren.

-- ─────────────────────────────────────────────────────────────────
-- Vertretungen je Person
-- ─────────────────────────────────────────────────────────────────

drop index if exists substitute_assignments_active_slot_date;
create unique index substitute_assignments_active_slot_date_person
  on substitute_assignments (course_plan_slot_id, date, original_trainer_id)
  where status in ('pending', 'accepted');

drop function if exists request_substitution(uuid, date, uuid, text);
create or replace function request_substitution(
  p_slot_id uuid,
  p_date date,
  p_substitute_trainer_id uuid,
  p_notes text default null,
  p_original_trainer_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
  v_studio_id uuid;
  v_original_trainer_id uuid;
  v_slot_trainer_id uuid;
  v_slot_partner_id uuid;
  v_assignment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select s.company_id, cp.studio_id, sl.trainer_id, sl.team_teach_trainer_id
  into v_company_id, v_studio_id, v_slot_trainer_id, v_slot_partner_id
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  join studios s on s.id = cp.studio_id
  where sl.id = p_slot_id;

  if v_company_id is null then
    raise exception 'slot_not_found';
  end if;

  -- Team Teach im Plan: beide Trainer:innen können für sich eine Vertretung suchen.
  -- Ersetzt wird nur, wer fragt (bzw. wen die Studio-Verwaltung angibt); die andere Person bleibt.
  if p_original_trainer_id is not null then
    if p_original_trainer_id not in (v_slot_trainer_id, coalesce(v_slot_partner_id, v_slot_trainer_id)) then
      raise exception 'invalid_original_trainer';
    end if;
    v_original_trainer_id := p_original_trainer_id;
  elsif v_slot_partner_id is not null and auth.uid() = v_slot_partner_id then
    v_original_trainer_id := v_slot_partner_id;
  else
    v_original_trainer_id := v_slot_trainer_id;
  end if;

  if not (
    auth.uid() = v_original_trainer_id
    or can_manage_studio(v_studio_id)
  ) then
    raise exception 'not_authorized';
  end if;

  if p_date is null then
    raise exception 'date_required';
  end if;

  -- Die andere Person des Team-Teach-Slots gibt den Kurs ohnehin, sie kann nicht vertreten.
  if p_substitute_trainer_id is null
     or p_substitute_trainer_id = v_original_trainer_id
     or p_substitute_trainer_id = v_slot_trainer_id
     or p_substitute_trainer_id is not distinct from v_slot_partner_id then
    raise exception 'invalid_substitute_trainer';
  end if;

  if exists (
    select 1 from substitute_assignments
    where course_plan_slot_id = p_slot_id and date = p_date
      and original_trainer_id = v_original_trainer_id
      and status in ('pending', 'accepted')
  ) then
    raise exception 'substitution_already_exists';
  end if;

  if not exists (
    select 1 from contracts c
    where c.trainer_id = p_substitute_trainer_id
      and c.company_id = v_company_id
      and c.status = 'active'
      and (c.valid_to is null or c.valid_to >= p_date)
  ) then
    raise exception 'substitute_without_active_contract';
  end if;

  insert into substitute_assignments (
    course_plan_slot_id,
    date,
    original_trainer_id,
    substitute_trainer_id,
    status,
    notes,
    requested_by
  )
  values (
    p_slot_id,
    p_date,
    v_original_trainer_id,
    p_substitute_trainer_id,
    'pending',
    nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid()
  )
  returning id into v_assignment_id;

  return v_assignment_id;
end;
$$;

drop function if exists open_substitution(uuid, date, text);
create or replace function open_substitution(
  p_slot_id uuid,
  p_date date,
  p_notes text default null,
  p_original_trainer_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_studio_id uuid;
  v_original_trainer_id uuid;
  v_slot_trainer_id uuid;
  v_slot_partner_id uuid;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select cp.studio_id, sl.trainer_id, sl.team_teach_trainer_id
  into v_studio_id, v_slot_trainer_id, v_slot_partner_id
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  where sl.id = p_slot_id;

  if v_studio_id is null then
    raise exception 'slot_not_found';
  end if;

  -- Team Teach im Plan: beide Trainer:innen können für sich eine Vertretung suchen.
  -- Ersetzt wird nur, wer fragt (bzw. wen die Studio-Verwaltung angibt); die andere Person bleibt.
  if p_original_trainer_id is not null then
    if p_original_trainer_id not in (v_slot_trainer_id, coalesce(v_slot_partner_id, v_slot_trainer_id)) then
      raise exception 'invalid_original_trainer';
    end if;
    v_original_trainer_id := p_original_trainer_id;
  elsif v_slot_partner_id is not null and auth.uid() = v_slot_partner_id then
    v_original_trainer_id := v_slot_partner_id;
  else
    v_original_trainer_id := v_slot_trainer_id;
  end if;
  if not (auth.uid() = v_original_trainer_id or can_manage_studio(v_studio_id)) then
    raise exception 'not_authorized';
  end if;
  if p_date is null or p_date < current_date then
    raise exception 'date_in_past';
  end if;
  if exists (
    select 1 from substitute_assignments
    where course_plan_slot_id = p_slot_id and date = p_date
      and original_trainer_id = v_original_trainer_id
      and status in ('pending', 'accepted')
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
  -- Auch die andere Person eines Team-Teach-Slots kann nicht übernehmen (sie gibt den Kurs schon).
  if v_row.original_trainer_id = auth.uid() or exists (
    select 1 from course_plan_slots sl
    where sl.id = v_row.course_plan_slot_id
      and auth.uid() in (sl.trainer_id, sl.team_teach_trainer_id)
  ) then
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
    -- Die andere Person eines Team-Teach-Slots gibt den Kurs schon, sie sieht die Ausschreibung nicht.
    and auth.uid() is distinct from sl.trainer_id
    and auth.uid() is distinct from sl.team_teach_trainer_id
    and trainer_cleared_for_studio(auth.uid(), s.id, sa.date)
  order by sa.date, sl.start_time;
$$;

revoke all on function
  request_substitution(uuid, date, uuid, text, uuid),
  open_substitution(uuid, date, text, uuid)
from public, anon;
grant execute on function
  request_substitution(uuid, date, uuid, text, uuid),
  open_substitution(uuid, date, text, uuid)
to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- Monitoring: geplante/überfällige Team-Teach-Termine mit beiden Namen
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
  team_teach_lead_name text,
  logged_by_name text,
  team_teach_partner_id uuid,
  team_teach_partner_name text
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
          when sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id
               and sl.team_teach_trainer_id is distinct from cs.trainer_id
               and cs.team_teach_of is null then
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
        end as logged_by_name,
        null::uuid as team_teach_partner_id,
        null::text as team_teach_partner_name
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
        null::text as logged_by_name,
        -- Team Teach im Plan: zweite Person (bzw. ihre angenommene Vertretung)
        eff.partner_id as team_teach_partner_id,
        case when sl.team_teach_trainer_id is not null then
          coalesce(nullif(trim(tp.full_name), ''), split_part(tu.email::text, '@', 1))
        end as team_teach_partner_name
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
      -- Vertretungen gelten je Person (bei Team Teach kann jede:r für sich vertreten werden).
      left join substitute_assignments accepted_sa
        on accepted_sa.course_plan_slot_id = sl.id
        and accepted_sa.date = d
        and accepted_sa.status = 'accepted'
        and accepted_sa.original_trainer_id = sl.trainer_id
      left join lateral (
        select x.* from substitute_assignments x
        where x.course_plan_slot_id = sl.id and x.date = d and x.status = 'pending'
        order by (x.original_trainer_id = sl.trainer_id) desc, x.created_at
        limit 1
      ) pending_sa on true
      left join substitute_assignments partner_sa
        on partner_sa.course_plan_slot_id = sl.id
        and partner_sa.date = d
        and partner_sa.status = 'accepted'
        and partner_sa.original_trainer_id = sl.team_teach_trainer_id
      cross join lateral (
        select coalesce(accepted_sa.substitute_trainer_id, sl.trainer_id) as trainer_id,
               coalesce(partner_sa.substitute_trainer_id, sl.team_teach_trainer_id) as partner_id
      ) eff
      -- Kursspecials dürfen Kurstyp und Trainer:in offen lassen.
      left join course_types ct on ct.id = sl.course_type_id
      left join auth.users u on u.id = eff.trainer_id
      left join profiles p on p.id = eff.trainer_id
      left join auth.users ou on ou.id = sl.trainer_id
      left join profiles op on op.id = sl.trainer_id
      left join auth.users tu on tu.id = eff.partner_id
      left join profiles tp on tp.id = eff.partner_id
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

-- Abrechnung (nicht gemeldete Termine) und Kurs-Ende-Push: Vertretung je Person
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
        when slot_other.is_other then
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
          and (cs.is_substitution or slot_other.is_other)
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
    -- Andere Person als im Plan: nicht die eingeplante Trainer:in, nicht die Team-Teach-Partner:in
    -- des Slots und kein bestätigter Team-Teach-Eintrag.
    cross join lateral (
      select (sl.trainer_id is not null
              and sl.trainer_id <> cs.trainer_id
              and sl.team_teach_trainer_id is distinct from cs.trainer_id
              and cs.team_teach_of is null) as is_other
    ) slot_other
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
      and accepted_sa.original_trainer_id = sl.trainer_id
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
      -- Rundung (Company-Schalter): 45 bis 59 Minuten zählen als volle Stunde.
      when r.rate_model = 'hourly' and cfg.round_45 then
        round(r.rate_amount * billing_hours(
          greatest(0, (extract(epoch from (c.end_time - c.start_time)) / 60)::integer), true), 2)
      when r.rate_model = 'hourly' then
        round(r.rate_amount * extract(epoch from (c.end_time - c.start_time)) / 3600.0, 2)
      when r.rate_model = 'per_minute' then
        round(r.rate_amount * extract(epoch from (c.end_time - c.start_time)) / 60.0, 2)
      else null -- fixed: Monatspauschale, nicht je Kurs
    end as fee
  from combined c
  join auth.users u on u.id = c.trainer_id
  left join profiles p on p.id = c.trainer_id
  cross join (select (billing_rules_for(target_company_id)).round_45 as round_45) cfg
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
  due as (
    select
      sl.id as slot_id,
      (n.ts)::date as d,
      who.person,
      ct.name as course_type_name,
      s.name as studio_name,
      sl.start_time,
      sl.end_time
    from now_local n
    join course_plan_slots sl on sl.weekday = extract(isodow from n.ts)::int
    join course_plans cp on cp.id = sl.course_plan_id
      and cp.status = 'active' and cp.valid_from <= (n.ts)::date
      and (cp.valid_to is null or cp.valid_to >= (n.ts)::date)
    join studios s on s.id = cp.studio_id
    join course_types ct on ct.id = sl.course_type_id
    left join substitute_assignments sa
      on sa.course_plan_slot_id = sl.id and sa.date = (n.ts)::date and sa.status = 'accepted'
      and sa.original_trainer_id = sl.trainer_id
    left join substitute_assignments psa
      on psa.course_plan_slot_id = sl.id and psa.date = (n.ts)::date and psa.status = 'accepted'
      and psa.original_trainer_id = sl.team_teach_trainer_id
    -- Team Teach im Plan: auch die zweite Trainer:in bekommt die Erinnerung.
    cross join lateral (
      values (coalesce(sa.substitute_trainer_id, sl.trainer_id)),
             (coalesce(psa.substitute_trainer_id, sl.team_teach_trainer_id))
    ) as who(person)
    where who.person is not null
      and (n.ts)::time >= sl.end_time + interval '15 minutes'
      and (n.ts)::time < sl.end_time + interval '75 minutes'
      and not exists (
        select 1 from course_sessions cs
        where cs.course_plan_slot_id = sl.id and cs.date = (n.ts)::date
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

-- ─────────────────────────────────────────────────────────────────
-- Überfällig selbst erledigen: bei Team Teach erste, zweite oder beide
-- ─────────────────────────────────────────────────────────────────

drop function if exists resolve_overdue_course(uuid, date, text, uuid, uuid, integer, text);
create or replace function resolve_overdue_course(
  p_slot_id uuid,
  p_date date,
  p_status text,
  p_trainer_id uuid default null,
  p_course_type_id uuid default null,
  p_participant_count integer default null,
  p_notes text default null,
  p_team_teach_trainer_id uuid default null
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
  v_partner_session_id uuid;
  v_partner_review text;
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
       and sa.original_trainer_id = v_slot.trainer_id
     limit 1),
    v_slot.trainer_id
  );
  if v_trainer_id is null then
    raise exception 'trainer_required';
  end if;

  if not trainer_cleared_for_studio(v_trainer_id, v_studio_id, p_date) then
    raise exception 'trainer_not_cleared';
  end if;

  -- „Beide“ bei Team Teach: zweite Person bekommt einen eigenen Eintrag (team_teach_of) wie nach
  -- einer bestätigten Team-Teach-Anfrage und wird nach ihrem eigenen Vertrag vergütet.
  if p_team_teach_trainer_id is not null then
    if p_status <> 'completed' then
      raise exception 'team_teach_not_possible';
    end if;
    if not (course_settings_for((select company_id from studios where id = v_studio_id))).team_teach then
      raise exception 'team_teach_disabled';
    end if;
    if p_team_teach_trainer_id = v_trainer_id then
      raise exception 'team_teach_invalid';
    end if;
    if not trainer_cleared_for_studio(p_team_teach_trainer_id, v_studio_id, p_date) then
      raise exception 'trainer_not_cleared';
    end if;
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

  if p_team_teach_trainer_id is not null then
    insert into course_sessions (
      studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time,
      trainer_id, status, notes, participant_count, logged_by, team_teach_of
    ) values (
      v_studio_id, p_slot_id, v_course_type_id, p_date, v_slot.start_time, v_slot.end_time,
      p_team_teach_trainer_id, 'completed', nullif(trim(coalesce(p_notes, '')), ''),
      p_participant_count, auth.uid(), v_session_id
    )
    returning id, review_status into v_partner_session_id, v_partner_review;

    insert into team_teach_invites (session_id, partner_id, status, partner_session_id, responded_at)
    values (v_session_id, p_team_teach_trainer_id, 'accepted', v_partner_session_id, now());

    if v_partner_review = 'pending' then
      update course_sessions
      set review_status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
      where id = v_partner_session_id;
    end if;
  end if;

  return v_session_id;
end;
$$;

revoke all on function resolve_overdue_course(uuid, date, text, uuid, uuid, integer, text, uuid) from public, anon;
grant execute on function resolve_overdue_course(uuid, date, text, uuid, uuid, integer, text, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- Ad-hoc-Kurs in den Plan übernehmen: beim Neuveröffentlichen die zweite Trainer:in mitkopieren
-- ─────────────────────────────────────────────────────────────────

create or replace function add_session_to_course_plan(
  p_session_id uuid,
  p_weekday smallint,
  p_start_time time,
  p_end_time time,
  p_course_type_id uuid,
  p_trainer_id uuid
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_session course_sessions%rowtype;
  v_plan course_plans%rowtype;
  v_valid_from date;
  v_slot_id uuid;
  v_plan_id uuid;
  v_created boolean := false;
  v_slots jsonb;
  v_count integer;
begin
  select * into v_session from course_sessions where id = p_session_id;
  if not found then
    raise exception 'session_not_found';
  end if;
  if not can_manage_studio(v_session.studio_id) then
    raise exception 'not_authorized';
  end if;
  if v_session.course_plan_slot_id is not null then
    raise exception 'session_not_adhoc';
  end if;
  if p_weekday is null or p_weekday < 1 or p_weekday > 7 then
    raise exception 'invalid_weekday';
  end if;
  if p_start_time is null or p_end_time is null or p_end_time <= p_start_time then
    raise exception 'invalid_time_range';
  end if;
  if p_course_type_id is null or p_trainer_id is null then
    raise exception 'slot_incomplete';
  end if;

  select * into v_plan
  from course_plans
  where studio_id = v_session.studio_id and status = 'active'
  order by valid_from desc, created_at desc
  limit 1;

  -- 1. Passender Slot im aktiven Plan?
  if v_plan.id is not null then
    select sl.id into v_slot_id
    from course_plan_slots sl
    where sl.course_plan_id = v_plan.id
      and not sl.is_special
      and sl.weekday = p_weekday
      and session_matches_plan_slot(
        sl.id, v_session.studio_id,
        -- irgendein Datum mit dem gewünschten Wochentag
        date '2024-01-07' + p_weekday, p_start_time, p_end_time, p_course_type_id
      )
    order by abs(extract(epoch from (sl.start_time - p_start_time))), sl.trainer_id is distinct from p_trainer_id
    limit 1;
  end if;

  -- 2. Sonst Plan um den Slot ergänzen (Archivieren + Neuanlage).
  if v_slot_id is null then
    v_valid_from := greatest(current_date, coalesce(v_plan.valid_from, current_date));

    select coalesce(jsonb_agg(jsonb_build_object(
             'weekday', sl.weekday,
             'start_time', to_char(sl.start_time, 'HH24:MI'),
             'end_time', to_char(sl.end_time, 'HH24:MI'),
             'course_type_id', sl.course_type_id,
             'trainer_id', sl.trainer_id,
             'team_teach_trainer_id', sl.team_teach_trainer_id,
             'team_teach_trainer_id', sl.team_teach_trainer_id,
             'is_special', sl.is_special,
             'title', sl.title
           ) order by sl.weekday, sl.start_time), '[]'::jsonb)
    into v_slots
    from course_plan_slots sl
    where v_plan.id is not null and sl.course_plan_id = v_plan.id;

    v_slots := v_slots || jsonb_build_array(jsonb_build_object(
      'weekday', p_weekday,
      'start_time', to_char(p_start_time, 'HH24:MI'),
      'end_time', to_char(p_end_time, 'HH24:MI'),
      'course_type_id', p_course_type_id,
      'trainer_id', p_trainer_id,
      'is_special', false
    ));

    v_plan_id := publish_course_plan(v_session.studio_id, v_valid_from, v_slots);
    v_created := true;

    select sl.id into v_slot_id
    from course_plan_slots sl
    where sl.course_plan_id = v_plan_id
      and not sl.is_special
      and sl.weekday = p_weekday
      and sl.start_time = date_trunc('minute', p_start_time)::time
      and sl.end_time = date_trunc('minute', p_end_time)::time
      and sl.course_type_id = p_course_type_id
      and sl.trainer_id = p_trainer_id
    limit 1;
  else
    v_plan_id := v_plan.id;
  end if;

  -- 3. Geprüften Kurs und alle passenden offenen Ad-hoc-Kurse zuordnen. Pro Tag und Trainer:in
  -- höchstens ein Kurs je Slot (course_sessions_unique_slot_date_trainer); der geprüfte zuerst.
  with candidates as (
    select distinct on (cs.date, cs.trainer_id) cs.id
    from course_sessions cs
    where cs.studio_id = v_session.studio_id
      and cs.course_plan_slot_id is null
      and (
        cs.id = p_session_id
        or (
          cs.review_status = 'pending'
          and 'adhoc' = any(cs.review_reasons)
          and cs.locked_at is null
          and session_matches_plan_slot(
            v_slot_id, cs.studio_id, cs.date, cs.start_time, cs.end_time, cs.course_type_id
          )
        )
      )
      and not exists (
        select 1 from course_sessions o
        where o.course_plan_slot_id = v_slot_id
          and o.date = cs.date
          and o.trainer_id = cs.trainer_id
      )
    order by cs.date, cs.trainer_id, (cs.id = p_session_id) desc, cs.team_teach_of nulls first, cs.logged_at
  )
  update course_sessions cs
  set course_plan_slot_id = v_slot_id
  from candidates c
  where cs.id = c.id;
  get diagnostics v_count = row_count;

  return jsonb_build_object(
    'plan_id', v_plan_id,
    'slot_id', v_slot_id,
    'plan_created', v_created,
    'valid_from', v_valid_from,
    'assigned_count', v_count
  );
end;
$$;

notify pgrst, 'reload schema';
