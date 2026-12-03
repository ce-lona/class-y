-- Korrektur mit Vorschlägen (Spezifikation design/prototypes/korrektur-vorschlaege-SPEC.md).
--
-- Bisher schrieb eine Trainer:in bei „Korrektur anfordern“ nur Freitext. Jetzt wählt sie Fälle
-- (Punkte) mit dem betroffenen Kurs; Admins bzw. die Kurskoordination übernehmen sie mit einem Klick.
--
--   • billing_correction_items: Punkte eines Korrekturwunschs (billing_comments.kind =
--     'correction_request'). Lesen nur über RPCs, Schreiben nur über RPCs.
--   • request_billing_correction(beleg, text, punkte): neuer Korrekturwunsch mit Punkten. Der Text ist
--     optional, wenn Punkte da sind. comment_billing_document bleibt (ohne Punkte) erhalten.
--   • get_billing_correction_options(beleg): Auswahl für den Dialog der Trainer:in (Kurse des Belegs,
--     Plan-Termine des Monats, Kurstypen, Studios, Kolleg:innen, Vereinbarung).
--   • apply / reject / mark_done / reopen _billing_correction_item: Entscheidung je Punkt.
--     Übernehmen ändert die Daten sofort; die neue Version entsteht wie bisher unter „Korrekturen“.
--     Kurskoordination nur für Kurse ihres Studios, Vertragsart/Vergütung nur Firmen-Admins.
--     „Rückgängig“ stellt den alten Stand wieder her, solange der Korrekturwunsch offen ist.
--   • finish_billing_correction(kommentar): „Fertig“. Ohne Änderung an der Abrechnung wird der Beleg
--     wieder freigegeben (alles abgelehnt: Mail an die Trainer:in wie beim Ablehnen).
--   • reject_billing_correction_request: lehnt zusätzlich alle offenen Punkte ab; nicht mehr möglich,
--     wenn schon Punkte übernommen sind.
--   • get_billing_correction_items(firma, monat): Punkte für Admin-Drawer und Korrekturverlauf.
--   • get_my_billing_correction_history(): Korrekturverlauf der Trainer:in (ohne Infos zu anderen).
--   • billing_pending_notifications: neue Spalte correction_points (Punkte als Text für die Mail).

-- ─────────────────────────────────────────────────────────────────
-- 1. TABELLE
-- ─────────────────────────────────────────────────────────────────

-- Korrekturwunsch nur mit Punkten: Text darf leer sein.
alter table billing_comments drop constraint if exists billing_comments_body_check;
alter table billing_comments add constraint billing_comments_body_check check (length(body) <= 2000);

create table billing_correction_items (
  id               uuid primary key default gen_random_uuid(),
  comment_id       uuid not null references billing_comments(id) on delete cascade,
  document_id      uuid not null references billing_documents(id) on delete cascade,
  company_id       uuid not null references companies(id) on delete cascade,
  trainer_id       uuid not null references profiles(id),
  position         integer not null check (position between 1 and 50),
  kind             text not null check (kind in (
                     'missing_session', 'extra_session', 'session_change',
                     'contract_type', 'contract_rate', 'other')),
  session_id       uuid references course_sessions(id) on delete set null,
  plan_slot_id     uuid references course_plan_slots(id) on delete set null,
  other_session_id uuid references course_sessions(id) on delete set null,
  proposal         jsonb not null default '{}'::jsonb,
  before           jsonb not null default '{}'::jsonb,
  note             text check (note is null or length(note) <= 1000),
  status           text not null default 'open'
                     check (status in ('open', 'accepted', 'adjusted', 'rejected', 'done')),
  decided_by       uuid references profiles(id) on delete set null,
  decided_at       timestamptz,
  decision_note    text check (decision_note is null or length(decision_note) <= 1000),
  strike_other     boolean not null default false,
  adjustment       jsonb,
  applied          jsonb,
  created_at       timestamptz not null default now(),
  unique (comment_id, position)
);

create index billing_correction_items_document_idx on billing_correction_items (document_id);
create index billing_correction_items_company_idx on billing_correction_items (company_id);
create index billing_correction_items_trainer_idx on billing_correction_items (trainer_id);

comment on table billing_correction_items is
  'Punkte eines Korrekturwunschs (Kurs fehlt/zu viel/falsch, Vertragsart, Vergütung, Sonstiges). Nur über RPCs.';

alter table billing_correction_items enable row level security;
create policy "billing_correction_items: platform_admin liest"
  on billing_correction_items for select
  using (is_platform_admin());
revoke insert, update, delete on billing_correction_items from anon, authenticated;

-- „Als Person ansehen“: nur lesen.
drop trigger if exists read_only_view_billing_correction_items on billing_correction_items;
create trigger read_only_view_billing_correction_items
  before insert or update or delete on billing_correction_items
  for each row execute function guard_read_only_view();

-- ─────────────────────────────────────────────────────────────────
-- 2. HILFEN
-- ─────────────────────────────────────────────────────────────────

-- 2026-11-19 → „Do 19.11.“
create or replace function billing_correction_day(p_date date)
returns text language sql immutable set search_path = public as $$
  select case when p_date is null then '' else
    (array['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'])[extract(isodow from p_date)::int]
    || ' ' || to_char(p_date, 'DD.MM.') end;
$$;

create or replace function billing_correction_month_label(p_date date)
returns text language sql immutable set search_path = public as $$
  select case when p_date is null then null else
    (array['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September',
           'Oktober', 'November', 'Dezember'])[extract(month from p_date)::int]
    || ' ' || extract(year from p_date)::int end;
$$;

-- Punkt als eine Zeile Text (Mail an Admins, Verlauf).
create or replace function billing_correction_item_text(p billing_correction_items)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_pr jsonb := p.proposal || coalesce(p.adjustment, '{}'::jsonb);
  v_b jsonb := p.before;
  v_parts text[] := '{}';
  v_since text;
begin
  v_since := case when v_pr ->> 'valid_from' is null then 'schon immer'
                  else 'ab ' || billing_correction_month_label((v_pr ->> 'valid_from')::date) end;
  case p.kind
    when 'missing_session' then
      return 'Kurs fehlt: ' || concat_ws(' · ',
        billing_correction_day((v_pr ->> 'date')::date),
        (v_pr ->> 'start_time') || '–' || (v_pr ->> 'end_time'),
        v_pr ->> 'course_type_name', v_pr ->> 'studio_name');
    when 'extra_session' then
      return 'Kurs zu viel: ' || concat_ws(' · ',
        billing_correction_day((v_b ->> 'date')::date),
        (v_b ->> 'start_time') || '–' || (v_b ->> 'end_time'),
        v_b ->> 'course_type_name',
        case v_pr ->> 'reason'
          when 'cancelled' then 'ausgefallen'
          when 'substituted' then 'vertreten' || coalesce(' von ' || (v_pr ->> 'substituted_by_name'), '')
          when 'duplicate' then 'doppelt eingetragen'
        end);
    when 'session_change' then
      if v_pr ? 'start_time' and v_pr ->> 'start_time' is distinct from v_b ->> 'start_time' then
        v_parts := v_parts || ('Beginn ' || (v_b ->> 'start_time') || ' → ' || (v_pr ->> 'start_time'));
      end if;
      if v_pr ? 'end_time' and v_pr ->> 'end_time' is distinct from v_b ->> 'end_time' then
        v_parts := v_parts || ('Ende ' || (v_b ->> 'end_time') || ' → ' || (v_pr ->> 'end_time'));
      end if;
      if v_pr ? 'course_type_id' and v_pr ->> 'course_type_id' is distinct from v_b ->> 'course_type_id' then
        v_parts := v_parts || ('Kurstyp ' || coalesce(v_b ->> 'course_type_name', '–') || ' → '
          || coalesce(v_pr ->> 'course_type_name', '–'));
      end if;
      if v_pr ? 'participant_count' and v_pr ->> 'participant_count' is distinct from v_b ->> 'participant_count' then
        v_parts := v_parts || ('Teilnehmer ' || coalesce(v_b ->> 'participant_count', '–') || ' → '
          || coalesce(v_pr ->> 'participant_count', '–'));
      end if;
      return 'Kurs falsch erfasst: ' || concat_ws(' · ',
        billing_correction_day((v_b ->> 'date')::date), v_b ->> 'course_type_name',
        nullif(array_to_string(v_parts, ', '), ''));
    when 'contract_type' then
      return 'Vertragsart falsch: ' || employment_type_label(v_b ->> 'employment_type') || ' → '
        || employment_type_label(v_pr ->> 'employment_type') || ' (' || v_since || ')';
    when 'contract_rate' then
      return 'Vergütung falsch: ' || audit_euro((v_b ->> 'rate_amount')::numeric) || ' → '
        || audit_euro((v_pr ->> 'rate_amount')::numeric) || ' (' || v_since || ')';
    else
      return 'Etwas anderes: ' || left(coalesce(p.note, ''), 300);
  end case;
