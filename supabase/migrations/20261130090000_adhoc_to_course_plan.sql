-- Prüfliste: Ad-hoc-Kurs mit einem Klick in den Kursplan übernehmen.
--
-- Kurse ohne Plan-Slot (z. B. aus einem Import) landen mit dem Grund „adhoc“ auf der Prüfliste.
-- Ist so ein Kurs eigentlich ein regelmäßiger Kurs, übernimmt ihn ein Company-Admin bzw. eine
-- Studio-Admin des Studios (dieselben Rechte wie beim Veröffentlichen eines Kursplans,
-- can_manage_studio) in den Kursplan:
--   1. Hat der aktive Plan schon einen passenden Slot (gleicher Wochentag, gleicher Kurstyp,
--      Beginn und Ende innerhalb review_time_tolerance_min), wird dieser verwendet.
--   2. Sonst wird der aktive Plan wie im Kursplan-Editor über Archivieren + Neuanlage
--      (publish_course_plan) um den neuen Slot ergänzt. Bestehende Slots werden samt Team-Teach-
--      Partner:in (team_teach_trainer_id) übernommen, der neue Slot hat keine.
--      Gültig ab: heute bzw. ab Beginn des aktiven
--      Plans, falls der in der Zukunft liegt (gleicher Default wie im Editor).
--   3. Der geprüfte Kurs und alle anderen offenen Ad-hoc-Kurse desselben Studios mit demselben
--      Muster werden dem Slot zugeordnet. Die Prüfgründe rechnet der bestehende Trigger neu:
--      passt alles, verschwindet der Kurs von der Prüfliste; gibt z. B. eine andere Trainer:in
--      den Kurs, bleibt er mit „Andere Trainer:in“ statt „Ohne Plan“ stehen. Bereits
--      abgerechnete (gesperrte) Kurse werden nur zugeordnet, wenn es der geprüfte Kurs ist.
-- Das Muster prüft session_matches_plan_slot – dieselben Regeln wie die Prüfliste (Wochentag,
-- Kurstyp, Zeit-Toleranz), damit ein späterer Import dieselbe Funktion nutzen kann.

-- Passt ein Kurs (Studio, Datum, Zeiten, Kurstyp) zu einem Plan-Slot? Die Gültigkeit des Plans
-- wird bewusst nicht geprüft: beim Übernehmen in den Plan zählen auch frühere Wochen.
create or replace function session_matches_plan_slot(
  p_slot_id uuid,
  p_studio_id uuid,
  p_date date,
  p_start time,
  p_end time,
  p_course_type_id uuid
)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from course_plan_slots sl
    join course_plans cp on cp.id = sl.course_plan_id
    join studios s on s.id = cp.studio_id
    cross join lateral (select (course_settings_for(s.company_id)).review_time_tolerance_min as tol) st
    where sl.id = p_slot_id
      and cp.studio_id = p_studio_id
      and sl.weekday = extract(isodow from p_date)::smallint
      and sl.course_type_id is not distinct from p_course_type_id
      and abs(extract(epoch from (p_start - sl.start_time)) / 60) <= st.tol
      and abs(extract(epoch from (p_end - sl.end_time)) / 60) <= st.tol
  );
$$;

revoke all on function session_matches_plan_slot(uuid, uuid, date, time, time, uuid)
from public, anon, authenticated;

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

revoke all on function add_session_to_course_plan(uuid, smallint, time, time, uuid, uuid)
from public, anon;
grant execute on function add_session_to_course_plan(uuid, smallint, time, time, uuid, uuid)
to authenticated;

-- Prüfliste liefert zusätzlich den Kurstyp (zum Vorausfüllen beim Übernehmen in den Plan).
drop function if exists get_course_reviews(uuid, text, date, date);
create function get_course_reviews(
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
  course_type_id uuid,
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
      cs.course_type_id,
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

revoke all on function get_course_reviews(uuid, text, date, date) from public, anon;
grant execute on function get_course_reviews(uuid, text, date, date) to authenticated;
