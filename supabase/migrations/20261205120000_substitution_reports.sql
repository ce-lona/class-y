-- Vertretungen melden und bestätigen (Prototyp „Vertretungen bestätigen“, Stand 05.12.2026).
--
-- Bisher zählte „Kurs von Kolleg:innen vertreten“ sofort: die Vertretung trug den Plan-Termin der
-- Kolleg:in ein, und der Kurs fiel bei ihr ohne Rückfrage raus. Jetzt ist das eine Meldung, die die
-- andere Seite bestätigt (und, je nach Firmen-Einstellung, das Studio freigibt).
--
--   • substitution_reports: eine Meldung je Plan-Termin (Slot + Datum) und eingeteilter Person.
--       direction 'i_substituted'   – „Ich habe vertreten“ (meldet die Vertretung, bestätigt die
--                                     eingeteilte Person). Bis dahin bleibt der Kurs bei ihr.
--       direction 'was_substituted' – „Ich wurde vertreten“ (meldet die eingeteilte Person, bestätigt
--                                     die Vertretung; ohne Namen „Weiß ich nicht“ → das Studio trägt
--                                     ein). Der Kurs zählt bei der meldenden Person sofort nicht mehr.
--     Status: pending_party (Gegenseite bestätigt) → pending_studio (Studio gibt frei, nur mit
--     Firmen-Schalter) → accepted. declined = Gegenseite widerspricht (nur Mitteilung an die meldende
--     Person, die zurückziehen kann), rejected = Studio lehnt ab, withdrawn = zurückgezogen.
--     Lesen/Schreiben nur über die RPCs unten.
--   • company_course_settings.substitution_studio_approval (Standard an): Studio gibt Übergaben frei.
--   • Annahme (substitution_report_apply): Hat die eingeteilte Person den Termin selbst eingetragen,
--     wird ihr Eintrag auf die Vertretung umgetragen, sonst wird er für die Vertretung angelegt (mit
--     Teilnehmerzahl/Kurstyp aus der Meldung). Steht der Kursmonat der Vertretung schon auf einem
--     Beleg, kommt der Kurs auf ihre nächste Gutschrift (billing_month, wie Nachmeldungen). Stand der
--     Kurs schon auf dem Beleg der eingeteilten Person, erscheint sie unter „Korrekturen“.
--   • Abrechnung (billing_export_rows): Hat die eingeteilte Person gemeldet, dass sie vertreten wurde,
--     zählt der Termin bei ihr nicht, solange die Meldung offen oder widersprochen ist.
--   • Prüfliste (course_session_review_reasons): Eine angenommene Meldung gilt wie eine angenommene
--     Vertretungsanfrage, also keine Abweichung „andere Trainer:in“.
--   • Rechte: Trainer:innen nur für eigene Meldungen; Firmen-Admins, Plattform-Admins und die
--     Kurskoordination des Studios entscheiden, bestätigen stellvertretend, erinnern, nehmen zurück.
--     „Als Person ansehen“: Lesefunktionen fragen effective_user_id() bzw. acts_as_platform_admin().
--   • Datenschutz: Beim Anonymisieren einer Person entfallen die Freitexte ihrer Meldungen.

-- ─────────────────────────────────────────────────────────────────
-- 1. EINSTELLUNG
-- ─────────────────────────────────────────────────────────────────

alter table company_course_settings
  add column substitution_studio_approval boolean not null default true;

comment on column company_course_settings.substitution_studio_approval is
  'Vertretungsmeldungen: nach der Bestätigung der Gegenseite gibt das Studio die Übergabe frei.';

-- course_settings_for baut die Zeile positionsweise: um die neue Spalte ergänzen.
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
        s.updated_by,
        s.open_slots,
        s.open_slot_label,
        s.substitution_studio_approval
      )::company_course_settings
      from company_course_settings s
      where s.company_id = p_company_id
    ),
    row(p_company_id, 'off', false, true, 0::smallint, true, now(), null, false, 'Kursspecial', true)::company_course_settings
  );
