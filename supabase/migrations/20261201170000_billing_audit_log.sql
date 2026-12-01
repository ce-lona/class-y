-- Verlauf (Einstellungen › Verlauf) für die Abrechnung vervollständigen.
--
-- Bisher stand im Verlauf nur das Erstellen von Gutschriften, Stornogutschriften und Nachweisen.
-- Neu:
--   1. Neuer Bereich „course“ (Kurse) im Verlauf.
--   2. audit_row › billing_documents: Betrag beim Erstellen (Storno mit Bezug, Korrektur markiert),
--      „Jetzt freigeben“ bzw. Freigabe durch die Trainer:in, automatische Freigabe nach der
--      Prüffrist, Korrekturwunsch, „Als bezahlt markieren“ (je Beleg).
--   3. reject_billing_correction_request: „Korrekturwunsch abgelehnt“ mit Kommentar.
--   4. admin_update_course_session: „Kurs … bearbeitet: …“ mit den geänderten Feldern.
--   5. log_billing_payment_export: SEPA-Datei/CSV werden im Browser gebaut; der Client meldet das
--      Erstellen (Monat, Anzahl, Summe, Ausführungsdatum).
-- Funktionsdefinitionen sind Kopien der neuesten Fassung (audit_row aus 20261130091000,
-- admin_update_course_session und reject_billing_correction_request aus 20261201153000) plus Verlauf.

-- ─────────────────────────────────────────────────────────────────
-- 1. BEREICH „KURSE“
-- ─────────────────────────────────────────────────────────────────

alter table audit_log drop constraint audit_log_area_check;
alter table audit_log add constraint audit_log_area_check check (area in
  ('contract', 'plan', 'course_type', 'course', 'permissions', 'team', 'billing', 'studio', 'platform'));

-- ─────────────────────────────────────────────────────────────────
-- Hilfen für die Texte
-- ─────────────────────────────────────────────────────────────────

-- 1234.5 → „1.234,50 €“ (unabhängig von lc_numeric).
create or replace function audit_euro(p_amount numeric)
returns text language sql immutable set search_path = public as $$
  select translate(to_char(coalesce(p_amount, 0), 'FM999,999,990.00'), ',.', '.,') || ' €';
$$;

-- „Gutschrift GS-2026-00012“, „Stornogutschrift …“, „Tätigkeitsnachweis (Version 2)“.
create or replace function audit_billing_doc_label(p_kind text, p_number text, p_version integer)
returns text language sql immutable set search_path = public as $$
  select case p_kind when 'credit_note' then 'Gutschrift' when 'cancellation' then 'Stornogutschrift'
                     else 'Tätigkeitsnachweis' end
    || coalesce(' ' || p_number, case when coalesce(p_version, 1) > 1 then ' (Version ' || p_version || ')' else '' end);
$$;

revoke execute on function audit_euro(numeric) from public, anon, authenticated;
revoke execute on function audit_billing_doc_label(text, text, integer) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 2. TRIGGER: BELEGE
-- ─────────────────────────────────────────────────────────────────

create or replace function audit_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_company uuid;
  v_studio text;
  v_summary text;
  v_area text;
  v_entity uuid;
  v_action text := lower(tg_op);
  v_doc text;
  v_person text;
