-- Fix zu 20261129233000_course_plan_team_teach: get_my_course_sessions zeigte bei einem eigenen
-- Eintrag der zweiten Trainer:in eines Team-Teach-Slots „Vertretung für <erste Trainer:in>“
-- (scheduled_trainer_name), weil nur mit der ersten Person verglichen wurde. Jetzt gilt wie
-- überall sonst: beide Personen des Slots sind eingeplant, keine Vertretung.
-- Rückgabetyp unverändert, daher create or replace (Rechte bleiben erhalten).

create or replace function get_my_course_sessions(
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
      when cs.team_teach_of is null and sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id
           and sl.team_teach_trainer_id is distinct from cs.trainer_id then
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

notify pgrst, 'reload schema';
