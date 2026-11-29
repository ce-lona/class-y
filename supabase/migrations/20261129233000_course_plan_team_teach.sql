-- Team Teach im Kursplan: ein Slot kann optional eine zweite Trainer:in haben
-- (course_plan_slots.team_teach_trainer_id), z. B. So 17:00 BODY PUMP mit Brit und Kay.
--
-- Wer im Slot steht, wird wie bisher bezahlt. Gespeichert wird dabei nichts Neues: Jede:r hat
-- einen eigenen Eintrag (course_sessions), entweder selbst eingetragen oder über die bestehende
-- Team-Teach-Anfrage (team_teach_of). Beide werden nach ihrem eigenen Vertrag vergütet.
--
-- Abgleich mit dem Plan:
--   * Beide Personen des Slots gelten als eingeplant: keine Vertretung, kein Prüfgrund
--     „Andere Trainer:in“, wenn eine der beiden den Slot einträgt.
--   * Bestätigtes Team Teach zwischen den beiden ist kein Prüfgrund „Team Teach“. Eine dritte
--     Person bleibt Vertretung bzw. Team-Teach-Abweichung.
--   * Überfällig ist der Termin nur, solange niemand ihn eingetragen hat (unverändert: ein
--     Eintrag pro Slot und Datum reicht).
--   * Hat nur eine:r eingetragen, zählt der Kurs als gegeben, die andere Person wird erst mit
--     eigenem Eintrag oder bestätigter Team-Teach-Anfrage vergütet – wie beim bisherigen
--     Team Teach. Die App schlägt beim Eintragen die Partner:in aus dem Plan als „Team Teach mit“
--     vor, damit sie die Anfrage nur noch bestätigen muss.
--
-- Nur möglich, wenn die Company Team Teach erlaubt (company_course_settings.team_teach).
-- Änderungen laufen wie alle Slot-Änderungen über Archivieren + Neuanlage (publish_course_plan).

alter table course_plan_slots
  add column team_teach_trainer_id uuid references profiles(id) on delete set null;

alter table course_plan_slots
  add constraint course_plan_slots_team_teach_valid
    check (team_teach_trainer_id is null
           or (trainer_id is not null and team_teach_trainer_id <> trainer_id));

create index course_plan_slots_team_teach_trainer_idx on course_plan_slots (team_teach_trainer_id)
  where team_teach_trainer_id is not null;

-- Direktes Schreiben (ohne RPC): auch die zweite Trainer:in braucht einen aktiven Vertrag.
drop policy if exists "course_plan_slots: company_admin/platform_admin" on course_plan_slots;
create policy "course_plan_slots: company_admin/platform_admin"
  on course_plan_slots for all
  using (
    is_platform_admin() or
    is_company_admin(company_id_for_plan(course_plan_id))
  )
  with check (
    is_platform_admin() or (
      is_company_admin(company_id_for_plan(course_plan_id)) and
      has_active_contract(trainer_id, company_id_for_plan(course_plan_id)) and
      (team_teach_trainer_id is null
       or has_active_contract(team_teach_trainer_id, company_id_for_plan(course_plan_id)))
    )
  );