end;
$$;

-- Darf die angemeldete Person über den Punkt entscheiden? Rechte wie „Abrechnungen ausstellen“;
-- Kurskoordination nur für Kurse ihres Studios, Vertragsart und Vergütung nur Firmen-Admins.
create or replace function billing_correction_can_decide(p billing_correction_items)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_studio uuid;
begin
  if not billing_can_issue(p.company_id, null) then
    return false;
  end if;
  if is_platform_admin() or is_company_admin(p.company_id) then
    return true;
  end if;
  if p.kind in ('contract_type', 'contract_rate') then
    return false;
  end if;
  if p.kind = 'other' then
    return true;
  end if;
  v_studio := coalesce(
    (select cs.studio_id from course_sessions cs where cs.id = p.session_id),
    (select cp.studio_id from course_plan_slots sl join course_plans cp on cp.id = sl.course_plan_id
     where sl.id = p.plan_slot_id),
    nullif(p.proposal ->> 'studio_id', '')::uuid,
    nullif(p.before ->> 'studio_id', '')::uuid
  );
  return v_studio is not null and is_studio_coordinator(v_studio);
end;
$$;

-- Vereinbarung ab einem späteren Datum: alte endet am Vortag, neue Fassung (Kopie) beginnt am Datum.
create or replace function billing_correction_split_contract(p_contract_id uuid, p_from date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v contracts%rowtype;
  v_new contracts%rowtype;
begin
  select * into v from contracts where id = p_contract_id for update;
  if not found then
    raise exception 'contract_not_found';
  end if;
  if p_from <= v.valid_from or (v.valid_to is not null and p_from > v.valid_to) then
    raise exception 'invalid_valid_from';
  end if;
  v_new := v;
  v_new.id := gen_random_uuid();
  v_new.valid_from := p_from;
  v_new.created_at := now();
  update contracts set valid_to = p_from - 1 where id = v.id;
  insert into contracts select (v_new).*;
  insert into contract_studios (contract_id, studio_id)
  select v_new.id, x.studio_id from contract_studios x where x.contract_id = v.id;
  return v_new.id;
end;
$$;

-- Vereinbarung, die im Belegmonat gilt (für Vertragsart/Vergütung).
create or replace function billing_correction_contract(p_doc billing_documents)
returns contracts language sql stable security definer set search_path = public as $$
  select c.*
  from contracts c
  where c.trainer_id = p_doc.trainer_id
    and c.company_id = p_doc.company_id
    and c.status in ('active', 'ended')
    and c.valid_from <= (p_doc.month + interval '1 month' - interval '1 day')::date
    and (c.valid_to is null or c.valid_to >= p_doc.month)
  order by (c.status = 'active') desc, c.valid_from desc, c.created_at desc
  limit 1;
$$;

revoke all on function
  billing_correction_day(date),
  billing_correction_month_label(date),
  billing_correction_item_text(billing_correction_items),
  billing_correction_can_decide(billing_correction_items),
  billing_correction_split_contract(uuid, date),
  billing_correction_contract(billing_documents)
from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 3. KORREKTURWUNSCH MIT PUNKTEN
-- ─────────────────────────────────────────────────────────────────

create or replace function request_billing_correction(
  target_document_id uuid, p_body text, p_items jsonb default '[]'::jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_doc billing_documents%rowtype;
  v_body text := trim(coalesce(p_body, ''));
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_comment_id uuid;
  v_el jsonb;
  v_pos integer := 0;
  v_kind text;
  v_note text;
  v_date date;
  v_session course_sessions%rowtype;
  v_line jsonb;
  v_slot record;
  v_other course_sessions%rowtype;
  v_contract contracts%rowtype;
  v_studio studios%rowtype;
  v_type course_types%rowtype;
  v_start time;
  v_end time;
  v_pc integer;
  v_valid_from date;
  v_proposal jsonb;
  v_before jsonb;
  v_session_id uuid;
  v_slot_id uuid;
  v_other_id uuid;
  v_reason text;
  v_sub uuid;
  v_type_id uuid;
  v_amount numeric;
  v_month_end date;
begin
  select * into v_doc from billing_documents
  where id = target_document_id and trainer_id = auth.uid()
  for update;
  if not found then
    raise exception 'document_not_found';
  end if;
  if jsonb_typeof(v_items) <> 'array' then
    raise exception 'invalid_items';
  end if;
  if jsonb_array_length(v_items) > 30 then
    raise exception 'too_many_items';
  end if;
  if length(v_body) > 2000 then
    raise exception 'comment_too_long';
  end if;
  if v_body = '' and jsonb_array_length(v_items) = 0 then
    raise exception 'comment_required';
  end if;

  -- Ältere Nachweise (ausgestellt, ohne Prüffrist): nur kommentieren, ohne Punkte.
  if v_doc.kind = 'statement' and v_doc.status = 'issued' then
    if jsonb_array_length(v_items) > 0 or v_body = '' then
      raise exception 'document_not_correctable';
    end if;
    insert into billing_comments (document_id, author_id, kind, body)
    values (v_doc.id, auth.uid(), 'comment', v_body)
    returning id into v_comment_id;
    return v_comment_id;
  end if;

  if v_doc.kind not in ('credit_note', 'statement')
     or v_doc.status not in ('open', 'approved', 'auto_approved', 'correction_requested') then
    raise exception 'document_not_correctable';
  end if;

  insert into billing_comments (document_id, author_id, kind, body)
  values (v_doc.id, auth.uid(), 'correction_request', v_body)
  returning id into v_comment_id;

  v_month_end := (v_doc.month + interval '1 month' - interval '1 day')::date;

  for v_el in select value from jsonb_array_elements(v_items) loop
    v_pos := v_pos + 1;
    v_kind := v_el ->> 'kind';
    v_note := nullif(trim(coalesce(v_el ->> 'note', '')), '');
    if v_note is not null and length(v_note) > 1000 then
      raise exception 'note_too_long';
    end if;
    v_proposal := '{}'::jsonb;
    v_before := '{}'::jsonb;
    v_session_id := null;
    v_slot_id := null;
    v_other_id := null;

    if v_kind in ('extra_session', 'session_change') then
      -- Kurs muss auf dem Beleg stehen und der Person gehören.
      v_session_id := nullif(v_el ->> 'session_id', '')::uuid;
      select l into v_line
      from jsonb_array_elements(coalesce(v_doc.snapshot -> 'lines', '[]'::jsonb)) l
      where l ->> 'key' = 'session:' || coalesce(v_session_id::text, '-')
      limit 1;
      if v_line is null then
        raise exception 'session_not_on_document';
      end if;
      select * into v_session from course_sessions where id = v_session_id;
      if not found or v_session.trainer_id <> auth.uid() then
        raise exception 'session_not_on_document';
      end if;
      v_before := jsonb_build_object(
        'date', v_session.date,
        'start_time', to_char(v_session.start_time, 'HH24:MI'),
        'end_time', to_char(v_session.end_time, 'HH24:MI'),
        'course_type_id', v_session.course_type_id,
        'course_type_name', coalesce((select ct.name from course_types ct where ct.id = v_session.course_type_id), v_line ->> 'course'),
        'studio_id', v_session.studio_id,
        'studio_name', coalesce((select s.name from studios s where s.id = v_session.studio_id), v_line ->> 'studio'),
        'participant_count', v_session.participant_count,
        'fee', (v_line ->> 'fee')::numeric,
        'slot_id', v_session.course_plan_slot_id
      );
    end if;

    case v_kind
      when 'missing_session' then
        v_date := nullif(v_el ->> 'date', '')::date;
        if v_date is null or v_date < v_doc.month or v_date > v_month_end or v_date > current_date then
          raise exception 'date_not_in_month';
        end if;
        v_pc := nullif(v_el ->> 'participant_count', '')::integer;
        if v_pc is not null and (v_pc < 0 or v_pc > 999) then
          raise exception 'invalid_participant_count';
        end if;
        v_slot_id := nullif(v_el ->> 'slot_id', '')::uuid;
        if v_slot_id is not null then
          select sl.id, sl.start_time, sl.end_time, sl.weekday, sl.trainer_id, sl.course_type_id,
                 cp.studio_id, cp.valid_from, cp.valid_to
            into v_slot
          from course_plan_slots sl
          join course_plans cp on cp.id = sl.course_plan_id
          join studios s on s.id = cp.studio_id
          where sl.id = v_slot_id and s.company_id = v_doc.company_id;
          if not found then
            raise exception 'slot_not_found';
          end if;
          if v_slot.weekday <> extract(isodow from v_date)::smallint
             or v_slot.valid_from > v_date or (v_slot.valid_to is not null and v_slot.valid_to < v_date) then
            raise exception 'slot_date_mismatch';
          end if;
          if exists (select 1 from course_sessions cs
                     where cs.course_plan_slot_id = v_slot_id and cs.date = v_date
                       and cs.trainer_id = auth.uid() and cs.status = 'completed') then
            raise exception 'already_logged';
          end if;
          v_type_id := coalesce(v_slot.course_type_id, nullif(v_el ->> 'course_type_id', '')::uuid);
          select * into v_studio from studios where id = v_slot.studio_id;
          select * into v_other from course_sessions cs
          where cs.course_plan_slot_id = v_slot_id and cs.date = v_date
            and cs.trainer_id <> auth.uid() and cs.team_teach_of is null and cs.status = 'completed'
          order by cs.logged_at
          limit 1;
          v_other_id := case when found then v_other.id end;
          v_proposal := jsonb_build_object(
            'date', v_date, 'slot_id', v_slot_id,
            'studio_id', v_studio.id, 'studio_name', v_studio.name,
            'course_type_id', v_type_id,
            'course_type_name', (select ct.name from course_types ct where ct.id = v_type_id),
            'start_time', to_char(v_slot.start_time, 'HH24:MI'),
            'end_time', to_char(v_slot.end_time, 'HH24:MI'),
            'participant_count', v_pc,
            'slot_trainer_id', v_slot.trainer_id,
            'slot_trainer_name', (select coalesce(nullif(trim(p.full_name), ''), 'Unbekannt')
                                  from profiles p where p.id = v_slot.trainer_id));
          if v_other_id is not null then
            v_before := jsonb_build_object('other_trainer_id', v_other.trainer_id);
          end if;
        else
          select * into v_studio from studios
          where id = nullif(v_el ->> 'studio_id', '')::uuid and company_id = v_doc.company_id;
          if not found then
            raise exception 'studio_not_found';
          end if;
          select * into v_type from course_types
          where id = nullif(v_el ->> 'course_type_id', '')::uuid and company_id = v_doc.company_id
            and approval_status = 'approved';
          if not found then
            raise exception 'course_type_required';
          end if;
          v_start := nullif(v_el ->> 'start_time', '')::time;
          v_end := nullif(v_el ->> 'end_time', '')::time;
          if v_start is null or v_end is null or v_end <= v_start then
            raise exception 'invalid_time_range';
          end if;
          v_proposal := jsonb_build_object(
            'date', v_date, 'studio_id', v_studio.id, 'studio_name', v_studio.name,
            'course_type_id', v_type.id, 'course_type_name', v_type.name,
            'start_time', to_char(v_start, 'HH24:MI'), 'end_time', to_char(v_end, 'HH24:MI'),
            'participant_count', v_pc);
        end if;

      when 'extra_session' then
        v_reason := v_el ->> 'reason';
        if v_reason is null or v_reason not in ('cancelled', 'substituted', 'duplicate') then
          raise exception 'invalid_reason';
        end if;
        v_sub := case when v_reason = 'substituted' then nullif(v_el ->> 'substituted_by', '')::uuid end;
        if v_sub is not null and (v_sub = auth.uid() or not exists (
             select 1 from contracts c where c.trainer_id = v_sub and c.company_id = v_doc.company_id)) then
          raise exception 'invalid_substitute';
        end if;
        v_proposal := jsonb_build_object('reason', v_reason)
          || case when v_sub is not null then jsonb_build_object(
               'substituted_by', v_sub,
               'substituted_by_name', (select coalesce(nullif(trim(p.full_name), ''), 'Unbekannt')
                                       from profiles p where p.id = v_sub))
             else '{}'::jsonb end;

      when 'session_change' then
        if v_el ? 'start_time' then
          v_start := nullif(v_el ->> 'start_time', '')::time;
          if v_start is null then raise exception 'invalid_time_range'; end if;
          v_proposal := v_proposal || jsonb_build_object('start_time', to_char(v_start, 'HH24:MI'));
        end if;
        if v_el ? 'end_time' then
          v_end := nullif(v_el ->> 'end_time', '')::time;
          if v_end is null then raise exception 'invalid_time_range'; end if;
          v_proposal := v_proposal || jsonb_build_object('end_time', to_char(v_end, 'HH24:MI'));
        end if;
        if coalesce((v_proposal ->> 'end_time')::time, v_session.end_time)
           <= coalesce((v_proposal ->> 'start_time')::time, v_session.start_time) then
          raise exception 'invalid_time_range';
        end if;
        if v_el ? 'course_type_id' then
          select * into v_type from course_types
          where id = nullif(v_el ->> 'course_type_id', '')::uuid and company_id = v_doc.company_id
            and (approval_status = 'approved' or id = v_session.course_type_id);
          if not found then
            raise exception 'course_type_required';
          end if;
          v_proposal := v_proposal || jsonb_build_object('course_type_id', v_type.id, 'course_type_name', v_type.name);
        end if;
        if v_el ? 'participant_count' then
          v_pc := nullif(v_el ->> 'participant_count', '')::integer;
          if v_pc is not null and (v_pc < 0 or v_pc > 999) then
            raise exception 'invalid_participant_count';
          end if;
          v_proposal := v_proposal || jsonb_build_object('participant_count', v_pc);
        end if;
        -- Nur echte Änderungen zählen.
        if not exists (
          select 1 from jsonb_each(v_proposal) e
          where e.key in ('start_time', 'end_time', 'course_type_id', 'participant_count')
            and e.value is distinct from coalesce(v_before -> e.key, 'null'::jsonb)
        ) then
          raise exception 'nothing_changed';
        end if;

      when 'contract_type', 'contract_rate' then
        v_contract := billing_correction_contract(v_doc);
        if v_contract.id is null then
          raise exception 'contract_not_found';
        end if;
        v_valid_from := nullif(v_el ->> 'valid_from', '')::date;
        if v_valid_from is not null and v_valid_from <> date_trunc('month', v_valid_from)::date then
          raise exception 'invalid_valid_from';
        end if;
        v_before := jsonb_build_object(
          'contract_id', v_contract.id, 'employment_type', v_contract.employment_type,
          'rate_model', v_contract.rate_model, 'rate_amount', v_contract.rate_amount,
          'valid_from', v_contract.valid_from);
        if v_kind = 'contract_type' then
          if (v_el ->> 'employment_type') is null
             or (v_el ->> 'employment_type') not in ('freelancer', 'minijob', 'festangestellt')
             or (v_el ->> 'employment_type') is not distinct from v_contract.employment_type then
            raise exception 'invalid_employment_type';
          end if;
          v_proposal := jsonb_build_object('employment_type', v_el ->> 'employment_type', 'valid_from', v_valid_from);
        else
          v_amount := nullif(v_el ->> 'rate_amount', '')::numeric;
          if v_amount is null or v_amount < 0 or v_amount > 100000 or v_amount = v_contract.rate_amount then
            raise exception 'invalid_rate_amount';
          end if;
          v_proposal := jsonb_build_object('rate_amount', round(v_amount, 2), 'valid_from', v_valid_from);
        end if;

      when 'other' then
        if v_note is null then
          raise exception 'note_required';
        end if;

      else
        raise exception 'invalid_kind';
    end case;

    insert into billing_correction_items (
      comment_id, document_id, company_id, trainer_id, position, kind, session_id, plan_slot_id,
      other_session_id, proposal, before, note
    ) values (
      v_comment_id, v_doc.id, v_doc.company_id, v_doc.trainer_id, v_pos, v_kind, v_session_id, v_slot_id,
      v_other_id, v_proposal, v_before, v_note
    );
  end loop;

  update billing_documents set status = 'correction_requested'
  where id = v_doc.id and status <> 'correction_requested';

  return v_comment_id;
end;
$$;

revoke all on function request_billing_correction(uuid, text, jsonb) from public, anon;
grant execute on function request_billing_correction(uuid, text, jsonb) to authenticated;

-- Bisherige Funktion (Freitext) läuft über die neue.
create or replace function comment_billing_document(target_document_id uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_body), '') = '' then
    raise exception 'comment_required';
  end if;
  perform request_billing_correction(target_document_id, p_body, '[]'::jsonb);
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 4. AUSWAHL FÜR DEN DIALOG DER TRAINER:IN
-- ─────────────────────────────────────────────────────────────────

create or replace function get_billing_correction_options(target_document_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := effective_user_id();
  v_doc billing_documents%rowtype;
  v_contract contracts%rowtype;
  v_from date;
  v_to date;
  v_result jsonb;
begin
  select * into v_doc from billing_documents where id = target_document_id and trainer_id = v_me;
  if not found then
    raise exception 'document_not_found';
  end if;
  v_from := v_doc.month;
  v_to := least((v_doc.month + interval '1 month' - interval '1 day')::date, current_date);
  v_contract := billing_correction_contract(v_doc);

  with days as (
    select d::date as day from generate_series(v_from, v_to, interval '1 day') d
  ),
  cleared as (
    -- Studios, in denen die Person am Tag eine gültige Vereinbarung hat (wie trainer_cleared_for_studio,
    -- ohne Prüfung des Aufrufers).
    select dy.day, s.id as studio_id
    from days dy
    join studios s on s.company_id = v_doc.company_id
    where exists (
      select 1 from contracts c
      where c.trainer_id = v_me and c.company_id = v_doc.company_id
        and c.status in ('active', 'ended') and c.approval_status = 'approved'
        and c.valid_from <= dy.day and (c.valid_to is null or c.valid_to >= dy.day)
        and (not exists (select 1 from contract_studios x where x.contract_id = c.id)
             or exists (select 1 from contract_studios x where x.contract_id = c.id and x.studio_id = s.id))
    )
  ),
  slots as (
    select cl.day, sl.id as slot_id, cp.studio_id, s.name as studio_name,
           to_char(sl.start_time, 'HH24:MI') as start_time, to_char(sl.end_time, 'HH24:MI') as end_time,
           sl.course_type_id, coalesce(ct.name, sl.title) as course_type_name,
           sl.trainer_id as scheduled_trainer_id,
           (select coalesce(nullif(trim(p.full_name), ''), '') from profiles p where p.id = sl.trainer_id) as scheduled_trainer_name,
           exists (select 1 from course_sessions o
                   where o.course_plan_slot_id = sl.id and o.date = cl.day and o.trainer_id <> v_me
                     and o.status = 'completed' and o.team_teach_of is null) as taken
    from cleared cl
    join course_plans cp on cp.studio_id = cl.studio_id
      and cp.valid_from <= cl.day and (cp.valid_to is null or cp.valid_to >= cl.day)
      and (cp.status = 'active' or cp.valid_to is not null)
    join course_plan_slots sl on sl.course_plan_id = cp.id and sl.weekday = extract(isodow from cl.day)::smallint
    join studios s on s.id = cp.studio_id
    left join course_types ct on ct.id = sl.course_type_id
    where not exists (
      select 1 from course_sessions mine
      where mine.course_plan_slot_id = sl.id and mine.date = cl.day and mine.trainer_id = v_me
        and mine.status = 'completed')
  )
  select jsonb_build_object(
    'document_id', v_doc.id,
    'month', v_doc.month,
    'kind', v_doc.kind,
    'contract', case when v_contract.id is null then null else jsonb_build_object(
      'id', v_contract.id, 'employment_type', v_contract.employment_type,
      'rate_model', v_contract.rate_model, 'rate_amount', v_contract.rate_amount,
      'valid_from', v_contract.valid_from) end,
    'participants_mode', (course_settings_for(v_doc.company_id)).participants_mode,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
          'session_id', substr(l ->> 'key', 9),
          'date', l ->> 'date', 'start_time', l ->> 'start', 'end_time', l ->> 'end',
          'course_type_name', l ->> 'course', 'studio_name', l ->> 'studio', 'studio_id', l ->> 'studio_id',
          'fee', (l ->> 'fee')::numeric,
          'course_type_id', cs.course_type_id,
          'participant_count', cs.participant_count,
          'exists', cs.id is not null and cs.trainer_id = v_me)
        order by l ->> 'date', l ->> 'start')
      from jsonb_array_elements(coalesce(v_doc.snapshot -> 'lines', '[]'::jsonb)) l
      left join course_sessions cs on cs.id::text = substr(l ->> 'key', 9)
      where l ->> 'key' like 'session:%'), '[]'::jsonb),
    'slots', coalesce((
      select jsonb_agg(jsonb_build_object(
          'date', x.day, 'slot_id', x.slot_id, 'studio_id', x.studio_id, 'studio_name', x.studio_name,
          'start_time', x.start_time, 'end_time', x.end_time, 'course_type_id', x.course_type_id,
          'course_type_name', x.course_type_name,
          'scheduled_trainer_id', x.scheduled_trainer_id, 'scheduled_trainer_name', x.scheduled_trainer_name,
          'mine', x.scheduled_trainer_id is not distinct from v_me, 'taken', x.taken)
        order by x.day, x.start_time, x.studio_name)
      from slots x), '[]'::jsonb),
    'studios', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name)
      from studios s
      where s.company_id = v_doc.company_id
        and exists (select 1 from cleared cl where cl.studio_id = s.id)), '[]'::jsonb),
    'course_types', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', ct.id, 'name', ct.name, 'duration', ct.default_duration_min,
          'studio_ids', coalesce((select jsonb_agg(cts.studio_id) from course_type_studios cts
                                  where cts.course_type_id = ct.id), '[]'::jsonb))
        order by ct.name)
      from course_types ct
      where ct.company_id = v_doc.company_id and ct.approval_status = 'approved'), '[]'::jsonb),
    'colleagues', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name)
      from (
        select distinct p.id, coalesce(nullif(trim(p.full_name), ''), 'Unbekannt') as name
        from contracts c join profiles p on p.id = c.trainer_id
        where c.company_id = v_doc.company_id and c.trainer_id <> v_me
          and c.status in ('active', 'ended')
          and c.valid_from <= v_to and (c.valid_to is null or c.valid_to >= v_from)
      ) x), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function get_billing_correction_options(uuid) from public, anon;
