-- Team Teach: „Nicht gegeben“ statt „Ausgefallen“.
--
-- Bei einem Team-Teach-Slot (zwei Trainer:innen im Plan) hat jede Person ihren eigenen Eintrag.
-- Trägt eine Person ihren Termin als nicht gegeben ein (status 'cancelled', in der Trainer-Sicht
-- jetzt „Nicht gegeben“), findet der Kurs mit der anderen Person trotzdem statt. Ausgefallen ist
-- der Termin erst, wenn ihn niemand gegeben hat.
--
--   • team_teach_open_trainer(slot, datum): Eine Person hat „nicht gegeben“ eingetragen, die
--     andere (bzw. ihre angenommene Vertretung) noch nichts. Liefert diese andere Person.
--   • slot_date_not_cancelled(slot, datum): Jemand hat den Termin gegeben/eingetragen oder eine
--     Team-Teach-Person ist noch offen. Ein 'cancelled'-Eintrag ist dann kein Ausfall.
--   • Monitoring: solche Einträge kommen als status 'not_given' (nicht als 'cancelled'); der
--     Termin bleibt für die andere Person geplant bzw. überfällig, ohne Partner:in.
--   • Abrechnung: „nicht gegeben“-Einträge mit stattgefundenem Kurs werden nicht aufgeführt
--     (kein Ausfall, kein Honorar). Fehlt der Eintrag der anderen Person, erscheint er als
--     „nicht erfasst“. Vergütet wird wie bisher, wer einen eigenen Eintrag „gegeben“ hat.
--   • Kurs-Ende-Push: Die andere Person wird weiter gefragt, wenn die erste „nicht gegeben“ hat.
--   • Überfällig erledigen: legt in diesem Fall den Eintrag der offenen Person an.
--
-- Rückgabetypen unverändert; get_company_monitoring wird neu angelegt (nutzt wie seit
-- 20261201113000 acts_as_platform_admin()).

create or replace function team_teach_open_trainer(p_slot_id uuid, p_date date)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sa.substitute_trainer_id, r.orig)
  from course_plan_slots sl
  cross join lateral (values (1, sl.trainer_id), (2, sl.team_teach_trainer_id)) as r(n, orig)
  left join substitute_assignments sa
    on sa.course_plan_slot_id = sl.id
    and sa.date = p_date
    and sa.status = 'accepted'
    and sa.original_trainer_id = r.orig
  where sl.id = p_slot_id
    and sl.team_teach_trainer_id is not null
    and exists (
      select 1 from course_sessions cs
      where cs.course_plan_slot_id = sl.id and cs.date = p_date and cs.status = 'cancelled'
    )
    and not exists (
      select 1 from course_sessions cs
      where cs.course_plan_slot_id = sl.id and cs.date = p_date and cs.status <> 'cancelled'
    )
    and not exists (
      select 1 from course_sessions cs
      where cs.course_plan_slot_id = sl.id and cs.date = p_date
        and cs.trainer_id = coalesce(sa.substitute_trainer_id, r.orig)
    )
  order by r.n
  limit 1;
$$;

revoke all on function team_teach_open_trainer(uuid, date) from public, anon, authenticated;

create or replace function slot_date_not_cancelled(p_slot_id uuid, p_date date)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
           select 1 from course_sessions cs
           where cs.course_plan_slot_id = p_slot_id and cs.date = p_date and cs.status <> 'cancelled'
         )
      or team_teach_open_trainer(p_slot_id, p_date) is not null;
$$;