-- ─────────────────────────────────────────────────────────────────
-- Plan veröffentlichen und lesen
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
  v_partner_id uuid;
  v_team_teach_allowed boolean;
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

  v_team_teach_allowed := (course_settings_for(v_company_id)).team_teach;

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
    v_partner_id := nullif(v_slot->>'team_teach_trainer_id', '')::uuid;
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

    -- Team Teach im Plan: zweite Trainer:in, nur wenn die Company Team Teach erlaubt.
    if v_partner_id is not null then
      if not v_team_teach_allowed then
        raise exception 'team_teach_disabled';
      end if;
      if v_trainer_id is null or v_partner_id = v_trainer_id then
        raise exception 'team_teach_invalid';
      end if;
      if not exists (
        select 1 from contracts c
        where c.trainer_id = v_partner_id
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
    end if;

    insert into course_plan_slots (
      course_plan_id,
      weekday,
      start_time,
      end_time,
      course_type_id,
      trainer_id,
      team_teach_trainer_id,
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
      v_partner_id,
      v_is_special,
      v_title
    );
  end loop;

  return v_plan_id;
end;
$$;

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
  title text,
  team_teach_trainer_id uuid,
  team_teach_trainer_name text,
  team_teach_trainer_email text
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
      sl.title,
      sl.team_teach_trainer_id,
      tp.full_name as team_teach_trainer_name,
      tu.email::text as team_teach_trainer_email
    from course_plan_slots sl
    left join course_types ct on ct.id = sl.course_type_id
    left join auth.users u on u.id = sl.trainer_id
    left join profiles p on p.id = sl.trainer_id
    left join auth.users tu on tu.id = sl.team_teach_trainer_id
    left join profiles tp on tp.id = sl.team_teach_trainer_id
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
  title text,
  team_teach_trainer_id uuid,
  team_teach_trainer_name text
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
    sl.title,
    sl.team_teach_trainer_id,
    case
      when sl.team_teach_trainer_id is null then null
      else coalesce(nullif(trim(tp.full_name), ''), split_part(tu.email::text, '@', 1))
    end as team_teach_trainer_name
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id and cp.status = 'active'
  join studios s on s.id = cp.studio_id
  join companies c on c.id = s.company_id
  left join course_types ct on ct.id = sl.course_type_id
  left join auth.users u on u.id = sl.trainer_id
  left join profiles p on p.id = sl.trainer_id
  left join auth.users tu on tu.id = sl.team_teach_trainer_id
  left join profiles tp on tp.id = sl.team_teach_trainer_id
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

-- ─────────────────────────────────────────────────────────────────
-- Abgleich Eintrag ↔ Plan: Vertretung, Prüfliste, Abrechnung, Erinnerung
-- ─────────────────────────────────────────────────────────────────

create or replace function derive_course_session_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot_trainer_id uuid;
  v_slot_partner_id uuid;
  v_slot_course_type_id uuid;
  v_found boolean := false;
begin
  if tg_op = 'INSERT' and new.logged_by is null then
    new.logged_by := auth.uid();
  end if;

  if new.course_plan_slot_id is not null then
    select sl.trainer_id, sl.team_teach_trainer_id, sl.course_type_id, true
    into v_slot_trainer_id, v_slot_partner_id, v_slot_course_type_id, v_found
    from course_plan_slots sl
    where sl.id = new.course_plan_slot_id;

    if v_found then
      -- Beide Trainer:innen eines Team-Teach-Slots sind eingeplant: keine Vertretung.
      new.is_substitution := v_slot_trainer_id is not null
        and new.trainer_id <> v_slot_trainer_id
        and new.trainer_id is distinct from v_slot_partner_id
        and new.team_teach_of is null;
      if new.course_type_id is null then
        new.course_type_id := v_slot_course_type_id;
      end if;
      if new.course_type_id is null then
        raise exception 'course_type_required';
      end if;
    end if;
  end if;

  if new.team_teach_of is not null then
    new.is_substitution := false;
  end if;

  return new;
end;
$$;

revoke all on function derive_course_session_fields() from public, anon, authenticated;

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
    -- Team Teach laut Plan (beide stehen im Slot) ist keine Abweichung.
    if not (v_slot.team_teach_trainer_id is not null
            and p_trainer_id in (v_slot.trainer_id, v_slot.team_teach_trainer_id)) then
      v_reasons := array_append(v_reasons, 'team_teach');
    end if;
  elsif v_slot.trainer_id is not null
        and v_slot.trainer_id <> p_trainer_id
        and v_slot.team_teach_trainer_id is distinct from p_trainer_id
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

revoke all on function course_session_review_reasons(uuid, uuid, date, time, time, uuid, uuid, uuid)
from public, anon, authenticated;

-- Abrechnung: Team-Teach-Partner:in des Slots bzw. bestätigtes Team Teach ist keine Vertretung
-- (Kategorie „given“ statt „substitution“, kein „Vertretung für …“). Betrag unverändert.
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
    -- Team Teach im Plan: auch die zweite Trainer:in bekommt die Erinnerung.
    cross join lateral (
      values (coalesce(sa.substitute_trainer_id, sl.trainer_id)), (sl.team_teach_trainer_id)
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

notify pgrst, 'reload schema';
