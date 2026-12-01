-- Abrechnung › Freelancer dreispaltig (Offen | Erstellt | Überweisung).
--
--   1. admin_update_course_session: Firmen-Admins, Plattform-Admins und die Kurskoordination des
--      Studios bearbeiten einen eingetragenen (gegebenen) Kurs: Trainer:in, Studio, Kurstyp, Datum,
--      Beginn/Ende, Teilnehmerzahl, Notiz und die zweite Person im Team Teach (team_teach_of).
--      Plan-Termine behalten Datum und Studio (sonst passt der Termin nicht mehr zum Plan).
--      Abgerechnete Monate erkennt die bestehende Vorschau (billing_preview_rows) selbst: die
--      betroffene Person erscheint danach unter „Korrekturen“. Gesperrt bleibt, was die
--      Plattform-Rechnung schon abgerechnet hat (Trigger month_invoiced).
--   2. admin_approve_billing_document: „Jetzt freigeben“ einer Gutschrift in der Prüffrist.
--   3. reject_billing_correction_request: Korrekturwunsch ablehnen. Die Gutschrift bleibt
--      unverändert und wird freigegeben, offene Korrekturwünsche gelten als erledigt, die
--      Trainer:in bekommt eine Mail (neue Art correction_rejected, optional mit Kommentar).
--   Rechte wie beim Erstellen der Gutschriften (billing_can_issue).

-- ─────────────────────────────────────────────────────────────────
-- 1. KURS BEARBEITEN
-- ─────────────────────────────────────────────────────────────────

