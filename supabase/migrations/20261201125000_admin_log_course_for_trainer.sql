-- Kurs für Trainer:in eintragen (ohne Plan-Termin): Plattform-Admins, Company-Admins und
-- Studio-Admins (Kurskoordination, nur für ihre Studios) tragen einen gegebenen Kurs
-- stellvertretend für eine Trainer:in ein, z. B. einen Zusatzkurs, der nicht im Kursplan steht.
--
-- Plan-Termine (auch spontane Vertretungen mit anderer Trainer:in) laufen weiter über
-- resolve_overdue_course („Erledigen“ in der Kursliste). Wie dort gehört der Eintrag der
-- Trainer:in (trainer_id), logged_by hält fest, wer ihn angelegt hat („Eingetragen von …“), und
-- der Eintrag gilt als vom Admin geprüft.
--
-- „Gegeben“ erst ab Kursbeginn (Ortszeit Europe/Berlin), wie beim Eintragen durch Trainer:innen.

create or replace function log_course_for_trainer(
  p_studio_id uuid,
  p_trainer_id uuid,
  p_date date,
  p_start_time time,
  p_end_time time,
  p_course_type_id uuid,
  p_participant_count integer default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
  v_session_id uuid;
  v_review_status text;
begin
  select company_id into v_company_id from studios where id = p_studio_id;
  if v_company_id is null then
    raise exception 'studio_not_found';
  end if;

  if not (is_platform_admin()
          or is_company_admin(v_company_id)
          or is_studio_coordinator(p_studio_id)) then
    raise exception 'not_authorized';
  end if;

  if p_trainer_id is null then
    raise exception 'trainer_required';
  end if;

  if p_date is null or p_start_time is null or p_end_time is null or p_end_time <= p_start_time then
    raise exception 'invalid_time_range';
  end if;

  if (p_date + p_start_time) > (now() at time zone 'Europe/Berlin') then
    raise exception 'course_not_started';
  end if;

  if p_course_type_id is null then
    raise exception 'course_type_required';
  end if;
  if not exists (
    select 1 from course_types ct
    where ct.id = p_course_type_id
      and ct.company_id = v_company_id
      and ct.approval_status = 'approved'
  ) then
    raise exception 'course_type_required';
  end if;
  -- Kurstypen mit Studio-Zuordnung gibt es nur in diesen Studios.
  if exists (select 1 from course_type_studios cts where cts.course_type_id = p_course_type_id)
     and not exists (
       select 1 from course_type_studios cts
       where cts.course_type_id = p_course_type_id and cts.studio_id = p_studio_id
     ) then
    raise exception 'course_type_not_in_studio';
  end if;

  if not trainer_cleared_for_studio(p_trainer_id, p_studio_id, p_date) then
    raise exception 'trainer_not_cleared';
  end if;

  if p_notes is not null and length(p_notes) > 1000 then
    raise exception 'notes_too_long';
  end if;

  -- Doppelklick bzw. doppeltes Nachtragen: gleicher Kurs ohne Plan schon da.
  if exists (
    select 1 from course_sessions cs
    where cs.studio_id = p_studio_id
      and cs.trainer_id = p_trainer_id
      and cs.date = p_date
      and cs.start_time = p_start_time
      and cs.course_plan_slot_id is null
      and cs.team_teach_of is null
  ) then
    raise exception 'already_logged';
  end if;

  insert into course_sessions (
    studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time,
    trainer_id, is_substitution, status, notes, participant_count, logged_by
  ) values (
    p_studio_id, null, p_course_type_id, p_date, p_start_time, p_end_time,
    p_trainer_id, false, 'completed', nullif(trim(coalesce(p_notes, '')), ''),
    p_participant_count, auth.uid()
  )
  returning id, review_status into v_session_id, v_review_status;

  -- Der Admin hat den Kurs selbst eingetragen, also nicht zusätzlich in die Prüfliste.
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

revoke all on function log_course_for_trainer(uuid, uuid, date, time, time, uuid, integer, text) from public, anon;
grant execute on function log_course_for_trainer(uuid, uuid, date, time, time, uuid, integer, text) to authenticated;

notify pgrst, 'reload schema';