revoke all on function slot_date_not_cancelled(uuid, date) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- Monitoring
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
  v_is_full_admin := acts_as_platform_admin() or is_company_admin(target_company_id);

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
        -- Ausgefallen ist ein Termin nur, wenn ihn niemand gegeben hat. Hat bei Team Teach nur eine
        -- Person „nicht gegeben“ eingetragen, heißt ihr Eintrag not_given.
        case
          when cs.status = 'cancelled' and cs.course_plan_slot_id is not null
               and slot_date_not_cancelled(cs.course_plan_slot_id, cs.date) then 'not_given'
          else cs.status
        end as status,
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
          when accepted_sa.id is not null and open_tt.trainer_id is null then
            coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1))
          else null
        end as scheduled_trainer_name,
        (case when open_tt.trainer_id is null then accepted_sa.id is not null
              else open_tt.trainer_id not in (sl.trainer_id, sl.team_teach_trainer_id) end) as is_substitution,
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
        case when eff.partner_id is not null then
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
      -- Team Teach: Hat eine Person „nicht gegeben“ eingetragen, ist der Termin nur noch für die
      -- andere offen (geplant bzw. überfällig), ohne Partner:in.
      cross join lateral (
        select case when sl.team_teach_trainer_id is not null
                    then team_teach_open_trainer(sl.id, d) end as trainer_id
      ) open_tt
      cross join lateral (
        select coalesce(open_tt.trainer_id, accepted_sa.substitute_trainer_id, sl.trainer_id) as trainer_id,
               case when open_tt.trainer_id is null then
                 coalesce(partner_sa.substitute_trainer_id, sl.team_teach_trainer_id)
               end as partner_id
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
      where open_tt.trainer_id is not null
         or not exists (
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
-- Abrechnung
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
      -- „Nicht gegeben“ bei Team Teach, während die andere Person gibt (oder noch offen ist): kein
      -- Ausfall und nichts abzurechnen. Gezählt wird der Eintrag der anderen Person.
      and not (cs.status = 'cancelled' and cs.course_plan_slot_id is not null
               and slot_date_not_cancelled(cs.course_plan_slot_id, cs.date))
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
        when accepted_sa.id is not null and open_tt.trainer_id is null then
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
    -- Team Teach: Hat eine Person „nicht gegeben“ eingetragen, fehlt noch der Eintrag der anderen.
    cross join lateral (
      select case when sl.team_teach_trainer_id is not null
                  then team_teach_open_trainer(sl.id, d) end as trainer_id
    ) open_tt
    cross join lateral (
      select coalesce(open_tt.trainer_id, accepted_sa.substitute_trainer_id, sl.trainer_id) as trainer_id
    ) eff
    join course_types ct on ct.id = sl.course_type_id
    left join auth.users ou on ou.id = sl.trainer_id
    left join profiles op on op.id = sl.trainer_id
    where (p_trainer_id is null or eff.trainer_id = p_trainer_id)
      and (open_tt.trainer_id is not null or not exists (
        select 1
        from course_sessions cs
        where cs.course_plan_slot_id = sl.id
          and cs.date = d
      ))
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

-- ─────────────────────────────────────────────────────────────────
-- Kurs-Ende-Push
-- ─────────────────────────────────────────────────────────────────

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
      -- Erledigt, sobald jemand den Kurs eingetragen hat. Ausnahme Team Teach: Hat die andere Person
      -- nur „nicht gegeben“ eingetragen, wird diese Person trotzdem gefragt.
      and not exists (
        select 1 from course_sessions cs
        where cs.course_plan_slot_id = sl.id and cs.date = n.d
          and (cs.status <> 'cancelled' or cs.trainer_id = who.person)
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
-- Überfällig selbst erledigen
-- ─────────────────────────────────────────────────────────────────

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
  v_open_trainer uuid;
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

  -- Team Teach: Hat eine Person „nicht gegeben“ eingetragen, ist der Termin für die andere noch
  -- offen. Dann wird nur ihr Eintrag angelegt (kein „beide“).
  v_open_trainer := team_teach_open_trainer(p_slot_id, p_date);
  if v_open_trainer is null and exists (
    select 1 from course_sessions cs
    where cs.course_plan_slot_id = p_slot_id and cs.date = p_date
  ) then
    raise exception 'already_logged';
  end if;
  if v_open_trainer is not null and p_team_teach_trainer_id is not null then
    raise exception 'team_teach_not_possible';
  end if;

  -- Ohne Angabe: angenommene Vertretung, sonst die Trainer:in aus dem Plan.
  v_trainer_id := coalesce(
    p_trainer_id,
    v_open_trainer,
    (select sa.substitute_trainer_id from substitute_assignments sa
     where sa.course_plan_slot_id = p_slot_id and sa.date = p_date and sa.status = 'accepted'
       and sa.original_trainer_id = v_slot.trainer_id
     limit 1),
    v_slot.trainer_id
  );
  if v_trainer_id is null then
    raise exception 'trainer_required';
  end if;
  if exists (
    select 1 from course_sessions cs
    where cs.course_plan_slot_id = p_slot_id and cs.date = p_date and cs.trainer_id = v_trainer_id
  ) then
    raise exception 'already_logged';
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
