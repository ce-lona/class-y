-- Benachrichtigungen Stufe 2 (Plan design/prototypes/benachrichtigungen-PLAN.md, Abschnitt 2 und
-- „Fragen an jd – entschieden“).
--
-- A) Liste „Offene Vertretungen“ (Entscheidung jd 07.12.2026)
--   * Statt „Passend / Alle“ eine Zeile unter der Liste: „N weitere passen nicht zu deinem Filter –
--     anzeigen“. Dafür liefert get_open_substitutions den Grund (reason), warum eine Ausschreibung
--     nicht zum Filter passt.
--   * Formate, die laut Vereinbarung nicht freigegeben sind, erscheinen gar nicht mehr (auch nicht
--     hinter der Zeile), außer bei einer Rundfrage (dann normal mit Badge „Rundfrage“) oder wenn die
--     Person ausdrücklich ausgewählt wurde.
--
-- B) Empfänger-Auswahl beim Ausschreiben (Firmen-Admins und Kurskoordination, can_manage_studio)
--   substitute_assignments.open_audience:
--     filter    Alle, deren Filter passt (Standard, wie bisher; Trainer:innen nur diese Option)
--     selected  Ausgewählte Personen (open_recipient_ids): eigener Filter und Formate der Vereinbarung
--               gelten nicht, Kanäle und Ruhezeit schon; nur Personen mit wirksamer Vereinbarung
--               für das Studio
--     studio    Rundfrage an alle im Studio: Firmen-Admins und Kurskoordination des Studios sowie
--               alle mit wirksamer Vereinbarung für das Studio, egal welche Formate und Filter
--     none      Niemanden aktiv: nur in der App-Liste, keine Benachrichtigung
--   preview_open_sub_audience() liefert die Kandidat:innen mit Kanälen für die Zahlen im Dialog.
--   open_sub_links: Kurzlink class-y.de/v/<code> zum Teilen (öffnet nach dem Login die Ausschreibung).
--   Benachrichtigen bleibt fail-safe (Fehler → nur Warnung).

-- ─────────────────────────────────────────────────────────────────
-- 1. GRUND, WARUM EIN TERMIN NICHT ZUM FILTER PASST
-- ─────────────────────────────────────────────────────────────────
-- null = passt. Sonst der erste Grund in dieser Reihenfolge:
--   slots (nur bestimmte Kurse), studio, format, time („Wann kannst du?“), blocked („Wann kannst du
--   nicht?“), lead (zu kurzfristig), conflict (eigener Kurs zur selben Zeit).
create or replace function open_sub_filter_reason(
  f open_sub_filters,
  p_slot_id uuid,
  p_studio_id uuid,
  p_course_type_id uuid,
  p_date date,
  p_start time,
  p_end time,
  p_today date default (now() at time zone 'Europe/Berlin')::date
)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_slot_id = any (f.slot_ids) then null
    when f.only_slots then 'slots'
    when not (cardinality(f.studio_ids) = 0 or p_studio_id = any (f.studio_ids)) then 'studio'
    when not (
      (cardinality(f.course_type_ids) = 0 and cardinality(f.course_type_group_ids) = 0)
      or p_course_type_id = any (f.course_type_ids)
      or exists (
        select 1 from course_type_group_members m
        where m.group_id = any (f.course_type_group_ids) and m.course_type_id = p_course_type_id
      )
    ) then 'format'
    when not (
      jsonb_array_length(f.availability) = 0
      or notification_rows_cover(f.availability, extract(isodow from p_date)::int, p_start, p_end)
    ) then 'time'
    -- „Wann kannst du nicht?“ gewinnt.
    when notification_rows_overlap(f.blockers, extract(isodow from p_date)::int, p_start, p_end) then 'blocked'
    when f.min_lead_days is not null and p_date - p_today < f.min_lead_days then 'lead'
    when f.skip_conflicts and trainer_busy_at(f.user_id, p_date, p_start, p_end) then 'conflict'
    else null
  end;
$$;