begin
  r := case when tg_op = 'DELETE' then old else new end;

  case tg_table_name
    when 'contracts' then
      v_entity := r.id;
      v_area := 'contract';
      v_company := r.company_id;
      v_summary := case
        when tg_op = 'INSERT' then
          'Vertragsangebot an ' || audit_person_label(r.trainer_id)
          || case when r.approval_status = 'pending_approval' then ' erstellt (wartet auf Bestätigung)' else ' erstellt' end
        when tg_op = 'UPDATE' and old.approval_status = 'pending_approval' and new.approval_status = 'approved' then
          'Vertragsangebot an ' || audit_person_label(r.trainer_id) || ' bestätigt'
        when tg_op = 'UPDATE' and old.status is distinct from new.status then
          'Vertrag von ' || audit_person_label(r.trainer_id) || ': Status ' || old.status || ' → ' || new.status
        when tg_op = 'DELETE' then 'Vertragsangebot an ' || audit_person_label(r.trainer_id) || ' gelöscht'
        else null
      end;
    when 'course_plans' then
      v_entity := r.id;
      v_area := 'plan';
      select s.company_id, s.name into v_company, v_studio from studios s where s.id = r.studio_id;
      v_summary := case
        when tg_op = 'INSERT' then 'Kursplan ' || v_studio || ' veröffentlicht, gilt ab ' || to_char(r.valid_from, 'DD.MM.YYYY')
        when tg_op = 'UPDATE' and old.status = 'active' and new.status = 'archived' then 'Kursplan ' || v_studio || ' archiviert'
        else null
      end;
    when 'course_types' then
      v_entity := r.id;
      v_area := 'course_type';
      v_company := r.company_id;
      v_summary := case
        when tg_op = 'INSERT' then 'Kurstyp „' || r.name || '“ angelegt'
          || case when r.approval_status = 'pending_approval' then ' (Vorschlag)' else '' end
        when tg_op = 'DELETE' then 'Kurstyp „' || r.name || '“ gelöscht'
        when old.approval_status = 'pending_approval' and new.approval_status = 'approved' then 'Kurstyp „' || r.name || '“ bestätigt'
        when old.name is distinct from new.name or old.default_duration_min is distinct from new.default_duration_min then
          'Kurstyp „' || old.name || '“ geändert'
        else null
      end;
    when 'studio_admin_permissions' then
      v_area := 'permissions';
      v_company := r.company_id;
      v_summary := case when tg_op = 'DELETE' then null else
        'Rechte der Kurskoordination: Kurstypen ' || r.course_types || ', Verträge ' || r.contracts || ', Abrechnung ' || r.billing end;
    when 'company_admins' then
      v_area := 'team';
      v_company := r.company_id;
      v_summary := audit_person_label(r.user_id)
        || case when tg_op = 'INSERT' then ' als Admin hinzugefügt' when tg_op = 'DELETE' then ' als Admin entfernt' else null end;
    when 'studio_coordinators' then
      v_area := 'team';
      select s.company_id, s.name into v_company, v_studio from studios s where s.id = r.studio_id;
      v_summary := audit_person_label(r.user_id)
        || case when tg_op = 'INSERT' then ' als Kurskoordination für ' || v_studio || ' eingetragen'
                when tg_op = 'DELETE' then ' als Kurskoordination für ' || v_studio || ' entfernt' else null end;
    when 'studios' then
      v_entity := r.id;
      v_area := 'studio';
      v_company := r.company_id;
      v_summary := case
        when tg_op = 'INSERT' then 'Studio „' || r.name || '“ angelegt'
        when tg_op = 'DELETE' then 'Studio „' || r.name || '“ gelöscht'
        else 'Studio „' || r.name || '“ geändert'
      end;
    when 'company_billing_settings' then
      v_area := 'billing';
      v_company := r.company_id;
      v_summary := case when tg_op = 'DELETE' then null else 'Abrechnungs-Einstellungen geändert' end;
    when 'billing_documents' then
      v_entity := r.id;
      v_area := 'billing';
      v_company := r.company_id;
      v_doc := audit_billing_doc_label(r.kind, r.number, r.version);
      v_person := audit_person_label(r.trainer_id);
      if tg_op = 'INSERT' then
        v_summary := v_doc
          || case when r.kind = 'cancellation' then
               coalesce(' zu ' || (select audit_billing_doc_label(c.kind, c.number, c.version)
                                   from billing_documents c where c.id = r.cancels_id), '')
             else '' end
          || ' für ' || v_person || ' erstellt (' || audit_euro(r.gross) || ')'
          || case when r.replaces_id is not null then ', Korrektur' else '' end;
      elsif tg_op = 'UPDATE' and old.paid_at is null and new.paid_at is not null then
        v_action := 'paid';
        v_summary := v_doc || ' an ' || v_person || ' als bezahlt markiert (' || audit_euro(r.gross) || ')';
      elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
        -- Ablehnen eines Korrekturwunschs (correction_requested → approved) schreibt
        -- reject_billing_correction_request selbst, mit Kommentar. Storno/Ersetzen steht schon
        -- beim neuen Beleg.
        if old.status = 'open' and new.status = 'approved' then
          v_action := 'approve';
          v_summary := v_doc || ' von ' || v_person
            || case when auth.uid() = r.trainer_id then ' freigegeben'
                    else ' vor Ablauf der Prüffrist freigegeben' end;
        elsif new.status = 'auto_approved' then
          v_action := 'auto_approve';
          v_summary := v_doc || ' von ' || v_person || ' nach Ablauf der Prüffrist automatisch freigegeben';
        elsif new.status = 'correction_requested' then
          v_action := 'correction_request';
          v_summary := 'Korrekturwunsch von ' || v_person || ' zu ' || v_doc;
        end if;
      end if;
    else
      return null;
  end case;

  if v_summary is not null then
    perform audit_write(v_company, v_area, v_action, v_summary, v_entity);
  end if;
  return null;
end;
$$;

revoke execute on function audit_row() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 3. KORREKTURWUNSCH ABLEHNEN
-- ─────────────────────────────────────────────────────────────────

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

  perform audit_write(
    v_doc.company_id, 'billing', 'reject_correction',
    'Korrekturwunsch von ' || audit_person_label(v_doc.trainer_id) || ' zu '
      || audit_billing_doc_label(v_doc.kind, v_doc.number, v_doc.version)
      || ' abgelehnt, freigegeben' || coalesce(': „' || left(v_comment, 300) || '“', ''),
    v_doc.id
  );

  insert into billing_notifications (company_id, document_id, recipient_id, kind, message)
  select v_doc.company_id, v_doc.id, v_doc.trainer_id, 'correction_rejected', v_comment
  where billing_notify_recipient_ok(v_doc.trainer_id, 'correction_rejected');
end;
$$;

