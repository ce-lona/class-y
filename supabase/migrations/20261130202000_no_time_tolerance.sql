-- Prüfliste immer aktiv & keine Uhrzeit-Toleranz:
-- 1. Abweichungen vom veröffentlichten Kursplan werden immer geprüft (review_deviations = true)
--    und ungeprüfte Kurse werden immer bis zur Freigabe zurückgehalten (review_hold_unreviewed = true).
-- 2. Jede Abweichung von Beginn oder Ende wird geprüft (review_time_tolerance_min = 0);
--    beim Übernehmen eines Ad-hoc-Kurses in den Kursplan zählen nur exakt gleiche Beginn- und Endzeiten.
-- Die Spalten bleiben in company_course_settings mit festen Werten erhalten, damit der Rückgabetyp
-- von course_settings_for(uuid) abwärtskompatibel bleibt.

alter table company_course_settings
  alter column review_deviations set default true,
  alter column review_time_tolerance_min set default 0,
  alter column review_hold_unreviewed set default true;

update company_course_settings
set review_deviations = true,
    review_time_tolerance_min = 0,
    review_hold_unreviewed = true
where not review_deviations
   or review_time_tolerance_min <> 0
   or not review_hold_unreviewed;

create or replace function course_settings_for(p_company_id uuid)
returns company_course_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (
      select row(
        s.company_id,
        s.participants_mode,
        s.team_teach,
        true,
        0::smallint,
        true,
        s.updated_at,
        s.updated_by
      )::company_course_settings
      from company_course_settings s
      where s.company_id = p_company_id
    ),
    row(p_company_id, 'off', false, true, 0::smallint, true, now(), null)::company_course_settings
  );
$$;

revoke all on function course_settings_for(uuid) from public, anon, authenticated;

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
  v_slot course_plan_slots%rowtype;
  v_reasons text[] := '{}';
begin
  if not exists (select 1 from studios where id = p_studio_id) then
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

  if p_start <> v_slot.start_time or p_end <> v_slot.end_time then
    v_reasons := array_append(v_reasons, 'time');
  end if;

  return v_reasons;
end;
$$;

revoke all on function course_session_review_reasons(uuid, uuid, date, time, time, uuid, uuid, uuid)
from public, anon, authenticated;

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
    where sl.id = p_slot_id
      and cp.studio_id = p_studio_id
      and sl.weekday = extract(isodow from p_date)::smallint
      and sl.course_type_id is not distinct from p_course_type_id
      and p_start = sl.start_time
      and p_end = sl.end_time
  );
$$;

revoke all on function session_matches_plan_slot(uuid, uuid, date, time, time, uuid)
from public, anon, authenticated;