-- Eine Quelle für „passt“: der Filter passt, wenn es keinen Grund dagegen gibt.
create or replace function open_sub_filter_matches(
  f open_sub_filters,
  p_slot_id uuid,
  p_studio_id uuid,
  p_course_type_id uuid,
  p_date date,
  p_start time,
  p_end time,
  p_today date default (now() at time zone 'Europe/Berlin')::date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select open_sub_filter_reason(f, p_slot_id, p_studio_id, p_course_type_id, p_date, p_start, p_end, p_today) is null;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 2. EMPFÄNGER EINER AUSSCHREIBUNG
-- ─────────────────────────────────────────────────────────────────
alter table substitute_assignments
  add column open_audience text not null default 'filter'
    check (open_audience in ('filter', 'selected', 'studio', 'none')),
  add column open_recipient_ids uuid[] not null default '{}';

comment on column substitute_assignments.open_audience is
  'Ausschreibung: wer aktiv benachrichtigt wird (filter | selected | studio | none). Sichtbar in der App bleibt sie für alle Freigegebenen.';
comment on column substitute_assignments.open_recipient_ids is
  'Bei open_audience = selected: ausgewählte Personen (Filter und Formate der Vereinbarung gelten für sie nicht).';

-- Firmen-Admins und Kurskoordination eines Studios (wie can_manage_studio, ohne Plattform-Admins).
create or replace function studio_manager_ids(p_studio_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select ca.user_id
  from company_admins ca
  join studios s on s.company_id = ca.company_id
  where s.id = p_studio_id
  union
  select sc.user_id from studio_coordinators sc where sc.studio_id = p_studio_id;
$$;

-- Wer kommt für einen Termin als Empfänger:in in Frage? Mit wirksamer Vereinbarung für das Studio
-- (is_trainer) oder Firmen-Admin/Kurskoordination (is_manager); ohne die eingeteilten Personen, ohne
-- p_exclude (wer ausschreibt) und ohne gelöschte Konten.
create or replace function open_sub_candidates(p_slot_id uuid, p_date date, p_exclude uuid[])
returns table (user_id uuid, is_trainer boolean, is_manager boolean)
language sql
stable
security definer
set search_path = public
as $$
  with slot as (
    select sl.id, sl.trainer_id, sl.team_teach_trainer_id, cp.studio_id, s.company_id
    from course_plan_slots sl
    join course_plans cp on cp.id = sl.course_plan_id
    join studios s on s.id = cp.studio_id
    where sl.id = p_slot_id
  ),
  people as (
    select c.trainer_id as user_id from contracts c, slot
    where c.company_id = slot.company_id
      and substitution_trainer_cleared(c.trainer_id, slot.studio_id, p_date)
    union
    select m from slot, studio_manager_ids(slot.studio_id) m
  )
  select p.user_id,
    substitution_trainer_cleared(p.user_id, slot.studio_id, p_date),
    exists (select 1 from studio_manager_ids(slot.studio_id) m where m = p.user_id)
  from people p
  cross join slot
  join profiles pr on pr.id = p.user_id
  where pr.deleted_at is null
    and p.user_id is distinct from slot.trainer_id
    and p.user_id is distinct from slot.team_teach_trainer_id
    -- array_remove: ein null in p_exclude (z. B. requested_by leer) darf niemanden ausschließen.
    and not (p.user_id = any (array_remove(coalesce(p_exclude, '{}'), null)));
$$;

-- ─────────────────────────────────────────────────────────────────
-- 3. LISTE „OFFENE VERTRETUNGEN“
-- ─────────────────────────────────────────────────────────────────
-- Wie bisher, aber ohne Formate außerhalb der Vereinbarung; dazu reason (null = passt).
drop function if exists get_open_substitutions();
create function get_open_substitutions()
returns table (
  id uuid,
  course_plan_slot_id uuid,
  date date,
  studio_id uuid,
  studio_name text,
  company_id uuid,
  company_name text,
  start_time time,
  end_time time,
  course_type_id uuid,
  course_type_name text,
  original_trainer_name text,
  notes text,
  created_at timestamptz,
  matches boolean,
  reason text,
  audience text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    x.id, x.course_plan_slot_id, x.date, x.studio_id, x.studio_name, x.company_id, x.company_name,
    x.start_time, x.end_time, x.course_type_id, x.course_type_name, x.original_trainer_name,
    x.notes, x.created_at,
    x.reason is null,
    x.reason,
    x.audience
  from (
    select
      sa.id, sa.course_plan_slot_id, sa.date, s.id as studio_id, s.name as studio_name,
      c.id as company_id, c.name as company_name,
      sl.start_time, sl.end_time, sl.course_type_id, ct.name as course_type_name,
      coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1)) as original_trainer_name,
      sa.notes, sa.created_at,
      -- Rundfrage und ausdrücklich ausgewählt: der eigene Filter gilt nicht.
      case
        when sa.open_audience = 'studio' or effective_user_id() = any (sa.open_recipient_ids) then null
        else open_sub_filter_reason(open_sub_filter_for(effective_user_id()), sl.id, s.id, sl.course_type_id,
                                    sa.date, sl.start_time, sl.end_time)
      end as reason,
      sa.open_audience as audience
    from substitute_assignments sa
    join course_plan_slots sl on sl.id = sa.course_plan_slot_id
    join course_plans cp on cp.id = sl.course_plan_id
    join studios s on s.id = cp.studio_id
    join companies c on c.id = s.company_id
    join course_types ct on ct.id = sl.course_type_id
    join auth.users ou on ou.id = sa.original_trainer_id
    left join profiles op on op.id = sa.original_trainer_id
    where sa.is_open
      and sa.status = 'pending'
      and sa.substitute_trainer_id is null
      and sa.date >= current_date
      and sa.original_trainer_id <> effective_user_id()
      -- Die andere Person eines Team-Teach-Slots gibt den Kurs schon, sie sieht die Ausschreibung nicht.
      and effective_user_id() is distinct from sl.trainer_id
      and effective_user_id() is distinct from sl.team_teach_trainer_id
      and trainer_cleared_for_studio(effective_user_id(), s.id, sa.date)
      -- Formate außerhalb der Vereinbarung gar nicht zeigen, außer Rundfrage oder ausdrücklich ausgewählt.
      and (
        trainer_cleared_for_course_type(effective_user_id(), sl.course_type_id, sa.date)
        or sa.open_audience = 'studio'
        or effective_user_id() = any (sa.open_recipient_ids)
      )
  ) x
  order by x.date, x.start_time;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 4. AUSSCHREIBEN MIT EMPFÄNGER-AUSWAHL
-- ─────────────────────────────────────────────────────────────────
-- Wie bisher, dazu p_audience und p_recipient_ids. Trainer:innen (ohne can_manage_studio) nur „filter“.
drop function if exists open_substitution(uuid, date, text, uuid);
create function open_substitution(
  p_slot_id uuid,
  p_date date,
  p_notes text default null,
  p_original_trainer_id uuid default null,
  p_audience text default 'filter',
  p_recipient_ids uuid[] default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_studio_id uuid;
  v_original_trainer_id uuid;
  v_slot_trainer_id uuid;
  v_slot_partner_id uuid;
  v_audience text := coalesce(p_audience, 'filter');
  v_recipients uuid[] := '{}';
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select cp.studio_id, sl.trainer_id, sl.team_teach_trainer_id
  into v_studio_id, v_slot_trainer_id, v_slot_partner_id
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  where sl.id = p_slot_id;

  if v_studio_id is null then
    raise exception 'slot_not_found';
  end if;

  -- Team Teach im Plan: beide Trainer:innen können für sich eine Vertretung suchen.
  -- Ersetzt wird nur, wer fragt (bzw. wen die Studio-Verwaltung angibt); die andere Person bleibt.
  if p_original_trainer_id is not null then
    if p_original_trainer_id not in (v_slot_trainer_id, coalesce(v_slot_partner_id, v_slot_trainer_id)) then
      raise exception 'invalid_original_trainer';
    end if;
    v_original_trainer_id := p_original_trainer_id;
  elsif v_slot_partner_id is not null and auth.uid() = v_slot_partner_id then
    v_original_trainer_id := v_slot_partner_id;
  else
    v_original_trainer_id := v_slot_trainer_id;
  end if;
  if not (auth.uid() = v_original_trainer_id or can_manage_studio(v_studio_id)) then
    raise exception 'not_authorized';
  end if;
  if p_date is null or p_date < current_date then
    raise exception 'date_in_past';
  end if;

  if v_audience not in ('filter', 'selected', 'studio', 'none') then
    raise exception 'invalid_audience';
  end if;
  -- Empfänger auswählen dürfen nur Firmen-Admins und Kurskoordination.
  if v_audience <> 'filter' and not can_manage_studio(v_studio_id) then
    raise exception 'not_authorized';
  end if;
  if v_audience = 'selected' then
    select coalesce(array_agg(distinct r), '{}') into v_recipients
    from unnest(coalesce(p_recipient_ids, '{}')) r;
    if cardinality(v_recipients) = 0 then
      raise exception 'recipients_required';
    end if;
    if exists (
      select 1 from unnest(v_recipients) r
      where r not in (select c.user_id from open_sub_candidates(p_slot_id, p_date, array[v_original_trainer_id]) c
                      where c.is_trainer)
    ) then
      raise exception 'invalid_recipient';
    end if;
  end if;

  if exists (
    select 1 from substitute_assignments
    where course_plan_slot_id = p_slot_id and date = p_date
      and original_trainer_id = v_original_trainer_id
      and status in ('pending', 'accepted')
  ) then
    raise exception 'substitution_already_exists';
  end if;

  insert into substitute_assignments (
    course_plan_slot_id, date, original_trainer_id, substitute_trainer_id,
    status, notes, requested_by, is_open, open_audience, open_recipient_ids
  )
  values (
    p_slot_id, p_date, v_original_trainer_id, null,
    'pending', nullif(trim(coalesce(p_notes, '')), ''), auth.uid(), true, v_audience, v_recipients
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Für den Dialog „An alle ausschreiben“: Kandidat:innen mit Filter-Treffer und Kanälen
-- (Zahlen je Option und Push/Mail). Nur für Firmen-Admins und Kurskoordination des Studios.
create or replace function preview_open_sub_audience(
  p_slot_id uuid,
  p_date date,
  p_original_trainer_id uuid default null
)
returns table (
  user_id uuid,
  name text,
  is_trainer boolean,
  is_manager boolean,
  filter_match boolean,
  push boolean,
  mail boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_studio_id uuid;
  v_course_type_id uuid;
  v_start time;
  v_end time;
  v_original uuid;
begin
  select cp.studio_id, sl.course_type_id, sl.start_time, sl.end_time,
         coalesce(p_original_trainer_id, sl.trainer_id)
  into v_studio_id, v_course_type_id, v_start, v_end, v_original
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  where sl.id = p_slot_id;
  if v_studio_id is null or not can_manage_studio(v_studio_id) then
    raise exception 'not_authorized';
  end if;

  return query
    select
      c.user_id,
      coalesce(nullif(trim(pr.full_name), ''), split_part(u.email::text, '@', 1)),
      c.is_trainer,
      c.is_manager,
      c.is_trainer
        and trainer_cleared_for_course_type(c.user_id, v_course_type_id, p_date)
        and open_sub_filter_matches(open_sub_filter_for(c.user_id), p_slot_id, v_studio_id, v_course_type_id,
                                    p_date, v_start, v_end),
      (ns).sub_open_push and exists (select 1 from push_subscriptions ps where ps.user_id = c.user_id),
      (ns).sub_open_mail
    from open_sub_candidates(p_slot_id, p_date, array[v_original, auth.uid()]) c
    join profiles pr on pr.id = c.user_id
    join auth.users u on u.id = c.user_id
    cross join lateral (select notification_settings_for(c.user_id) as ns) s
    order by 2;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 5. BENACHRICHTIGEN JE EMPFÄNGER-AUSWAHL
-- ─────────────────────────────────────────────────────────────────
create or replace function notify_substitute_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_data jsonb;
  v_company uuid;
  v_asker uuid;
  v_user uuid;
  v_is_trainer boolean;
begin
  v_data := substitution_notification_data(new.course_plan_slot_id, new.date);
  v_company := (v_data ->> 'company_id')::uuid;
  v_asker := coalesce(new.requested_by, new.original_trainer_id);
  if v_data is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.date < (now() at time zone 'Europe/Berlin')::date then
      return null;
    end if;
    if new.is_open then
      v_data := v_data || jsonb_build_object('person', notification_person_name(new.original_trainer_id),
                                             'note', left(coalesce(new.notes, ''), 200),
                                             'audience', new.open_audience);
      if new.open_audience = 'none' then
        return null;
      end if;
      for v_user, v_is_trainer in
        select c.user_id, c.is_trainer
        from open_sub_candidates(new.course_plan_slot_id, new.date,
                                 array[new.original_trainer_id, new.requested_by]) c
        where case new.open_audience
          -- Ausgewählte Personen: Filter und Formate gelten nicht, nur die Vereinbarung fürs Studio.
          when 'selected' then c.is_trainer and c.user_id = any (new.open_recipient_ids)
          -- Rundfrage: alle im Studio.
          when 'studio' then true
          -- Standard: Filter (mit Formaten der Vereinbarung).
          else c.is_trainer and open_sub_matches(c.user_id, new.id)
        end
      loop
        perform notify_user(v_user, v_company, 'sub_open', 'sub_open', 'substitute_assignment', new.id,
                            v_data,
                            case when v_is_trainer then '/courses?open=' || new.id else '/overview' end);
      end loop;
    elsif new.substitute_trainer_id is not null then
      perform notify_user(new.substitute_trainer_id, v_company, 'sub_direct', 'sub_request', 'substitute_assignment',
                          new.id, v_data || jsonb_build_object('person', notification_person_name(v_asker),
                                                                'note', left(coalesce(new.notes, ''), 200)),
                          '/courses?request=' || new.id);
    end if;
    return null;
  end if;

  -- UPDATE
  if old.status = 'pending' and new.status = 'accepted' and new.is_open then
    perform notifications_done(new.id, array['sub_open']);
    perform notify_user(v_asker, v_company, 'sub_direct', 'sub_open_taken', 'substitute_assignment', new.id,
                        v_data || jsonb_build_object('person', notification_person_name(new.substitute_trainer_id)),
                        '/courses');
    if new.original_trainer_id <> v_asker then
      perform notify_user(new.original_trainer_id, v_company, 'sub_direct', 'sub_open_taken', 'substitute_assignment',
                          new.id, v_data || jsonb_build_object('person', notification_person_name(new.substitute_trainer_id)),
                          '/courses');
    end if;
  elsif old.status = 'pending' and new.status in ('accepted', 'declined') then
    perform notifications_done(new.id, array['sub_request']);
    perform notify_user(v_asker, v_company, 'sub_direct',
                        case new.status when 'accepted' then 'sub_accepted' else 'sub_declined' end,
                        'substitute_assignment', new.id,
                        v_data || jsonb_build_object('person', notification_person_name(new.substitute_trainer_id)),
                        '/courses');
  elsif old.status = 'pending' and new.status = 'cancelled' then
    perform notifications_done(new.id, array['sub_request', 'sub_open']);
  end if;
  return null;
exception when others then
  -- Benachrichtigen darf die Vertretung selbst nie verhindern (fail-safe).
  raise warning 'notify_substitute_assignment failed: %', sqlerrm;
  return null;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 6. KURZLINK ZUM TEILEN (class-y.de/v/<code>)
-- ─────────────────────────────────────────────────────────────────
create table open_sub_links (
  code          text primary key check (code ~ '^[A-Z2-9]{4,8}$'),
  assignment_id uuid not null unique references substitute_assignments(id) on delete cascade,
  created_by    uuid references profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);

comment on table open_sub_links is
  'Kurzlinks /v/<code> für geteilte Ausschreibungen. Nur über RPCs (get_open_sub_link, resolve_open_sub_link).';

alter table open_sub_links enable row level security;
-- Keine Policies: Zugriff nur über die Funktionen unten.

-- Link zu einer offenen Ausschreibung holen oder anlegen: Firmen-Admins/Kurskoordination des
-- Studios oder wer ausgeschrieben hat.
create or replace function get_open_sub_link(p_assignment_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_try int := 0;
begin
  select sa.is_open, sa.status, sa.original_trainer_id, sa.requested_by, cp.studio_id
  into v_row
  from substitute_assignments sa
  join course_plan_slots sl on sl.id = sa.course_plan_slot_id
  join course_plans cp on cp.id = sl.course_plan_id
  where sa.id = p_assignment_id;
  if not found or not v_row.is_open then
    raise exception 'substitution_not_found';
  end if;
  if not (can_manage_studio(v_row.studio_id) or auth.uid() in (v_row.original_trainer_id, v_row.requested_by)) then
    raise exception 'not_authorized';
  end if;

  select code into v_code from open_sub_links where assignment_id = p_assignment_id;
  if v_code is not null then
    return v_code;
  end if;
  loop
    v_try := v_try + 1;
    select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1), '')
    into v_code
    from generate_series(1, case when v_try > 5 then 6 else 4 end);
    begin
      insert into open_sub_links (code, assignment_id, created_by) values (v_code, p_assignment_id, auth.uid());
      return v_code;
    exception when unique_violation then
      -- Zweiter Aufruf gleichzeitig: vorhandenen Code nehmen; sonst neuen Code würfeln.
      select code into v_code from open_sub_links where assignment_id = p_assignment_id;
      if v_code is not null then
        return v_code;
      end if;
      if v_try > 20 then
        raise;
      end if;
    end;
  end loop;
end;
$$;

-- Kurzlink auflösen (nach dem Login). target:
--   take    offen und die Person kann übernehmen → /courses?open=<id>
--   manage  offen, die Person verwaltet das Studio → Übersicht
--   closed  schon vergeben, abgesagt oder vorbei
--   none    unbekannt oder nicht für diese Person
create or replace function resolve_open_sub_link(p_code text)
returns table (assignment_id uuid, target text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row record;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;
  select sa.id, sa.is_open, sa.status, sa.substitute_trainer_id, sa.date, sa.original_trainer_id,
         sl.trainer_id, sl.team_teach_trainer_id, cp.studio_id
  into v_row
  from open_sub_links l
  join substitute_assignments sa on sa.id = l.assignment_id
  join course_plan_slots sl on sl.id = sa.course_plan_slot_id
  join course_plans cp on cp.id = sl.course_plan_id
  where l.code = upper(trim(p_code));
  if not found then
    return query select null::uuid, 'none'::text;
    return;
  end if;
  if not (substitution_trainer_cleared(auth.uid(), v_row.studio_id, v_row.date) or can_manage_studio(v_row.studio_id)
          or auth.uid() = v_row.original_trainer_id) then
    return query select null::uuid, 'none'::text;
    return;
  end if;
  if not v_row.is_open or v_row.status <> 'pending' or v_row.substitute_trainer_id is not null
     or v_row.date < current_date then
    return query select v_row.id, 'closed'::text;
    return;
  end if;
  if substitution_trainer_cleared(auth.uid(), v_row.studio_id, v_row.date)
     and auth.uid() <> v_row.original_trainer_id
     and auth.uid() is distinct from v_row.trainer_id
     and auth.uid() is distinct from v_row.team_teach_trainer_id then
    return query select v_row.id, 'take'::text;
  else
    return query select v_row.id, 'manage'::text;
  end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 7. RECHTE
-- ─────────────────────────────────────────────────────────────────
revoke all on function
  open_sub_filter_reason(open_sub_filters, uuid, uuid, uuid, date, time, time, date),
  open_sub_filter_matches(open_sub_filters, uuid, uuid, uuid, date, time, time, date),
  studio_manager_ids(uuid),
  open_sub_candidates(uuid, date, uuid[]),
  get_open_substitutions(),
  open_substitution(uuid, date, text, uuid, text, uuid[]),
  preview_open_sub_audience(uuid, date, uuid),
  notify_substitute_assignment(),
  get_open_sub_link(uuid),
  resolve_open_sub_link(text)
from public, anon, authenticated;

grant execute on function
  get_open_substitutions(),
  open_substitution(uuid, date, text, uuid, text, uuid[]),
  preview_open_sub_audience(uuid, date, uuid),
  get_open_sub_link(uuid),
  resolve_open_sub_link(text)
to authenticated;

notify pgrst, 'reload schema';