revoke all on function reject_billing_correction_request(uuid, text) from public, anon;
grant execute on function reject_billing_correction_request(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 4. KURS BEARBEITEN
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
  v_old_partner_id uuid;
  v_changes text[] := '{}';
  v_old_type text;
  v_new_type text;
  v_old_studio text;
  v_new_studio text;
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

  -- Verlauf: was sich geändert hat (alte Werte aus v_lead/v_partner, vor dem Update).
  v_old_partner_id := case when v_has_partner and v_partner.status = 'completed' then v_partner.trainer_id end;
  select name into v_old_type from course_types where id = v_lead.course_type_id;
  select name into v_new_type from course_types where id = p_course_type_id;
  select name into v_old_studio from studios where id = v_lead.studio_id;
  select name into v_new_studio from studios where id = p_studio_id;
  if p_trainer_id <> v_lead.trainer_id then
    v_changes := v_changes || ('Trainer:in ' || audit_person_label(v_lead.trainer_id) || ' → ' || audit_person_label(p_trainer_id));
  end if;
  if p_team_teach_trainer_id is distinct from v_old_partner_id then
    v_changes := v_changes || case
      when p_team_teach_trainer_id is null then 'Team Teach mit ' || audit_person_label(v_old_partner_id) || ' entfernt'
      when v_old_partner_id is null then 'Team Teach mit ' || audit_person_label(p_team_teach_trainer_id)
      else 'Team Teach ' || audit_person_label(v_old_partner_id) || ' → ' || audit_person_label(p_team_teach_trainer_id)
    end;
  end if;
  if p_studio_id <> v_lead.studio_id then
    v_changes := v_changes || ('Studio ' || v_old_studio || ' → ' || v_new_studio);
  end if;
  if p_course_type_id <> v_lead.course_type_id then
    v_changes := v_changes || ('Kurstyp ' || v_old_type || ' → ' || v_new_type);
  end if;
  if p_date <> v_lead.date then
    v_changes := v_changes || ('Datum ' || to_char(v_lead.date, 'DD.MM.YYYY') || ' → ' || to_char(p_date, 'DD.MM.YYYY'));
  end if;
  if p_start_time <> v_lead.start_time or p_end_time <> v_lead.end_time then
    v_changes := v_changes || ('Zeit ' || to_char(v_lead.start_time, 'HH24:MI') || '–' || to_char(v_lead.end_time, 'HH24:MI')
      || ' → ' || to_char(p_start_time, 'HH24:MI') || '–' || to_char(p_end_time, 'HH24:MI'));
  end if;
  if p_participant_count is distinct from v_lead.participant_count then
    v_changes := v_changes || ('Teilnehmende ' || coalesce(v_lead.participant_count::text, '–')
      || ' → ' || coalesce(p_participant_count::text, '–'));
  end if;
  if v_notes is distinct from v_lead.notes then
    v_changes := v_changes || 'Notiz geändert'::text;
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

  if cardinality(v_changes) > 0 then
    perform audit_write(
      v_company_id, 'course', 'update',
      'Kurs ' || coalesce(v_old_type, '') || ' am ' || to_char(v_lead.date, 'DD.MM.YYYY') || ' '
        || to_char(v_lead.start_time, 'HH24:MI') || ' (' || coalesce(v_old_studio, '') || ') bearbeitet: '
        || array_to_string(v_changes, ', '),
      v_lead.id
    );
  end if;

  return v_lead.id;
end;
$$;

revoke all on function admin_update_course_session(uuid, uuid, uuid, uuid, date, time, time, integer, text, uuid)
  from public, anon;
grant execute on function admin_update_course_session(uuid, uuid, uuid, uuid, date, time, time, integer, text, uuid)
  to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 5. ÜBERWEISUNGSDATEI ERSTELLT (SEPA/CSV)
-- ─────────────────────────────────────────────────────────────────

create or replace function log_billing_payment_export(
  target_company_id uuid,
  p_month date,
  p_format text,
  p_count integer,
  p_total numeric,
  p_execution_date date default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_months text[] := array['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August',
                           'September', 'Oktober', 'November', 'Dezember'];
begin
  if not billing_can_read_payments(target_company_id) then
    raise exception 'not_authorized';
  end if;
  if p_format not in ('sepa', 'csv') or p_month is null or coalesce(p_count, -1) < 0 then
    raise exception 'invalid_input';
  end if;

  perform audit_write(
    target_company_id, 'billing', 'payment_export',
    case p_format when 'sepa' then 'SEPA-Datei' else 'Überweisungsliste (CSV)' end
      || ' für ' || v_months[extract(month from p_month)::int] || ' ' || extract(year from p_month)::int
      || ' erstellt: ' || p_count || case when p_count = 1 then ' Überweisung, ' else ' Überweisungen, ' end
      || audit_euro(p_total)
      || coalesce(', Ausführung am ' || to_char(p_execution_date, 'DD.MM.YYYY'), '')
  );
end;
$$;

revoke all on function log_billing_payment_export(uuid, date, text, integer, numeric, date) from public, anon;
grant execute on function log_billing_payment_export(uuid, date, text, integer, numeric, date) to authenticated;