grant execute on function get_billing_correction_options(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 5. ENTSCHEIDEN
-- ─────────────────────────────────────────────────────────────────

create or replace function apply_billing_correction_item(
  p_item_id uuid, p_overrides jsonb default null, p_strike_other boolean default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_item billing_correction_items%rowtype;
  v_doc billing_documents%rowtype;
  v_comment billing_comments%rowtype;
  v_adj jsonb := '{}'::jsonb;
  v_eff jsonb;
  v_applied jsonb := '{}'::jsonb;
  v_session course_sessions%rowtype;
  v_lead course_sessions%rowtype;
  v_other course_sessions%rowtype;
  v_own course_sessions%rowtype;
  v_slot record;
  v_date date;
  v_start time;
  v_end time;
  v_type_id uuid;
  v_pc integer;
  v_late date;
  v_new_id uuid;
  v_partner_trainer uuid;
  v_sub uuid;
  v_contract contracts%rowtype;
  v_target_id uuid;
  v_from date;
  v_rows jsonb;
  v_reason text;
  k text;
begin
  select * into v_item from billing_correction_items where id = p_item_id for update;
  if not found then
    raise exception 'item_not_found';
  end if;
  if not billing_correction_can_decide(v_item) then
    raise exception 'not_authorized';
  end if;
  select * into v_comment from billing_comments where id = v_item.comment_id;
  if v_item.status <> 'open' or v_comment.resolved_at is not null then
    raise exception 'item_not_open';
  end if;
  select * into v_doc from billing_documents where id = v_item.document_id for update;
  if v_doc.status <> 'correction_requested' then
    raise exception 'document_not_correction_requested';
  end if;
  if v_item.kind = 'other' then
    raise exception 'item_manual';
  end if;

  -- Anpassen: nur bestimmte Felder, nur bei „fehlt“ und „falsch erfasst“ (Vergütung: Betrag).
  if p_overrides is not null and jsonb_typeof(p_overrides) = 'object' then
    for k in select jsonb_object_keys(p_overrides) loop
      if (v_item.kind = 'missing_session'
          and k in ('start_time', 'end_time', 'course_type_id', 'participant_count', 'studio_id'))
         or (v_item.kind = 'session_change' and k in ('start_time', 'end_time', 'course_type_id', 'participant_count'))
         or (v_item.kind = 'contract_rate' and k = 'rate_amount') then
        if (v_item.proposal || v_item.before) -> k is distinct from p_overrides -> k then
          v_adj := v_adj || jsonb_build_object(k, p_overrides -> k);
        end if;
      else
        raise exception 'invalid_override';
      end if;
    end loop;
    if v_item.kind = 'missing_session' and v_item.plan_slot_id is not null and v_adj ? 'studio_id' then
      raise exception 'plan_course_locked';
    end if;
    if v_adj ? 'course_type_id' then
      v_adj := v_adj || jsonb_build_object('course_type_name',
        (select ct.name from course_types ct where ct.id = nullif(v_adj ->> 'course_type_id', '')::uuid
           and ct.company_id = v_item.company_id));
    end if;
    if v_adj ? 'studio_id' then
      v_adj := v_adj || jsonb_build_object('studio_name',
        (select s.name from studios s where s.id = nullif(v_adj ->> 'studio_id', '')::uuid
           and s.company_id = v_item.company_id));
      if v_adj ->> 'studio_name' is null then
        raise exception 'studio_not_found';
      end if;
    end if;
  end if;
  v_eff := v_item.proposal || v_adj;

  case v_item.kind
    -- ── Kurs fehlt ────────────────────────────────────────────────
    when 'missing_session' then
      v_date := (v_eff ->> 'date')::date;
      v_start := (v_eff ->> 'start_time')::time;
      v_end := (v_eff ->> 'end_time')::time;
      v_type_id := nullif(v_eff ->> 'course_type_id', '')::uuid;
      v_pc := nullif(v_eff ->> 'participant_count', '')::integer;
      if v_start is null or v_end is null or v_end <= v_start then
        raise exception 'invalid_time_range';
      end if;

      if v_item.plan_slot_id is null then
        if v_item.proposal ->> 'slot_id' is not null then
          raise exception 'slot_not_found';
        end if;
        v_new_id := log_course_for_trainer(
          (v_eff ->> 'studio_id')::uuid, v_item.trainer_id, v_date, v_start, v_end, v_type_id, v_pc,
          v_item.note, null);
        v_applied := jsonb_build_object('created', v_new_id);
      else
        select sl.id, sl.trainer_id, sl.course_type_id, cp.studio_id into v_slot
        from course_plan_slots sl join course_plans cp on cp.id = sl.course_plan_id
        where sl.id = v_item.plan_slot_id;
        v_type_id := coalesce(v_type_id, v_slot.course_type_id);
        if v_type_id is null then
          raise exception 'course_type_required';
        end if;

        -- Vereinbarung am Kurstag; vor Vertragsbeginn (Monat vorbei) als Nachmeldung.
        if not trainer_cleared_for_studio(v_item.trainer_id, v_slot.studio_id, v_date) then
          v_late := late_course_billing_month(v_item.company_id, v_item.trainer_id, v_slot.studio_id, v_date);
          if v_late is null then
            raise exception 'trainer_not_cleared';
          end if;
        end if;

        select * into v_own from course_sessions
        where course_plan_slot_id = v_slot.id and date = v_date and trainer_id = v_item.trainer_id
        for update;
        if found and v_own.status = 'completed' then
          raise exception 'already_logged';
        end if;

        select * into v_other from course_sessions cs
        where cs.course_plan_slot_id = v_slot.id and cs.date = v_date
          and cs.trainer_id <> v_item.trainer_id and cs.team_teach_of is null and cs.status = 'completed'
        order by (cs.id = v_item.other_session_id) desc, cs.logged_at
        limit 1
        for update;

        if v_other.id is not null and p_strike_other is null then
          raise exception 'strike_decision_required';
        end if;

        if v_other.id is not null and p_strike_other and v_own.id is null then
          -- Eintrag der anderen Person auf sie umtragen (dort gestrichen, hier gegeben).
          v_applied := jsonb_build_object('moved', jsonb_build_object(
            'id', v_other.id, 'trainer_id', v_other.trainer_id, 'is_substitution', v_other.is_substitution,
            'billing_month', v_other.billing_month, 'participant_count', v_other.participant_count,
            'start_time', v_other.start_time, 'end_time', v_other.end_time,
            'course_type_id', v_other.course_type_id));
          update course_sessions
          set trainer_id = v_item.trainer_id,
              is_substitution = v_slot.trainer_id is distinct from v_item.trainer_id,
              billing_month = v_late,
              participant_count = coalesce(v_pc, v_other.participant_count),
              start_time = v_start, end_time = v_end, course_type_id = v_type_id
          where id = v_other.id;
          v_new_id := v_other.id;
        else
          if v_other.id is not null and p_strike_other then
            v_applied := jsonb_build_object('struck', jsonb_build_object(
              'id', v_other.id, 'status', v_other.status, 'participant_count', v_other.participant_count));
            update course_sessions set status = 'cancelled' where id = v_other.id;
          end if;
          if v_own.id is not null then
            v_applied := v_applied || jsonb_build_object('reopened', jsonb_build_object(
              'id', v_own.id, 'status', v_own.status, 'participant_count', v_own.participant_count,
              'billing_month', v_own.billing_month, 'start_time', v_own.start_time,
              'end_time', v_own.end_time, 'course_type_id', v_own.course_type_id));
            update course_sessions
            set status = 'completed', participant_count = coalesce(v_pc, participant_count),
                billing_month = v_late, start_time = v_start, end_time = v_end, course_type_id = v_type_id
            where id = v_own.id;
            v_new_id := v_own.id;
          else
            insert into course_sessions (
              studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time, trainer_id,
              is_substitution, status, notes, participant_count, logged_by, billing_month
            ) values (
              v_slot.studio_id, v_slot.id, v_type_id, v_date, v_start, v_end, v_item.trainer_id,
              v_slot.trainer_id is distinct from v_item.trainer_id, 'completed', v_item.note, v_pc,
              auth.uid(), v_late
            ) returning id into v_new_id;
            v_applied := v_applied || jsonb_build_object('created', v_new_id);
          end if;
        end if;

        update course_sessions
        set review_status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
        where id = v_new_id and review_status = 'pending';
      end if;

    -- ── Kurs zu viel ──────────────────────────────────────────────
    when 'extra_session' then
      select * into v_session from course_sessions where id = v_item.session_id for update;
      if not found or v_session.trainer_id <> v_item.trainer_id then
        raise exception 'session_changed';
      end if;
      v_reason := v_item.proposal ->> 'reason';
      v_sub := nullif(v_item.proposal ->> 'substituted_by', '')::uuid;

      if v_reason = 'duplicate' and not exists (select 1 from course_sessions p where p.team_teach_of = v_session.id) then
        v_applied := jsonb_build_object('deleted', to_jsonb(v_session));
        delete from course_sessions where id = v_session.id;
      elsif v_reason = 'substituted' and v_sub is not null then
        if not trainer_cleared_for_studio(v_sub, v_session.studio_id, v_session.date) then
          raise exception 'trainer_not_cleared';
        end if;
        if v_session.course_plan_slot_id is not null and exists (
          select 1 from course_sessions o
          where o.course_plan_slot_id = v_session.course_plan_slot_id and o.date = v_session.date
            and o.trainer_id = v_sub) then
          raise exception 'already_logged';
        end if;
        v_applied := jsonb_build_object('updated', jsonb_build_object(
          'id', v_session.id, 'trainer_id', v_session.trainer_id,
          'is_substitution', v_session.is_substitution, 'billing_month', v_session.billing_month));
        update course_sessions
        set trainer_id = v_sub,
            is_substitution = case when course_plan_slot_id is null then is_substitution
                                   else (select sl.trainer_id is distinct from v_sub
                                         from course_plan_slots sl where sl.id = course_plan_slot_id) end,
            billing_month = null
        where id = v_session.id;
      else
        -- Ausgefallen (oder Vertretung ohne Namen): bei ihr nicht gegeben.
        v_applied := jsonb_build_object('updated', jsonb_build_object(
          'id', v_session.id, 'status', v_session.status));
        update course_sessions set status = 'cancelled' where id = v_session.id;
      end if;

    -- ── Kurs falsch erfasst ───────────────────────────────────────
    when 'session_change' then
      select * into v_session from course_sessions where id = v_item.session_id;
      if not found or v_session.trainer_id <> v_item.trainer_id or v_session.status <> 'completed' then
        raise exception 'session_changed';
      end if;
      if v_session.team_teach_of is not null then
        select * into v_lead from course_sessions where id = v_session.team_teach_of;
        v_partner_trainer := v_session.trainer_id;
      else
        v_lead := v_session;
        select p.trainer_id into v_partner_trainer from course_sessions p
        where p.team_teach_of = v_lead.id and p.status = 'completed'
        order by p.id limit 1;
      end if;
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'start_time', x.start_time, 'end_time', x.end_time,
               'course_type_id', x.course_type_id, 'participant_count', x.participant_count)), '[]'::jsonb)
        into v_rows
      from course_sessions x where x.id = v_lead.id or x.team_teach_of = v_lead.id;
      v_applied := jsonb_build_object('changed', v_rows);

      perform admin_update_course_session(
        v_lead.id, v_lead.trainer_id, v_lead.studio_id,
        coalesce(nullif(v_eff ->> 'course_type_id', '')::uuid, v_lead.course_type_id),
        v_lead.date,
        coalesce((v_eff ->> 'start_time')::time, v_lead.start_time),
        coalesce((v_eff ->> 'end_time')::time, v_lead.end_time),
        case when v_eff ? 'participant_count' then nullif(v_eff ->> 'participant_count', '')::integer
             else v_lead.participant_count end,
        v_lead.notes,
        v_partner_trainer);

    -- ── Vertragsart / Vergütung (nur Firmen-Admins) ───────────────
    when 'contract_type', 'contract_rate' then
      select * into v_contract from contracts where id = (v_item.before ->> 'contract_id')::uuid for update;
      if not found then
        raise exception 'contract_not_found';
      end if;
      v_from := nullif(v_eff ->> 'valid_from', '')::date;
      if v_from is not null and v_from > v_contract.valid_from then
        v_target_id := billing_correction_split_contract(v_contract.id, v_from);
        v_applied := jsonb_build_object('split', jsonb_build_object(
          'old_id', v_contract.id, 'old_valid_to', v_contract.valid_to, 'new_id', v_target_id));
      else
        v_target_id := v_contract.id;
        v_applied := jsonb_build_object('contract', jsonb_build_object(
          'id', v_contract.id, 'employment_type', v_contract.employment_type,
          'rate_amount', v_contract.rate_amount, 'confirmed_at', v_contract.confirmed_at,
          'confirmed_by', v_contract.confirmed_by, 'credit_note_form', v_contract.credit_note_form,
          'credit_note_label', v_contract.credit_note_label));
      end if;

      if v_item.kind = 'contract_type' then
        perform contract_apply_employment_type(v_target_id, v_eff ->> 'employment_type', 'Korrekturwunsch');
        -- Beleg des Monats passt nicht mehr zur Vertragsart: ersetzt, kein Storno (wie 03.12.).
        if v_from is null or v_from <= v_doc.month then
          if v_doc.paid_at is not null then
            raise exception 'document_paid';
          end if;
          v_applied := v_applied || jsonb_build_object('document', jsonb_build_object(
            'id', v_doc.id, 'status', v_doc.status));
          update billing_documents set status = 'superseded' where id = v_doc.id;
        end if;
      else
        if nullif(v_eff ->> 'rate_amount', '')::numeric is null or (v_eff ->> 'rate_amount')::numeric < 0 then
          raise exception 'invalid_rate_amount';
        end if;
        update contracts set rate_amount = round((v_eff ->> 'rate_amount')::numeric, 2) where id = v_target_id;
        perform audit_write(
          v_item.company_id, 'contract', 'update',
          'Vergütung von ' || audit_person_label(v_item.trainer_id) || ': '
            || audit_euro(v_contract.rate_amount) || ' → ' || audit_euro((v_eff ->> 'rate_amount')::numeric)
            || case when v_from is not null and v_from > v_contract.valid_from
                    then ' ab ' || to_char(v_from, 'DD.MM.YYYY') else '' end
            || ' (Korrekturwunsch)',
          v_target_id);
      end if;
  end case;

  update billing_correction_items
  set status = case when v_adj = '{}'::jsonb then 'accepted' else 'adjusted' end,
      adjustment = nullif(v_adj, '{}'::jsonb),
      strike_other = coalesce(p_strike_other, false),
      applied = v_applied,
      decided_by = auth.uid(),
      decided_at = now(),
      decision_note = null
  where id = v_item.id
  returning * into v_item;

  perform audit_write(
    v_item.company_id, 'billing', 'correction_item',
    'Korrekturwunsch von ' || audit_person_label(v_item.trainer_id) || ' übernommen: '
      || billing_correction_item_text(v_item),
    v_item.document_id);

  return v_applied;