$$;
revoke all on function course_settings_for(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 2. TABELLE
-- ─────────────────────────────────────────────────────────────────

create table substitution_reports (
  id                     uuid primary key default gen_random_uuid(),
  company_id             uuid not null references companies(id) on delete cascade,
  studio_id              uuid not null references studios(id) on delete cascade,
  course_plan_slot_id    uuid not null references course_plan_slots(id) on delete cascade,
  date                   date not null,
  original_trainer_id    uuid not null references profiles(id) on delete cascade,
  substitute_trainer_id  uuid references profiles(id) on delete cascade,
  reported_by            uuid not null references profiles(id) on delete cascade,
  direction              text not null check (direction in ('i_substituted', 'was_substituted')),
  proposal               jsonb not null default '{}'::jsonb,
  note                   text check (note is null or length(note) <= 500),
  status                 text not null default 'pending_party'
                           check (status in ('pending_party', 'pending_studio', 'accepted',
                                             'declined', 'rejected', 'withdrawn')),
  party_confirmed_by     uuid references profiles(id) on delete set null,
  party_confirmed_at     timestamptz,
  confirmed_on_behalf    boolean not null default false,
  decline_note           text check (decline_note is null or length(decline_note) <= 500),
  declined_at            timestamptz,
  decided_by             uuid references profiles(id) on delete set null,
  decided_at             timestamptz,
  decision_note          text check (decision_note is null or length(decision_note) <= 500),
  reminded_at            timestamptz,
  withdrawn_at           timestamptz,
  course_session_id      uuid references course_sessions(id) on delete set null,
  applied                jsonb,
  prev                   jsonb,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint substitution_reports_different_trainers
    check (substitute_trainer_id is null or substitute_trainer_id <> original_trainer_id),
  -- Ohne Namen nur „Ich wurde vertreten“, und dann entscheidet das Studio.
  constraint substitution_reports_substitute_known
    check (substitute_trainer_id is not null
           or (direction = 'was_substituted' and status in ('pending_studio', 'rejected', 'withdrawn')))
);

-- Höchstens eine aktive Meldung je Termin und eingeteilter Person.
create unique index substitution_reports_active
  on substitution_reports (course_plan_slot_id, date, original_trainer_id)
  where status in ('pending_party', 'pending_studio', 'accepted', 'declined');

create index substitution_reports_company_idx on substitution_reports (company_id, status);
create index substitution_reports_original_idx on substitution_reports (original_trainer_id, date);
create index substitution_reports_substitute_idx on substitution_reports (substitute_trainer_id, date);

comment on table substitution_reports is
  'Vertretungsmeldungen (ich habe vertreten / ich wurde vertreten) mit Bestätigung und Studio-Freigabe. Nur über RPCs.';

alter table substitution_reports enable row level security;

create policy "substitution_reports: beteiligte und admins lesen"
  on substitution_reports for select
  using (
    original_trainer_id = auth.uid()
    or substitute_trainer_id = auth.uid()
    or reported_by = auth.uid()
    or is_platform_admin()
    or is_company_admin(company_id)
    or is_studio_coordinator(studio_id)
  );

revoke insert, update, delete on substitution_reports from anon, authenticated;

create or replace function touch_substitution_reports()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function touch_substitution_reports() from public, anon, authenticated;

create trigger substitution_reports_touch
  before update on substitution_reports
  for each row execute function touch_substitution_reports();

-- „Als Person ansehen“: nur lesen.
drop trigger if exists read_only_view_substitution_reports on substitution_reports;
create trigger read_only_view_substitution_reports
  before insert or update or delete on substitution_reports
  for each row execute function guard_read_only_view();

-- Datenschutz: Beim Anonymisieren einer Person (profiles.deleted_at) entfallen die Freitexte der
-- Meldungen, an denen sie beteiligt war. Beim Löschen des Profils greift die Kaskade.
create or replace function gdpr_clear_substitution_report_texts()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update substitution_reports
  set note = null, decline_note = null, decision_note = null, proposal = proposal - 'notes'
  where original_trainer_id = new.id or substitute_trainer_id = new.id or reported_by = new.id;
  return null;
end;
$$;
revoke execute on function gdpr_clear_substitution_report_texts() from public, anon, authenticated;

create trigger profiles_gdpr_substitution_reports
  after update of deleted_at on profiles
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function gdpr_clear_substitution_report_texts();

-- ─────────────────────────────────────────────────────────────────
-- 3. HILFEN
-- ─────────────────────────────────────────────────────────────────

-- Hat die Person am Tag eine freigegebene Vereinbarung für das Studio? (Ohne Prüfung des Aufrufers,
-- anders als trainer_cleared_for_studio.)
create or replace function substitution_trainer_cleared(p_trainer_id uuid, p_studio_id uuid, p_on date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from contracts c
    join studios s on s.company_id = c.company_id
    where s.id = p_studio_id
      and c.trainer_id = p_trainer_id
      and c.status = 'active'
      and c.approval_status = 'approved'
      and c.valid_from <= p_on
      and (c.valid_to is null or c.valid_to >= p_on)
      and (
        not exists (select 1 from contract_studios x where x.contract_id = c.id)
        or exists (select 1 from contract_studios x where x.contract_id = c.id and x.studio_id = p_studio_id)
      )
  );
$$;

-- Darf die aufrufende Person über Meldungen dieses Studios entscheiden?
create or replace function substitution_report_can_manage(p_studio_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select is_platform_admin()
      or is_company_admin((select company_id from studios where id = p_studio_id))
      or is_studio_coordinator(p_studio_id);
$$;

-- Termin der eingeteilten Person, die gemeldet hat, dass sie vertreten wurde: Solange die Meldung
-- offen oder widersprochen ist, zählt er bei ihr nicht.
create or replace function substitution_report_away(p_slot_id uuid, p_date date, p_trainer_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from substitution_reports r
    where r.course_plan_slot_id = p_slot_id
      and r.date = p_date
      and r.original_trainer_id = p_trainer_id
      and r.direction = 'was_substituted'
      and r.status in ('pending_party', 'pending_studio', 'declined')
  );
$$;

-- Kurzer Text fürs Protokoll: „Tom Krüger → Lena Berger, Mi 25.11. Rückenfit (City Nord)“.
create or replace function substitution_report_label(p substitution_reports)
returns text language sql stable security definer set search_path = public as $$
  select audit_person_label(p.original_trainer_id) || ' → '
      || coalesce(audit_person_label(p.substitute_trainer_id), '?') || ', '
      || billing_correction_day(p.date) || ' '
      || coalesce((select coalesce(nullif(trim(sl.title), ''), ct.name)
                   from course_plan_slots sl left join course_types ct on ct.id = sl.course_type_id
                   where sl.id = p.course_plan_slot_id), 'Kurs')
      || ' (' || coalesce((select name from studios where id = p.studio_id), '') || ')';
$$;

-- Fehlt für die Annahme noch die Teilnehmerzahl (Pflichtfeld in der Firma)?
create or replace function substitution_report_needs_participants(p substitution_reports)
returns boolean language sql stable security definer set search_path = public as $$
  select (course_settings_for(p.company_id)).participants_mode = 'required'
     and nullif(p.proposal ->> 'participant_count', '') is null
     and not exists (
       select 1 from course_sessions cs
       where cs.course_plan_slot_id = p.course_plan_slot_id and cs.date = p.date
         and cs.trainer_id = p.original_trainer_id and cs.team_teach_of is null
         and cs.participant_count is not null);
$$;

revoke all on function
  substitution_trainer_cleared(uuid, uuid, date),
  substitution_report_can_manage(uuid),
  substitution_report_away(uuid, date, uuid),
  substitution_report_label(substitution_reports),
  substitution_report_needs_participants(substitution_reports)
from public, anon, authenticated;

-- Übergabe ausführen: Kurs der Vertretung zuordnen. Setzt status = 'accepted', merkt sich in
-- `applied`, was geändert wurde (für „Rückgängig“). Nur aus den RPCs unten.
create or replace function substitution_report_apply(p_report_id uuid, p_participant_count integer default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r substitution_reports%rowtype;
  v_slot record;
  v_orig course_sessions%rowtype;
  v_late date;
  v_pc integer;
  v_type uuid;
  v_id uuid;
  v_applied jsonb;
begin
  select * into r from substitution_reports where id = p_report_id for update;
  if not found then
    raise exception 'report_not_found';
  end if;
  if r.substitute_trainer_id is null then
    raise exception 'substitute_required';
  end if;
  if p_participant_count is not null and (p_participant_count < 0 or p_participant_count > 999) then
    raise exception 'invalid_participants';
  end if;

  select sl.id, sl.course_type_id, sl.start_time, sl.end_time into v_slot
  from course_plan_slots sl where sl.id = r.course_plan_slot_id;
  if not found then
    raise exception 'slot_not_found';
  end if;

  -- Vereinbarung der Vertretung am Kurstag; vor Vertragsbeginn (Monat vorbei) als Nachmeldung.
  -- Steht der Kursmonat bei ihr schon auf einem Beleg: auf die nächste Gutschrift.
  if not substitution_trainer_cleared(r.substitute_trainer_id, r.studio_id, r.date) then
    v_late := late_course_billing_month(r.company_id, r.substitute_trainer_id, r.studio_id, r.date);
    if v_late is null then
      raise exception 'substitute_not_cleared';
    end if;
  elsif exists (
    select 1 from billing_documents d
    where d.company_id = r.company_id
      and d.trainer_id = r.substitute_trainer_id
      and d.month = date_trunc('month', r.date)::date
      and d.kind in ('credit_note', 'statement')
      and d.purpose = 'courses'
      and d.status not in ('cancelled', 'superseded')
      and (d.studio_id is null or d.studio_id = r.studio_id)
  ) then
    v_late := billing_late_target_month(r.company_id, r.substitute_trainer_id, r.date);
  end if;

  if exists (
    select 1 from course_sessions cs
    where cs.course_plan_slot_id = r.course_plan_slot_id and cs.date = r.date
      and cs.trainer_id = r.substitute_trainer_id
  ) then
    raise exception 'already_logged';
  end if;

  select * into v_orig from course_sessions cs
  where cs.course_plan_slot_id = r.course_plan_slot_id and cs.date = r.date
    and cs.trainer_id = r.original_trainer_id and cs.team_teach_of is null
  order by cs.logged_at
  limit 1
  for update;

  v_pc := coalesce(p_participant_count, nullif(r.proposal ->> 'participant_count', '')::integer, v_orig.participant_count);
  v_type := coalesce(nullif(r.proposal ->> 'course_type_id', '')::uuid, v_orig.course_type_id, v_slot.course_type_id);

  -- Status zuerst: Die Prüfliste (course_session_review_reasons) erkennt die Übergabe daran.
  update substitution_reports set status = 'accepted' where id = r.id;

  if v_orig.id is not null then
    v_applied := jsonb_build_object('moved', jsonb_build_object(
      'id', v_orig.id, 'trainer_id', v_orig.trainer_id, 'status', v_orig.status,
      'billing_month', v_orig.billing_month, 'participant_count', v_orig.participant_count,
      'course_type_id', v_orig.course_type_id, 'is_substitution', v_orig.is_substitution));
    update course_sessions
    set trainer_id = r.substitute_trainer_id,
        is_substitution = true,
        status = 'completed',
        billing_month = v_late,
        participant_count = v_pc,
        course_type_id = v_type
    where id = v_orig.id;
    v_id := v_orig.id;
  else
    insert into course_sessions (
      studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time, trainer_id,
      is_substitution, status, notes, participant_count, logged_by, billing_month
    ) values (
      r.studio_id, r.course_plan_slot_id, v_type, r.date, v_slot.start_time, v_slot.end_time,
      r.substitute_trainer_id, true, 'completed',
      case when r.direction = 'i_substituted' then r.note end,
      v_pc,
      case when r.direction = 'i_substituted' then r.reported_by else coalesce(auth.uid(), r.reported_by) end,
      v_late
    ) returning id into v_id;
    v_applied := jsonb_build_object('created', v_id);
  end if;

  update substitution_reports
  set course_session_id = v_id,
      applied = v_applied || jsonb_build_object('billing_month', v_late)
  where id = r.id;

  perform audit_write(r.company_id, 'course', 'substitution',
    'Vertretung übergeben: ' || substitution_report_label(r), v_id);
  return v_id;
end;
$$;

revoke all on function substitution_report_apply(uuid, integer) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 4. RPCs TRAINER:INNEN
-- ─────────────────────────────────────────────────────────────────

-- Wer kommt als Vertretung infrage? Für das Studio freigegebene Kolleg:innen am Kurstag (ohne die
-- eingeteilte Person). Für die eingeteilte Person selbst und wer das Studio verwaltet.
create or replace function get_substitution_candidates(p_slot_id uuid, p_date date)
returns table (trainer_id uuid, display_name text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_studio_id uuid;
  v_trainer uuid;
  v_partner uuid;
begin
  select cp.studio_id, sl.trainer_id, sl.team_teach_trainer_id into v_studio_id, v_trainer, v_partner
  from course_plan_slots sl join course_plans cp on cp.id = sl.course_plan_id
  where sl.id = p_slot_id;
  if v_studio_id is null then
    raise exception 'slot_not_found';
  end if;
  if not (
    effective_user_id() in (v_trainer, v_partner)
    or exists (select 1 from substitute_assignments sa
               where sa.course_plan_slot_id = p_slot_id and sa.date = p_date and sa.status = 'accepted'
                 and sa.substitute_trainer_id = effective_user_id())
    or acts_as_platform_admin()
    or is_company_admin((select company_id from studios where id = v_studio_id))
    or is_studio_coordinator(v_studio_id)
  ) then
    raise exception 'not_authorized';
  end if;

  return query
    select distinct on (c.trainer_id)
      c.trainer_id,
      coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)) as display_name
    from contracts c
    join auth.users u on u.id = c.trainer_id
    left join profiles p on p.id = c.trainer_id
    where c.company_id = (select company_id from studios where id = v_studio_id)
      and c.trainer_id is distinct from effective_user_id()
      and c.trainer_id is distinct from v_trainer
      and substitution_trainer_cleared(c.trainer_id, v_studio_id, p_date)
    order by c.trainer_id;
end;
$$;

-- Vertretung melden.
--   p_direction 'i_substituted': Aufrufer:in hat den Termin einer Kolleg:in gegeben. p_proposal mit
--     participant_count und (bei Kursspecials ohne Format) course_type_id.
--   p_direction 'was_substituted': Aufrufer:in ist eingeteilt und wurde vertreten; ohne
--     p_substitute_trainer_id („Weiß ich nicht“) trägt das Studio die Person ein.
create or replace function report_substitution(
  p_slot_id uuid,
  p_date date,
  p_direction text,
  p_substitute_trainer_id uuid default null,
  p_note text default null,
  p_proposal jsonb default '{}'::jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_slot record;
  v_effective uuid;
  v_original uuid;
  v_substitute uuid;
  v_pc integer;
  v_type uuid;
  v_proposal jsonb := '{}'::jsonb;
  v_status text;
  v_id uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'not_authorized';
  end if;
  if p_direction not in ('i_substituted', 'was_substituted') or p_date is null then
    raise exception 'invalid_input';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'note_too_long';
  end if;

  select sl.id, sl.trainer_id, sl.team_teach_trainer_id, sl.course_type_id, sl.start_time,
         cp.studio_id, s.company_id
  into v_slot
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  join studios s on s.id = cp.studio_id
  where sl.id = p_slot_id
    and sl.weekday = extract(isodow from p_date)::smallint
    and cp.valid_from <= p_date
    and (cp.valid_to is null or cp.valid_to >= p_date);
  if not found then
    raise exception 'slot_not_found';
  end if;

  -- Gemeldet wird erst ab Kursbeginn (vorher: Vertretung anfragen).
  if (p_date + v_slot.start_time) > (now() at time zone 'Europe/Berlin') then
    raise exception 'course_not_started';
  end if;

  -- Eingeteilt ist, wer im Plan steht, bzw. wer eine Vertretungsanfrage angenommen hat.
  select coalesce(sa.substitute_trainer_id, v_slot.trainer_id) into v_effective
  from (select 1) one
  left join substitute_assignments sa
    on sa.course_plan_slot_id = v_slot.id and sa.date = p_date and sa.status = 'accepted'
   and sa.original_trainer_id = v_slot.trainer_id;

  if p_direction = 'i_substituted' then
    v_original := v_effective;
    v_substitute := v_uid;
    if v_original is null then
      raise exception 'slot_without_trainer';
    end if;
    if v_original = v_uid or v_slot.team_teach_trainer_id = v_uid then
      raise exception 'own_course';
    end if;
    if not substitution_trainer_cleared(v_uid, v_slot.studio_id, p_date) then
      raise exception 'substitute_not_cleared';
    end if;
    if exists (select 1 from course_sessions cs
               where cs.course_plan_slot_id = v_slot.id and cs.date = p_date and cs.trainer_id = v_uid) then
      raise exception 'already_logged';
    end if;

    v_pc := nullif(p_proposal ->> 'participant_count', '')::integer;
    if v_pc is not null and (v_pc < 0 or v_pc > 999) then
      raise exception 'invalid_participants';
    end if;
    if v_pc is null and (course_settings_for(v_slot.company_id)).participants_mode = 'required' then
      raise exception 'participants_required';
    end if;
    v_type := nullif(p_proposal ->> 'course_type_id', '')::uuid;
    if v_slot.course_type_id is not null then
      v_type := null;
    elsif v_type is null then
      raise exception 'course_type_required';
    elsif not exists (select 1 from course_types ct where ct.id = v_type and ct.company_id = v_slot.company_id) then
      raise exception 'course_type_company_mismatch';
    end if;
    v_proposal := jsonb_strip_nulls(jsonb_build_object('participant_count', v_pc, 'course_type_id', v_type));
    v_status := 'pending_party';
  else
    if v_uid is distinct from v_effective and v_uid is distinct from v_slot.team_teach_trainer_id then
      raise exception 'not_authorized';
    end if;
    v_original := v_uid;
    v_substitute := p_substitute_trainer_id;
    if v_substitute is not null then
      if v_substitute = v_uid then
        raise exception 'invalid_substitute_trainer';
      end if;
      if not substitution_trainer_cleared(v_substitute, v_slot.studio_id, p_date) then
        raise exception 'substitute_not_cleared';
      end if;
      -- Hat die Vertretung den Termin schon selbst eingetragen, ist nichts mehr zu übergeben.
      if exists (select 1 from course_sessions cs
                 where cs.course_plan_slot_id = v_slot.id and cs.date = p_date
                   and cs.trainer_id = v_substitute) then
        raise exception 'already_logged';
      end if;
      v_status := 'pending_party';
    else
      v_status := 'pending_studio';
    end if;
  end if;

  begin
    insert into substitution_reports (
      company_id, studio_id, course_plan_slot_id, date, original_trainer_id, substitute_trainer_id,
      reported_by, direction, proposal, note, status
    ) values (
      v_slot.company_id, v_slot.studio_id, v_slot.id, p_date, v_original, v_substitute,
      v_uid, p_direction, v_proposal, v_note, v_status
    ) returning id into v_id;
  exception when unique_violation then
    raise exception 'report_exists';
  end;

  return v_id;
end;
$$;

-- Gegenseite antwortet: „Stimmt“ (p_accept) oder „Stimmt nicht“ (mit optionalem Text).
-- p_participant_count, falls die Firma die Teilnehmerzahl verlangt und sie noch fehlt.
create or replace function respond_substitution_report(
  p_report_id uuid,
  p_accept boolean,
  p_note text default null,
  p_participant_count integer default null
)
returns text language plpgsql security definer set search_path = public as $$
declare
  r substitution_reports%rowtype;
  v_party uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into r from substitution_reports where id = p_report_id for update;
  if not found then
    raise exception 'report_not_found';
  end if;
  v_party := case when r.direction = 'i_substituted' then r.original_trainer_id else r.substitute_trainer_id end;
  if auth.uid() is null or auth.uid() is distinct from v_party then
    raise exception 'not_authorized';
  end if;
  if r.status <> 'pending_party' then
    raise exception 'report_not_pending';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'note_too_long';
  end if;

  if not coalesce(p_accept, false) then
    update substitution_reports
    set status = 'declined', decline_note = v_note, declined_at = now()
    where id = r.id;
    return 'declined';
  end if;

  if p_participant_count is not null then
    if p_participant_count < 0 or p_participant_count > 999 then
      raise exception 'invalid_participants';
    end if;
    update substitution_reports
    set proposal = proposal || jsonb_build_object('participant_count', p_participant_count)
    where id = r.id;
  end if;

  update substitution_reports
  set party_confirmed_by = auth.uid(), party_confirmed_at = now(), confirmed_on_behalf = false,
      prev = jsonb_build_object('status', r.status)
  where id = r.id;

  if (course_settings_for(r.company_id)).substitution_studio_approval then
    update substitution_reports set status = 'pending_studio' where id = r.id;
    return 'pending_studio';
  end if;

  perform substitution_report_apply(r.id, null);
  return 'accepted';
end;
$$;

-- Meldende Person zieht zurück: solange niemand bestätigt hat, oder nach einem Widerspruch.
create or replace function withdraw_substitution_report(p_report_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r substitution_reports%rowtype;
begin
  select * into r from substitution_reports where id = p_report_id for update;
  if not found then
    raise exception 'report_not_found';
  end if;
  if auth.uid() is null or auth.uid() is distinct from r.reported_by then
    raise exception 'not_authorized';
  end if;
  if not (r.status in ('pending_party', 'declined')
          or (r.status = 'pending_studio' and r.party_confirmed_at is null)) then
    raise exception 'report_not_pending';
  end if;
  update substitution_reports set status = 'withdrawn', withdrawn_at = now() where id = r.id;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 5. RPCs STUDIO (Firmen-Admins, Kurskoordination des Studios)
-- ─────────────────────────────────────────────────────────────────

-- „Für X bestätigen“: bestätigt stellvertretend für die Gegenseite und gibt zugleich frei.
create or replace function admin_confirm_substitution_report(p_report_id uuid, p_participant_count integer default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  r substitution_reports%rowtype;
begin
  select * into r from substitution_reports where id = p_report_id for update;
  if not found then
    raise exception 'report_not_found';
  end if;
  if not substitution_report_can_manage(r.studio_id) then
    raise exception 'not_authorized';
  end if;
  if r.status <> 'pending_party' then
    raise exception 'report_not_pending';
  end if;
  update substitution_reports
  set party_confirmed_by = auth.uid(), party_confirmed_at = now(), confirmed_on_behalf = true,
      decided_by = auth.uid(), decided_at = now(),
      prev = jsonb_build_object('status', r.status)
  where id = r.id;
  perform substitution_report_apply(r.id, p_participant_count);
end;
$$;

-- Studio entscheidet: 'approve' (Übergabe bestätigen), 'reject' (ablehnen, optional mit Grund),
-- 'assign' (bei „Weiß ich nicht“: Person eintragen, zählt sofort).
create or replace function decide_substitution_report(
  p_report_id uuid,
  p_decision text,
  p_note text default null,
  p_substitute_trainer_id uuid default null,
  p_participant_count integer default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  r substitution_reports%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into r from substitution_reports where id = p_report_id for update;
  if not found then
    raise exception 'report_not_found';
  end if;
  if not substitution_report_can_manage(r.studio_id) then
    raise exception 'not_authorized';
  end if;
  if r.status <> 'pending_studio' then
    raise exception 'report_not_pending';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'note_too_long';
  end if;

  if p_decision = 'reject' then
    update substitution_reports
    set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = v_note,
        prev = jsonb_build_object('status', r.status)
    where id = r.id;
    perform audit_write(r.company_id, 'course', 'substitution',
      'Vertretung abgelehnt: ' || substitution_report_label(r), r.id);
  elsif p_decision = 'approve' then
    if r.substitute_trainer_id is null then
      raise exception 'substitute_required';
    end if;
    update substitution_reports
    set decided_by = auth.uid(), decided_at = now(), decision_note = v_note,
        prev = jsonb_build_object('status', r.status)
    where id = r.id;
    perform substitution_report_apply(r.id, p_participant_count);
  elsif p_decision = 'assign' then
    if r.substitute_trainer_id is not null then
      raise exception 'substitute_known';
    end if;
    if p_substitute_trainer_id is null or p_substitute_trainer_id = r.original_trainer_id then
      raise exception 'invalid_substitute_trainer';
    end if;
    if not substitution_trainer_cleared(p_substitute_trainer_id, r.studio_id, r.date) then
      raise exception 'substitute_not_cleared';
    end if;
    update substitution_reports
    set substitute_trainer_id = p_substitute_trainer_id,
        decided_by = auth.uid(), decided_at = now(), decision_note = v_note,
        prev = jsonb_build_object('status', r.status, 'assigned', true)
    where id = r.id;
    perform substitution_report_apply(r.id, p_participant_count);
  else
    raise exception 'invalid_decision';
  end if;
end;
$$;

-- „Erinnern“: merkt sich den Zeitpunkt; die Trainer:in sieht ihn in „Bitte bestätigen“.
create or replace function remind_substitution_report(p_report_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r substitution_reports%rowtype;
begin
  select * into r from substitution_reports where id = p_report_id for update;
  if not found then
    raise exception 'report_not_found';
  end if;
  if not substitution_report_can_manage(r.studio_id) then
    raise exception 'not_authorized';
  end if;
  if r.status <> 'pending_party' then
    raise exception 'report_not_pending';
  end if;
  update substitution_reports set reminded_at = now() where id = r.id;
end;
$$;

-- „Rückgängig“: Entscheidung zurücknehmen, solange der Kurs auf keinem Beleg steht.
create or replace function undo_substitution_report(p_report_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r substitution_reports%rowtype;
  v_moved jsonb;
  v_prev text;
begin
  select * into r from substitution_reports where id = p_report_id for update;
  if not found then
    raise exception 'report_not_found';
  end if;
  if not substitution_report_can_manage(r.studio_id) then
    raise exception 'not_authorized';
  end if;
  if r.status not in ('accepted', 'rejected') then
    raise exception 'report_not_decided';
  end if;
  v_prev := coalesce(r.prev ->> 'status', case when r.status = 'rejected' then 'pending_studio' else 'pending_party' end);

  if r.status = 'accepted' then
    if (r.course_session_id is not null and billing_session_on_document(r.course_session_id))
       or course_session_billed(r.original_trainer_id, r.studio_id, r.date) then
      raise exception 'month_billed';
    end if;
    if r.applied ? 'created' then
      delete from course_sessions where id = (r.applied ->> 'created')::uuid;
    elsif r.applied ? 'moved' then
      v_moved := r.applied -> 'moved';
      update course_sessions
      set trainer_id = (v_moved ->> 'trainer_id')::uuid,
          status = v_moved ->> 'status',
          billing_month = nullif(v_moved ->> 'billing_month', '')::date,
          participant_count = nullif(v_moved ->> 'participant_count', '')::integer,
          course_type_id = nullif(v_moved ->> 'course_type_id', '')::uuid,
          is_substitution = coalesce((v_moved ->> 'is_substitution')::boolean, false)
      where id = (v_moved ->> 'id')::uuid;
    end if;
  end if;

  update substitution_reports
  set status = v_prev,
      substitute_trainer_id = case when coalesce((r.prev ->> 'assigned')::boolean, false) then null
                                   else substitute_trainer_id end,
      party_confirmed_by = case when v_prev = 'pending_party' then null else party_confirmed_by end,
      party_confirmed_at = case when v_prev = 'pending_party' then null else party_confirmed_at end,
      confirmed_on_behalf = case when v_prev = 'pending_party' then false else confirmed_on_behalf end,
      decided_by = null, decided_at = null, decision_note = null,
      course_session_id = null, applied = null, prev = null
  where id = r.id;

  perform audit_write(r.company_id, 'course', 'substitution',
    'Entscheidung zur Vertretung zurückgenommen: ' || substitution_report_label(r), r.id);
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 6. LESEN
-- ─────────────────────────────────────────────────────────────────

-- Eigene Meldungen (als eingeteilte Person oder Vertretung), ohne zurückgezogene. Standard: Kurse ab
-- 180 Tagen vor heute. Liest effective_user_id() („Als Person ansehen“).
create or replace function get_my_substitution_reports(p_from date default null, p_to date default null)
returns table (
  id uuid,
  company_id uuid,
  company_name text,
  studio_id uuid,
  studio_name text,
  course_plan_slot_id uuid,
  date date,
  start_time time,
  end_time time,
  course_type_id uuid,
  course_type_name text,
  slot_title text,
  original_trainer_id uuid,
  original_trainer_name text,
  substitute_trainer_id uuid,
  substitute_trainer_name text,
  reported_by uuid,
  direction text,
  note text,
  status text,
  party_confirmed_at timestamptz,
  confirmed_on_behalf boolean,
  decline_note text,
  declined_at timestamptz,
  decided_at timestamptz,
  decision_note text,
  reminded_at timestamptz,
  created_at timestamptz,
  participant_count integer,
  studio_approval boolean,
  needs_participants boolean
)
language sql stable security definer set search_path = public as $$
  select
    r.id, r.company_id, c.name, r.studio_id, s.name, r.course_plan_slot_id, r.date,
    sl.start_time, sl.end_time,
    coalesce(nullif(r.proposal ->> 'course_type_id', '')::uuid, sl.course_type_id),
    coalesce(pct.name, ct.name),
    nullif(trim(sl.title), ''),
    r.original_trainer_id,
    coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1)),
    r.substitute_trainer_id,
    case when r.substitute_trainer_id is not null
         then coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1)) end,
    r.reported_by, r.direction, r.note, r.status, r.party_confirmed_at, r.confirmed_on_behalf,
    r.decline_note, r.declined_at, r.decided_at, r.decision_note, r.reminded_at, r.created_at,
    nullif(r.proposal ->> 'participant_count', '')::integer,
    (course_settings_for(r.company_id)).substitution_studio_approval,
    substitution_report_needs_participants(r)
  from substitution_reports r
  join companies c on c.id = r.company_id
  join studios s on s.id = r.studio_id
  join course_plan_slots sl on sl.id = r.course_plan_slot_id
  left join course_types ct on ct.id = sl.course_type_id
  left join course_types pct on pct.id = nullif(r.proposal ->> 'course_type_id', '')::uuid
  left join auth.users ou on ou.id = r.original_trainer_id
  left join profiles op on op.id = r.original_trainer_id
  left join auth.users su on su.id = r.substitute_trainer_id
  left join profiles sp on sp.id = r.substitute_trainer_id
  where effective_user_id() is not null
    and effective_user_id() in (r.original_trainer_id, r.substitute_trainer_id)
    and r.status <> 'withdrawn'
    and r.date >= coalesce(p_from, current_date - 180)
    and (p_to is null or r.date <= p_to)
  order by r.date desc, sl.start_time desc;
$$;

-- Meldungen der Firma für Kurse › Vertretungen: alle offenen und widersprochenen, dazu die
-- entschiedenen der letzten 120 Tage. Kurskoordination nur ihre Studios.
create or replace function get_company_substitution_reports(target_company_id uuid, p_studio_id uuid default null)
returns table (
  id uuid,
  studio_id uuid,
  studio_name text,
  course_plan_slot_id uuid,
  date date,
  start_time time,
  end_time time,
  course_type_name text,
  slot_title text,
  original_trainer_id uuid,
  original_trainer_name text,
  substitute_trainer_id uuid,
  substitute_trainer_name text,
  reported_by uuid,
  direction text,
  note text,
  status text,
  party_confirmed_at timestamptz,
  party_confirmed_by_name text,
  confirmed_on_behalf boolean,
  decline_note text,
  declined_at timestamptz,
  decided_at timestamptz,
  decided_by_name text,
  decision_note text,
  reminded_at timestamptz,
  created_at timestamptz,
  amount numeric,
  month_billed boolean,
  can_undo boolean,
  needs_participants boolean,
  studio_approval boolean
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_full boolean := acts_as_platform_admin() or is_company_admin(target_company_id);
  v_round boolean := (billing_rules_for(target_company_id)).round_45;
begin
  if not (v_full or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;
  if not v_full and p_studio_id is not null and not is_studio_coordinator(p_studio_id) then
    raise exception 'not_authorized';
  end if;

  return query
  select
    r.id, r.studio_id, s.name, r.course_plan_slot_id, r.date, sl.start_time, sl.end_time,
    coalesce(pct.name, ct.name), nullif(trim(sl.title), ''),
    r.original_trainer_id,
    coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1)),
    r.substitute_trainer_id,
    case when r.substitute_trainer_id is not null
         then coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1)) end,
    r.reported_by, r.direction, r.note, r.status, r.party_confirmed_at,
    (select coalesce(nullif(trim(x.full_name), ''), 'Unbekannt') from profiles x where x.id = r.party_confirmed_by),
    r.confirmed_on_behalf, r.decline_note, r.declined_at, r.decided_at,
    (select coalesce(nullif(trim(x.full_name), ''), 'Unbekannt') from profiles x where x.id = r.decided_by),
    r.decision_note, r.reminded_at, r.created_at,
    billing_line_fee(k.rate_model, k.rate_amount,
      greatest(0, (extract(epoch from (sl.end_time - sl.start_time)) / 60)::integer), v_round),
    exists (
      select 1 from billing_documents d
      where d.company_id = r.company_id
        and d.trainer_id in (r.original_trainer_id, r.substitute_trainer_id)
        and d.month = date_trunc('month', r.date)::date
        and d.kind in ('credit_note', 'statement')
        and d.purpose = 'courses'
        and d.status not in ('cancelled', 'superseded')
        and (d.studio_id is null or d.studio_id = r.studio_id)),
    r.status in ('accepted', 'rejected')
      and not (r.status = 'accepted' and (
        (r.course_session_id is not null and billing_session_on_document(r.course_session_id))
        or course_session_billed(r.original_trainer_id, r.studio_id, r.date))),
    substitution_report_needs_participants(r),
    (course_settings_for(r.company_id)).substitution_studio_approval
  from substitution_reports r
  join studios s on s.id = r.studio_id
  join course_plan_slots sl on sl.id = r.course_plan_slot_id
  left join course_types ct on ct.id = sl.course_type_id
  left join course_types pct on pct.id = nullif(r.proposal ->> 'course_type_id', '')::uuid
  left join auth.users ou on ou.id = r.original_trainer_id
  left join profiles op on op.id = r.original_trainer_id
  left join auth.users su on su.id = r.substitute_trainer_id
  left join profiles sp on sp.id = r.substitute_trainer_id
  left join lateral (
    select c.rate_model, c.rate_amount
    from contracts c
    where c.company_id = r.company_id
      and c.trainer_id = coalesce(r.substitute_trainer_id, r.original_trainer_id)
      and c.status in ('active', 'ended')
      and c.valid_from <= r.date
      and (c.valid_to is null or c.valid_to >= r.date)
    order by (c.status = 'active') desc, c.valid_from desc, c.created_at desc
    limit 1
  ) k on true
  where r.company_id = target_company_id
    and r.status <> 'withdrawn'
    and (p_studio_id is null or r.studio_id = p_studio_id)
    and (v_full or is_studio_coordinator(r.studio_id))
    and (r.status in ('pending_party', 'pending_studio', 'declined')
         or coalesce(r.decided_at, r.party_confirmed_at, r.created_at) >= now() - interval '120 days')
  order by r.date desc, sl.start_time desc;
end;
$$;

revoke all on function
  get_substitution_candidates(uuid, date),
  report_substitution(uuid, date, text, uuid, text, jsonb),
  respond_substitution_report(uuid, boolean, text, integer),
  withdraw_substitution_report(uuid),
  admin_confirm_substitution_report(uuid, integer),
  decide_substitution_report(uuid, text, text, uuid, integer),
  remind_substitution_report(uuid),
  undo_substitution_report(uuid),
  get_my_substitution_reports(date, date),
  get_company_substitution_reports(uuid, uuid)
from public, anon;

grant execute on function
  get_substitution_candidates(uuid, date),
  report_substitution(uuid, date, text, uuid, text, jsonb),
  respond_substitution_report(uuid, boolean, text, integer),
  withdraw_substitution_report(uuid),
  admin_confirm_substitution_report(uuid, integer),
  decide_substitution_report(uuid, text, text, uuid, integer),
  remind_substitution_report(uuid),
  undo_substitution_report(uuid),
  get_my_substitution_reports(date, date),
  get_company_substitution_reports(uuid, uuid)
to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 7. PRÜFLISTE: angenommene Meldung ist keine Abweichung
-- ─────────────────────────────────────────────────────────────────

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
        )
        and not exists (
          select 1 from substitution_reports r
          where r.course_plan_slot_id = p_slot_id
            and r.date = p_date
            and r.status = 'accepted'
            and r.substitute_trainer_id = p_trainer_id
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

-- ─────────────────────────────────────────────────────────────────
-- 8. ABRECHNUNG: gemeldete „Ich wurde vertreten“-Termine zählen nicht bei der meldenden Person
-- ─────────────────────────────────────────────────────────────────

-- Unverändert seit 20261201120000_team_teach_not_given bis auf die zwei substitution_report_away-Bedingungen.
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
      -- Selbst gemeldet „Ich wurde vertreten“ (offen oder widersprochen): zählt bei ihr nicht.
      and not (cs.course_plan_slot_id is not null and cs.team_teach_of is null
               and substitution_report_away(cs.course_plan_slot_id, cs.date, cs.trainer_id))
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
      and not substitution_report_away(sl.id, d, eff.trainer_id)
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
