-- „Kurs für Trainer:in eintragen“ mit Kursplan-Terminen (Prototyp design/prototypes/kurs-eintragen-plan.html).
--
--   • resolve_overdue_course: wie log_course_for_trainer dürfen Admins einen Plan-Termin vor Beginn
--     der Vereinbarung eintragen, wenn der Monat vorbei ist und die Vereinbarung später beginnt. Der
--     Kurs ist dann automatisch eine Nachmeldung (billing_month = nächste Gutschrift). Gilt auch für
--     die zweite Person im Team Teach. Ausgefallene Termine bekommen keinen Abrechnungsmonat.
--   • get_course_entry_contract_info(studio, trainer, datum): für den Hinweis im Dialog, ob die
--     Person an dem Tag eine gültige Vereinbarung hat oder der Kurs eine Nachmeldung wird.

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
  v_company_id uuid;
  v_late date;
  v_partner_late date;
begin
  select sl.* into v_slot from course_plan_slots sl where sl.id = p_slot_id;
  if not found then
    raise exception 'slot_not_found';
  end if;

  select cp.studio_id into v_studio_id from course_plans cp where cp.id = v_slot.course_plan_id;
  select s.company_id into v_company_id from studios s where s.id = v_studio_id;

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

  -- Vor Beginn der Vereinbarung (Monat vorbei): Nachmeldung auf die nächste Gutschrift.
  if not trainer_cleared_for_studio(v_trainer_id, v_studio_id, p_date) then
    v_late := late_course_billing_month(v_company_id, v_trainer_id, v_studio_id, p_date);
    if v_late is null then
      raise exception 'trainer_not_cleared';
    end if;
    -- Ausgefallene Kurse werden nicht abgerechnet, also auch nicht nachgemeldet.
    if p_status <> 'completed' then
      v_late := null;
    end if;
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
      v_partner_late := late_course_billing_month(v_company_id, p_team_teach_trainer_id, v_studio_id, p_date);
      if v_partner_late is null then
        raise exception 'trainer_not_cleared';
      end if;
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
    trainer_id, status, notes, participant_count, logged_by, billing_month
  ) values (
    v_studio_id, p_slot_id, v_course_type_id, p_date, v_slot.start_time, v_slot.end_time,
    v_trainer_id, p_status, nullif(trim(coalesce(p_notes, '')), ''),
    case when p_status = 'completed' then p_participant_count end,
    auth.uid(), v_late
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
      trainer_id, status, notes, participant_count, logged_by, team_teach_of, billing_month
    ) values (
      v_studio_id, p_slot_id, v_course_type_id, p_date, v_slot.start_time, v_slot.end_time,
      p_team_teach_trainer_id, 'completed', nullif(trim(coalesce(p_notes, '')), ''),
      p_participant_count, auth.uid(), v_session_id, v_partner_late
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

-- Hinweis im Dialog „Kurs eintragen“: Vereinbarung am Kurstag oder Nachmeldung?
--   cleared       = gültige Vereinbarung für das Studio am Kurstag
--   late_month    = Abrechnungsmonat, falls der Kurs als Nachmeldung eingetragen wird
--   contract_from = Beginn der späteren Vereinbarung (nur bei Nachmeldung)
create or replace function get_course_entry_contract_info(p_studio_id uuid, p_trainer_id uuid, p_date date)
returns table (cleared boolean, late_month date, contract_from date)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
  v_cleared boolean;
  v_late date;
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

  v_cleared := trainer_cleared_for_studio(p_trainer_id, p_studio_id, p_date);
  if not v_cleared then
    v_late := late_course_billing_month(v_company_id, p_trainer_id, p_studio_id, p_date);
  end if;

  return query
    select v_cleared,
           v_late,
           case when v_late is not null then (
             select min(c.valid_from)
             from contracts c
             where c.company_id = v_company_id
               and c.trainer_id = p_trainer_id
               and c.status = 'active'
               and c.approval_status = 'approved'
               and c.valid_from > p_date
               and (
                 not exists (select 1 from contract_studios x where x.contract_id = c.id)
                 or exists (select 1 from contract_studios x where x.contract_id = c.id and x.studio_id = p_studio_id)
               )
           ) end;
end;
$$;

revoke all on function get_course_entry_contract_info(uuid, uuid, date) from public, anon;
grant execute on function get_course_entry_contract_info(uuid, uuid, date) to authenticated;

notify pgrst, 'reload schema';