end;
$$;

create or replace function reject_billing_correction_item(p_item_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item billing_correction_items%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into v_item from billing_correction_items where id = p_item_id for update;
  if not found or not billing_correction_can_decide(v_item) then
    raise exception 'not_authorized';
  end if;
  if v_item.status <> 'open'
     or exists (select 1 from billing_comments c where c.id = v_item.comment_id and c.resolved_at is not null) then
    raise exception 'item_not_open';
  end if;
  if v_note is not null and length(v_note) > 1000 then
    raise exception 'comment_too_long';
  end if;
  update billing_correction_items
  set status = 'rejected', decision_note = v_note, decided_by = auth.uid(), decided_at = now()
  where id = p_item_id;
end;
$$;

create or replace function mark_billing_correction_item_done(p_item_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item billing_correction_items%rowtype;
begin
  select * into v_item from billing_correction_items where id = p_item_id for update;
  if not found or not billing_correction_can_decide(v_item) then
    raise exception 'not_authorized';
  end if;
  if v_item.status <> 'open'
     or exists (select 1 from billing_comments c where c.id = v_item.comment_id and c.resolved_at is not null) then
    raise exception 'item_not_open';
  end if;
  if v_item.kind <> 'other' then
    raise exception 'item_not_manual';
  end if;
  update billing_correction_items
  set status = 'done', decided_by = auth.uid(), decided_at = now()
  where id = p_item_id;
end;
$$;

-- „Rückgängig“: alten Stand wiederherstellen, solange der Korrekturwunsch offen ist.
create or replace function reopen_billing_correction_item(p_item_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item billing_correction_items%rowtype;
  v_a jsonb;
  v_x jsonb;
  v_old_valid_to date;
begin
  select * into v_item from billing_correction_items where id = p_item_id for update;
  if not found or not billing_correction_can_decide(v_item) then
    raise exception 'not_authorized';
  end if;
  if v_item.status = 'open' then
    return;
  end if;
  if exists (select 1 from billing_comments c where c.id = v_item.comment_id and c.resolved_at is not null) then
    raise exception 'item_not_open';
  end if;
  v_a := coalesce(v_item.applied, '{}'::jsonb);

  if v_item.status in ('accepted', 'adjusted') then
    if v_a ? 'created' then
      delete from course_sessions where id = (v_a ->> 'created')::uuid;
    end if;
    if v_a ? 'moved' then
      v_x := v_a -> 'moved';
      update course_sessions
      set trainer_id = (v_x ->> 'trainer_id')::uuid,
          is_substitution = (v_x ->> 'is_substitution')::boolean,
          billing_month = nullif(v_x ->> 'billing_month', '')::date,
          participant_count = nullif(v_x ->> 'participant_count', '')::integer,
          start_time = (v_x ->> 'start_time')::time,
          end_time = (v_x ->> 'end_time')::time,
          course_type_id = nullif(v_x ->> 'course_type_id', '')::uuid
      where id = (v_x ->> 'id')::uuid;
    end if;
    if v_a ? 'struck' then
      v_x := v_a -> 'struck';
      update course_sessions
      set status = v_x ->> 'status', participant_count = nullif(v_x ->> 'participant_count', '')::integer
      where id = (v_x ->> 'id')::uuid;
    end if;
    if v_a ? 'reopened' then
      v_x := v_a -> 'reopened';
      update course_sessions
      set status = v_x ->> 'status',
          participant_count = nullif(v_x ->> 'participant_count', '')::integer,
          billing_month = nullif(v_x ->> 'billing_month', '')::date,
          start_time = (v_x ->> 'start_time')::time,
          end_time = (v_x ->> 'end_time')::time,
          course_type_id = nullif(v_x ->> 'course_type_id', '')::uuid
      where id = (v_x ->> 'id')::uuid;
    end if;
    if v_a ? 'deleted' then
      insert into course_sessions select (jsonb_populate_record(null::course_sessions, v_a -> 'deleted')).*;
    end if;
    if v_a ? 'updated' then
      v_x := v_a -> 'updated';
      update course_sessions
      set trainer_id = coalesce((v_x ->> 'trainer_id')::uuid, trainer_id),
          is_substitution = coalesce((v_x ->> 'is_substitution')::boolean, is_substitution),
          billing_month = case when v_x ? 'billing_month' then nullif(v_x ->> 'billing_month', '')::date
                               else billing_month end,
          status = coalesce(v_x ->> 'status', status)
      where id = (v_x ->> 'id')::uuid;
    end if;
    if v_a ? 'changed' then
      for v_x in select value from jsonb_array_elements(v_a -> 'changed') loop
        update course_sessions
        set start_time = (v_x ->> 'start_time')::time,
            end_time = (v_x ->> 'end_time')::time,
            course_type_id = nullif(v_x ->> 'course_type_id', '')::uuid,
            participant_count = nullif(v_x ->> 'participant_count', '')::integer
        where id = (v_x ->> 'id')::uuid;
      end loop;
    end if;
    if v_a ? 'document' then
      update billing_documents set status = v_a -> 'document' ->> 'status'
      where id = (v_a -> 'document' ->> 'id')::uuid and status = 'superseded';
    end if;
    if v_a ? 'split' then
      v_x := v_a -> 'split';
      delete from contracts where id = (v_x ->> 'new_id')::uuid;
      v_old_valid_to := nullif(v_x ->> 'old_valid_to', '')::date;
      update contracts set valid_to = v_old_valid_to where id = (v_x ->> 'old_id')::uuid;
    end if;
    if v_a ? 'contract' then
      v_x := v_a -> 'contract';
      update contracts
      set employment_type = v_x ->> 'employment_type',
          rate_amount = (v_x ->> 'rate_amount')::numeric,
          confirmed_at = nullif(v_x ->> 'confirmed_at', '')::timestamptz,
          confirmed_by = nullif(v_x ->> 'confirmed_by', '')::uuid,
          credit_note_form = v_x ->> 'credit_note_form',
          credit_note_label = v_x ->> 'credit_note_label'
      where id = (v_x ->> 'id')::uuid;
    end if;
    perform audit_write(
      v_item.company_id, 'billing', 'correction_item',
      'Korrekturwunsch von ' || audit_person_label(v_item.trainer_id) || ' rückgängig: '
        || billing_correction_item_text(v_item),
      v_item.document_id);
  end if;

  update billing_correction_items
  set status = 'open', decided_by = null, decided_at = null, decision_note = null,
      adjustment = null, applied = null, strike_other = false
  where id = p_item_id;
end;
$$;

-- „Fertig“: Korrekturwunsch erledigt. Ändert sich an der Abrechnung nichts, wird der Beleg wieder
-- freigegeben; sind alle Punkte abgelehnt, bekommt die Trainer:in die Mail „abgelehnt“.
create or replace function finish_billing_correction(p_comment_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_comment billing_comments%rowtype;
  v_doc billing_documents%rowtype;
  v_open integer;
  v_taken integer;
  v_changed boolean;
  v_approved boolean := false;
  v_message text;
begin
  select * into v_comment from billing_comments where id = p_comment_id and kind = 'correction_request' for update;
  if not found then
    raise exception 'not_authorized';
  end if;
  select * into v_doc from billing_documents where id = v_comment.document_id for update;
  if not billing_can_issue(v_doc.company_id, null) then
    raise exception 'not_authorized';
  end if;
  if v_comment.resolved_at is not null then
    return jsonb_build_object('approved', false);
  end if;

  select count(*) filter (where status = 'open'),
         count(*) filter (where status in ('accepted', 'adjusted', 'done'))
    into v_open, v_taken
  from billing_correction_items where comment_id = p_comment_id;
  if v_open > 0 then
    raise exception 'items_open';
  end if;

  update billing_comments set resolved_at = now(), resolved_by = auth.uid() where id = p_comment_id;

  if v_doc.status = 'correction_requested'
     and not exists (
       select 1 from billing_comments c
       where c.document_id = v_doc.id and c.kind = 'correction_request' and c.resolved_at is null) then
    select exists (
      select 1 from billing_preview_rows(v_doc.company_id, v_doc.month, null) r
      where r.trainer_id = v_doc.trainer_id and r.kind = v_doc.kind and r.purpose = v_doc.purpose
        and r.current_document_id = v_doc.id and r.change <> 'unchanged'
    ) into v_changed;
    if not v_changed then
      update billing_documents set status = 'approved' where id = v_doc.id;
      v_approved := true;
      if v_taken = 0 then
        select string_agg(i.decision_note, E'\n' order by i.position) into v_message
        from billing_correction_items i where i.comment_id = p_comment_id and i.decision_note is not null;
        insert into billing_notifications (company_id, document_id, recipient_id, kind, message)
        select v_doc.company_id, v_doc.id, v_doc.trainer_id, 'correction_rejected', left(v_message, 2000)
        where billing_notify_recipient_ok(v_doc.trainer_id, 'correction_rejected');
      end if;
    end if;
  end if;

  perform audit_write(
    v_doc.company_id, 'billing', 'correction_finish',
    'Korrekturwunsch von ' || audit_person_label(v_doc.trainer_id) || ' zu '
      || audit_billing_doc_label(v_doc.kind, v_doc.number, v_doc.version) || ' entschieden'
      || case when v_approved then ', Beleg freigegeben' else '' end,
    v_doc.id);

  return jsonb_build_object('approved', v_approved);
end;
$$;

-- Ganzen Korrekturwunsch ablehnen: offene Punkte gelten als abgelehnt. Nicht mehr, wenn schon
-- Punkte übernommen sind (dann je Punkt entscheiden und „Fertig“).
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
  if exists (
    select 1 from billing_correction_items i
    join billing_comments c on c.id = i.comment_id
    where i.document_id = target_document_id and c.resolved_at is null
      and i.status in ('accepted', 'adjusted')
  ) then
    raise exception 'correction_items_applied';
  end if;

  update billing_documents
  set status = 'approved'
  where id = target_document_id
    and kind in ('credit_note', 'statement')
    and status = 'correction_requested';
  if not found then
    raise exception 'document_not_correction_requested';
  end if;

  update billing_correction_items i
  set status = 'rejected', decision_note = coalesce(i.decision_note, left(v_comment, 1000)),
      decided_by = auth.uid(), decided_at = now()
  from billing_comments c
  where c.id = i.comment_id and i.document_id = target_document_id
    and c.resolved_at is null and i.status = 'open';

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

revoke all on function apply_billing_correction_item(uuid, jsonb, boolean) from public, anon;
grant execute on function apply_billing_correction_item(uuid, jsonb, boolean) to authenticated;
revoke all on function reject_billing_correction_item(uuid, text) from public, anon;
grant execute on function reject_billing_correction_item(uuid, text) to authenticated;
revoke all on function mark_billing_correction_item_done(uuid) from public, anon;
grant execute on function mark_billing_correction_item_done(uuid) to authenticated;
revoke all on function reopen_billing_correction_item(uuid) from public, anon;
grant execute on function reopen_billing_correction_item(uuid) to authenticated;
revoke all on function finish_billing_correction(uuid) from public, anon;
grant execute on function finish_billing_correction(uuid) to authenticated;
revoke all on function reject_billing_correction_request(uuid, text) from public, anon;
grant execute on function reject_billing_correction_request(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 6. LISTEN
-- ─────────────────────────────────────────────────────────────────

-- Punkte aller Korrekturwünsche eines Monats (Admin-Drawer, Zeile unter „Zu prüfen“, Verlauf).
create or replace function get_billing_correction_items(target_company_id uuid, p_month date)
returns table (
  id uuid,
  comment_id uuid,
  document_id uuid,
  document_kind text,
  document_number text,
  document_version integer,
  document_status text,
  document_net numeric,
  document_gross numeric,
  trainer_id uuid,
  trainer_name text,
  comment_body text,
  comment_created_at timestamptz,
  comment_resolved_at timestamptz,
  resolved_by_name text,
  "position" integer,
  kind text,
  status text,
  note text,
  proposal jsonb,
  before jsonb,
  adjustment jsonb,
  decision_note text,
  decided_by_name text,
  decided_at timestamptz,
  strike_other boolean,
  session jsonb,
  other_trainer_id uuid,
  other_trainer_name text,
  other_document_number text,
  other_amount numeric,
  amount_delta numeric,
  can_decide boolean,
  replaced_by_number text,
  replaced_by_version integer,
  replaced_by_gross numeric,
  replaced_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_month date := date_trunc('month', p_month)::date;
  v_round boolean := coalesce((billing_rules_for(target_company_id)).round_45, false);
begin
  if not (acts_as_platform_admin() or is_company_admin(target_company_id)
          or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
  with base as (
    select i.*, i as item_row, d.kind as d_kind, d.number as d_number, d.version as d_version, d.status as d_status,
           d.net as d_net, d.gross as d_gross, d.month as d_month,
           c.body as c_body, c.created_at as c_created, c.resolved_at as c_resolved, c.resolved_by as c_resolved_by,
           i.proposal || coalesce(i.adjustment, '{}'::jsonb) as eff
    from billing_correction_items i
    join billing_documents d on d.id = i.document_id
    join billing_comments c on c.id = i.comment_id
    where i.company_id = target_company_id
      and d.month = v_month
      and billing_document_access(d.id) in ('full', 'status')
  )
  select b.id, b.comment_id, b.document_id, b.d_kind, b.d_number, b.d_version, b.d_status, b.d_net, b.d_gross,
         b.trainer_id,
         coalesce(nullif(trim(tp.full_name), ''), 'Unbekannt'),
         b.c_body, b.c_created, b.c_resolved, rp.full_name,
         b.position, b.kind, b.status, b.note, b.proposal, b.before, b.adjustment, b.decision_note,
         dp.full_name, b.decided_at, b.strike_other,
         case when cs.id is null then null else jsonb_build_object(
           'date', cs.date, 'start_time', to_char(cs.start_time, 'HH24:MI'), 'end_time', to_char(cs.end_time, 'HH24:MI'),
           'course_type_name', (select ct.name from course_types ct where ct.id = cs.course_type_id),
           'studio_name', (select s.name from studios s where s.id = cs.studio_id),
           'participant_count', cs.participant_count, 'status', cs.status) end,
         ot.trainer_id,
         case when ot.trainer_id is not null
              then coalesce(nullif(trim(op.full_name), ''), 'Unbekannt') end,
         od.number,
         coalesce(
           (select (l ->> 'fee')::numeric
            from jsonb_array_elements(coalesce(od.snapshot -> 'lines', '[]'::jsonb)) l
            where l ->> 'key' = 'session:' || ot.id::text limit 1),
           (select billing_line_fee(oc.rate_model, oc.rate_amount,
                     (extract(epoch from (ot.end_time - ot.start_time)) / 60)::integer, v_round)
            from billing_contract_on(target_company_id, ot.trainer_id, ot.date) oc where oc.id is not null)),
         case b.kind
           when 'missing_session' then
             (select billing_line_fee(mc.rate_model, mc.rate_amount,
                       (extract(epoch from ((b.eff ->> 'end_time')::time - (b.eff ->> 'start_time')::time)) / 60)::integer,
                       v_round)
              from billing_contract_on(target_company_id, b.trainer_id, (b.eff ->> 'date')::date) mc
              where mc.id is not null)
           when 'extra_session' then -(b.before ->> 'fee')::numeric
           when 'session_change' then
             (select billing_line_fee(mc.rate_model, mc.rate_amount,
                       (extract(epoch from (coalesce((b.eff ->> 'end_time')::time, (b.before ->> 'end_time')::time)
                                            - coalesce((b.eff ->> 'start_time')::time, (b.before ->> 'start_time')::time))) / 60)::integer,
                       v_round)
              from billing_contract_on(target_company_id, b.trainer_id, (b.before ->> 'date')::date) mc
              where mc.id is not null) - (b.before ->> 'fee')::numeric
         end,
         billing_correction_can_decide(b.item_row),
         nd.number, nd.version, nd.gross, nd.created_at
  from base b
  left join profiles tp on tp.id = b.trainer_id
  left join profiles rp on rp.id = b.c_resolved_by
  left join profiles dp on dp.id = b.decided_by
  left join course_sessions cs on cs.id = b.session_id
  left join lateral (
    -- Andere Person, die den Plan-Termin (noch) als gegeben eingetragen hat; nach dem Streichen die
    -- ursprüngliche Person.
    select o.id, o.trainer_id, o.date, o.start_time, o.end_time
    from course_sessions o
    where b.kind = 'missing_session' and b.plan_slot_id is not null
      and o.course_plan_slot_id = b.plan_slot_id and o.date = (b.proposal ->> 'date')::date
      and o.trainer_id <> b.trainer_id and o.team_teach_of is null and o.status = 'completed'
    union all
    select o.id, (b.applied -> 'moved' ->> 'trainer_id')::uuid, o.date, o.start_time, o.end_time
    from course_sessions o
    where b.applied ? 'moved' and o.id = (b.applied -> 'moved' ->> 'id')::uuid
    union all
    select o.id, o.trainer_id, o.date, o.start_time, o.end_time
    from course_sessions o
    where b.applied ? 'struck' and o.id = (b.applied -> 'struck' ->> 'id')::uuid
    limit 1
  ) ot on true
  left join profiles op on op.id = ot.trainer_id
  left join lateral (
    select x.* from billing_documents x
    where x.company_id = target_company_id and x.trainer_id = ot.trainer_id and x.month = b.d_month
      and x.kind in ('credit_note', 'statement') and x.purpose = 'courses'
    order by (x.status not in ('cancelled', 'superseded')) desc, x.created_at desc
    limit 1
  ) od on ot.trainer_id is not null
  left join lateral (
    select x.number, x.version, x.gross, x.created_at
    from billing_documents x
    where x.replaces_id = b.document_id and x.kind in ('credit_note', 'statement')
    order by x.created_at desc limit 1
  ) nd on true
  order by b.c_created desc, b.position;
end;
$$;

revoke all on function get_billing_correction_items(uuid, date) from public, anon;
grant execute on function get_billing_correction_items(uuid, date) to authenticated;

-- Korrekturverlauf der Trainer:in: eigene Korrekturwünsche mit Punkten, Entscheidung und neuer
-- Version. Keine Infos zu anderen Trainer:innen.
create or replace function get_my_billing_correction_history()
returns table (
  comment_id uuid,
  document_id uuid,
  document_kind text,
  document_number text,
  document_version integer,
  document_status text,
  document_gross numeric,
  company_name text,
  month date,
  body text,
  created_at timestamptz,
  resolved_at timestamptz,
  items jsonb,
  new_document_number text,
  new_document_version integer,
  new_document_gross numeric,
  new_document_created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select c.id, d.id, d.kind, d.number, d.version, d.status, d.gross,
         d.snapshot -> 'issuer' ->> 'name', d.month, c.body, c.created_at, c.resolved_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
               'id', i.id, 'position', i.position, 'kind', i.kind, 'status', i.status, 'note', i.note,
               'proposal', i.proposal - array['slot_trainer_id', 'slot_trainer_name'],
               'before', i.before - array['other_trainer_id'],
               'adjustment', i.adjustment, 'decision_note', i.decision_note, 'decided_at', i.decided_at)
             order by i.position)
           from billing_correction_items i where i.comment_id = c.id), '[]'::jsonb),
         nd.number, nd.version, nd.gross, nd.created_at
  from billing_comments c
  join billing_documents d on d.id = c.document_id
  left join lateral (
    select x.number, x.version, x.gross, x.created_at
    from billing_documents x
    where x.replaces_id = d.id and x.kind in ('credit_note', 'statement')
    order by x.created_at desc limit 1
  ) nd on true
  where d.trainer_id = effective_user_id()
    and c.kind = 'correction_request'
  order by c.created_at desc;
$$;

revoke all on function get_my_billing_correction_history() from public, anon;
grant execute on function get_my_billing_correction_history() to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 7. MAIL: Punkte im Korrekturwunsch
-- ─────────────────────────────────────────────────────────────────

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
  message text,
  document_id uuid,
  period_from date,
  period_to date,
  course_count integer,
  studio_count integer,
  company_logo_path text,
  company_address text,
  correction_points text[]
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
      or (n.kind in ('review_reminder', 'document_ready') and d.status <> 'open')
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
         c.message,
         d.id,
         coalesce((d.snapshot ->> 'period_from')::date, d.month),
         coalesce((d.snapshot ->> 'period_to')::date, (d.month + interval '1 month - 1 day')::date),
         case when d.snapshot ? 'course_count' then (d.snapshot ->> 'course_count')::integer end,
         (select count(distinct l ->> 'studio_id')::integer
            from jsonb_array_elements(coalesce(d.snapshot -> 'lines', '[]'::jsonb)) l
           where l ->> 'studio_id' is not null),
         co.logo_path,
         nullif(concat_ws(', ',
           nullif(trim(concat_ws(' ', d.snapshot -> 'issuer' ->> 'street', d.snapshot -> 'issuer' ->> 'house_number')), ''),
           nullif(trim(concat_ws(' ', d.snapshot -> 'issuer' ->> 'postal_code', d.snapshot -> 'issuer' ->> 'city')), '')
         ), ''),
         (select array_agg(billing_correction_item_text(i) order by i.position)
            from billing_correction_items i where i.comment_id = c.comment_id)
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