create or replace function admin_update_course_session(
  p_session_id uuid,
  p_trainer_id uuid,
  p_studio_id uuid,
  p_course_type_id uuid,
  p_date date,
  p_start_time time,
  p_end_time time,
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
  v_session course_sessions%rowtype;
  v_lead course_sessions%rowtype;
  v_partner course_sessions%rowtype;
  v_has_partner boolean := false;
  v_company_id uuid;
  v_new_company_id uuid;
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_moved boolean;
  v_partner_changed boolean;
  v_new_partner_id uuid;
begin
  select * into v_session from course_sessions where id = p_session_id for update;
  if not found then
    raise exception 'session_not_found';
  end if;

  -- Bearbeitet wird immer das Paar aus Eintrag und Team-Teach-Eintrag (team_teach_of).
  if v_session.team_teach_of is not null then
    select * into v_lead from course_sessions where id = v_session.team_teach_of for update;
  else
    v_lead := v_session;
  end if;

  select * into v_partner
  from course_sessions
  where team_teach_of = v_lead.id
  order by (status = 'completed') desc, id
  limit 1
  for update;
  v_has_partner := found;

  select company_id into v_company_id from studios where id = v_lead.studio_id;
  if not (is_platform_admin()
          or is_company_admin(v_company_id)
          or is_studio_coordinator(v_lead.studio_id)) then
    raise exception 'not_authorized';
  end if;

  if v_lead.status <> 'completed' then
    raise exception 'session_not_completed';
  end if;

  select company_id into v_new_company_id from studios where id = p_studio_id;
  if v_new_company_id is null or v_new_company_id <> v_company_id then
    raise exception 'studio_not_found';
  end if;
  if p_studio_id <> v_lead.studio_id
     and not (is_platform_admin() or is_company_admin(v_company_id) or is_studio_coordinator(p_studio_id)) then
    raise exception 'not_authorized';
  end if;

  -- Plan-Termine: Datum und Studio kommen aus dem Plan.
  if v_lead.course_plan_slot_id is not null
     and (p_date is distinct from v_lead.date or p_studio_id <> v_lead.studio_id) then
    raise exception 'plan_course_locked';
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

  if p_course_type_id is null or not exists (
    select 1 from course_types ct
    where ct.id = p_course_type_id
      and ct.company_id = v_company_id
      and (ct.approval_status = 'approved' or ct.id = v_lead.course_type_id)
  ) then
    raise exception 'course_type_required';
  end if;
  if p_course_type_id is distinct from v_lead.course_type_id or p_studio_id <> v_lead.studio_id then
    if exists (select 1 from course_type_studios cts where cts.course_type_id = p_course_type_id)
       and not exists (
         select 1 from course_type_studios cts
         where cts.course_type_id = p_course_type_id and cts.studio_id = p_studio_id
       ) then
      raise exception 'course_type_not_in_studio';
    end if;
  end if;

  if v_notes is not null and length(v_notes) > 1000 then
    raise exception 'notes_too_long';
  end if;

  -- Vereinbarung nur prüfen, wenn sich Person, Studio oder Datum ändern (alte Einträge bleiben
  -- bearbeitbar, auch wenn die Vereinbarung inzwischen beendet ist).
  v_moved := p_studio_id <> v_lead.studio_id or p_date <> v_lead.date;
  if (p_trainer_id <> v_lead.trainer_id or v_moved)
     and not trainer_cleared_for_studio(p_trainer_id, p_studio_id, p_date) then
    raise exception 'trainer_not_cleared';
  end if;

  if p_team_teach_trainer_id is not null then
    if p_team_teach_trainer_id = p_trainer_id then
      raise exception 'team_teach_invalid';
    end if;
    v_partner_changed := not v_has_partner
      or v_partner.status <> 'completed'
      or v_partner.trainer_id <> p_team_teach_trainer_id;
    if v_partner_changed and not (course_settings_for(v_company_id)).team_teach then
      raise exception 'team_teach_disabled';
    end if;
    if (v_partner_changed or v_moved)
       and not trainer_cleared_for_studio(p_team_teach_trainer_id, p_studio_id, p_date) then
      raise exception 'trainer_not_cleared';
    end if;
  end if;

  update course_sessions
  set trainer_id = p_trainer_id,
      studio_id = p_studio_id,
      course_type_id = p_course_type_id,
      date = p_date,
      start_time = p_start_time,
      end_time = p_end_time,
      participant_count = p_participant_count,
      notes = v_notes
  where id = v_lead.id;

  if p_team_teach_trainer_id is not null then
    if v_has_partner then
      update course_sessions
      set trainer_id = p_team_teach_trainer_id,
          studio_id = p_studio_id,
          course_type_id = p_course_type_id,
          date = p_date,
          start_time = p_start_time,
          end_time = p_end_time,
          participant_count = p_participant_count,
          status = 'completed'
      where id = v_partner.id;
      update team_teach_invites
      set partner_id = p_team_teach_trainer_id
      where session_id = v_lead.id and partner_session_id = v_partner.id;
    else
      insert into course_sessions (
        studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time,
        trainer_id, is_substitution, status, notes, participant_count, logged_by, team_teach_of
      ) values (
        p_studio_id, null, p_course_type_id, p_date, p_start_time, p_end_time,
        p_team_teach_trainer_id, false, 'completed', v_notes, p_participant_count, auth.uid(), v_lead.id
      )
      returning id into v_new_partner_id;

      insert into team_teach_invites (session_id, partner_id, status, partner_session_id, responded_at)
      values (v_lead.id, p_team_teach_trainer_id, 'accepted', v_new_partner_id, now())
      on conflict (session_id) do update
        set partner_id = excluded.partner_id,
            status = 'accepted',
            partner_session_id = excluded.partner_session_id,
            responded_at = now();
    end if;
  elsif v_has_partner and v_partner.status = 'completed' then
    -- Zweite Person hat doch nicht mitgegeben.
    delete from course_sessions where id = v_partner.id;
    delete from team_teach_invites where session_id = v_lead.id;
  end if;

  -- Vom Admin bearbeitet: nicht zusätzlich in die Prüfliste.
  update course_sessions
  set review_status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  where (id = v_lead.id or team_teach_of = v_lead.id)
    and review_status = 'pending';

  return v_lead.id;
end;
$$;

revoke all on function admin_update_course_session(uuid, uuid, uuid, uuid, date, time, time, integer, text, uuid)
  from public, anon;
grant execute on function admin_update_course_session(uuid, uuid, uuid, uuid, date, time, time, integer, text, uuid)
  to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 2. JETZT FREIGEBEN
-- ─────────────────────────────────────────────────────────────────

create or replace function admin_approve_billing_document(target_document_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_doc billing_documents%rowtype;
begin
  select * into v_doc from billing_documents where id = target_document_id for update;
  if not found or not billing_can_issue(v_doc.company_id, v_doc.studio_id) then
    raise exception 'not_authorized';
  end if;

  update billing_documents
  set status = 'approved'
  where id = target_document_id
    and kind in ('credit_note', 'statement')
    and status = 'open';
  if not found then
    raise exception 'document_not_found_or_not_open';
  end if;
end;
$$;

revoke all on function admin_approve_billing_document(uuid) from public, anon;
grant execute on function admin_approve_billing_document(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 3. KORREKTURWUNSCH ABLEHNEN (+ Mail an die Trainer:in)
-- ─────────────────────────────────────────────────────────────────

alter table billing_notifications
  add column message text check (message is null or length(message) <= 2000);

alter table billing_notifications drop constraint billing_notifications_kind_check;
alter table billing_notifications
  add constraint billing_notifications_kind_check
    check (kind in ('document_ready', 'review_reminder', 'correction_request', 'correction_rejected'));

-- Eine Ablehnung kann es je Beleg mehrfach geben (neuer Korrekturwunsch nach der Ablehnung).
drop index billing_notifications_document_once;
create unique index billing_notifications_document_once
  on billing_notifications (document_id, kind, recipient_id)
  where comment_id is null and kind <> 'correction_rejected';

-- Antwort auf den eigenen Korrekturwunsch: geht immer raus (kein Abbestellen), außer an gelöschte Konten.
create or replace function billing_notify_recipient_ok(p_user_id uuid, p_kind text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
    where p.id = p_user_id
      and p.deleted_at is null
      and case p_kind
            when 'document_ready' then p.mail_document_ready
            when 'review_reminder' then p.mail_review_reminder
            when 'correction_request' then p.mail_correction_request
            when 'correction_rejected' then true
            else false
          end
  );
$$;

create or replace function reject_billing_correction_request(target_document_id uuid, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_doc billing_documents%rowtype;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
begin
  select * into v_doc from billing_documents where id = target_document_id for update;
  if not found or not billing_can_issue(v_doc.company_id, v_doc.studio_id) then
    raise exception 'not_authorized';
  end if;
  if v_comment is not null and length(v_comment) > 2000 then
    raise exception 'comment_too_long';
  end if;

  update billing_documents
  set status = 'approved'
  where id = target_document_id
    and kind in ('credit_note', 'statement')
    and status = 'correction_requested';
  if not found then
    raise exception 'document_not_correction_requested';
  end if;

  update billing_comments
  set resolved_at = now(), resolved_by = auth.uid()
  where document_id = target_document_id and resolved_at is null;

  insert into billing_notifications (company_id, document_id, recipient_id, kind, message)
  select v_doc.company_id, v_doc.id, v_doc.trainer_id, 'correction_rejected', v_comment
  where billing_notify_recipient_ok(v_doc.trainer_id, 'correction_rejected');
end;
$$;

revoke all on function reject_billing_correction_request(uuid, text) from public, anon;
grant execute on function reject_billing_correction_request(uuid, text) to authenticated;

-- Outbox für die Edge Function: zusätzlich der Kommentar der Ablehnung (message) und wer abgelehnt hat.
drop function billing_pending_notifications(integer);
create function billing_pending_notifications(p_limit integer default 50)
returns table (
  id uuid,
  kind text,
  recipient_email text,
  recipient_name text,
  company_name text,
  document_kind text,
  document_number text,
  document_version integer,
  replaces_number text,
  month date,
  review_due date,
  comment_kind text,
  comment_body text,
  comment_author_name text,
  trainer_name text,
  message text
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  update billing_notifications n
  set sent_at = now(), last_error = 'obsolete'
  from billing_documents d
  where d.id = n.document_id
    and n.sent_at is null
    and (
      d.status in ('cancelled', 'superseded')
      or (n.kind = 'review_reminder' and d.status <> 'open')
      or not billing_notify_recipient_ok(n.recipient_id, n.kind)
      or not exists (select 1 from auth.users u where u.id = n.recipient_id and u.email is not null)
    );

  return query
  with picked as (
    select n.id
    from billing_notifications n
    where n.sent_at is null
      and n.attempts < 5
      and n.created_at > now() - interval '7 days'
      and (n.claimed_at is null or n.claimed_at < now() - interval '15 minutes')
    order by n.created_at
    limit greatest(coalesce(p_limit, 50), 0)
    for update skip locked
  ),
  claimed as (
    update billing_notifications n
    set claimed_at = now()
    from picked
    where n.id = picked.id
    returning n.*
  )
  select c.id, c.kind, u.email::text, p.full_name, co.name,
         d.kind, d.number, d.version,
         d.snapshot -> 'replaces' ->> 'number',
         d.month, d.review_due,
         bc.kind, bc.body, ap.full_name,
         d.snapshot -> 'recipient' ->> 'name',
         c.message
  from claimed c
  join billing_documents d on d.id = c.document_id
  join companies co on co.id = c.company_id
  join auth.users u on u.id = c.recipient_id
  left join profiles p on p.id = c.recipient_id
  left join billing_comments bc on bc.id = c.comment_id
  left join profiles ap on ap.id = bc.author_id
  order by c.created_at;
end;
$$;

revoke all on function billing_pending_notifications(integer) from public, anon, authenticated;
grant execute on function billing_pending_notifications(integer) to service_role;

notify pgrst, 'reload schema';
