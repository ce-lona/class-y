-- Benachrichtigungen Stufe 1: Push und Mail für Vertretungen, Filter für Ausschreibungen,
-- Ruhezeit, In-App-Hinweise (Plan design/prototypes/benachrichtigungen-PLAN.md, Abschnitte 1, 5, 6).
--
-- Überblick
--   notification_settings  je Person: Push/Mail für „Vertretungen für mich“ (sub_direct) und
--                          „Ausgeschrieben“ (sub_open), Push für „Neuer Beleg“ und „Letzter Prüftag“,
--                          Ruhezeit (Standard 22:00–07:00, abschaltbar). Keine Zeile = Standard.
--                          Mails zu Belegen bleiben profiles.mail_*, „Kurs gegeben?“ push_course_end.
--   open_sub_filters       Filter für Ausschreibungen (Studios, Formate/Gruppen, „kann“, „kann nicht“,
--                          bestimmte Kurse, nicht bei eigenem Kurs, Vorlauf). Übernimmt
--                          open_substitution_studios (Tabelle bleibt vorerst stehen, ungenutzt).
--   app_notifications      In-App (Glocke, Hinweis unten rechts), immer an. Texte baut der Client
--                          aus event + data (DE/EN), Mail/Push die Edge Function send-notifications.
--   notification_outbox    Push/Mail je Benachrichtigung; Push wartet bis zum Ende der Ruhezeit.
--
-- Wer bekommt was (Entscheidungen jd 07.12.2026)
--   * Anfrage an mich, Antwort auf meine Anfrage/Ausschreibung, „Vertretung bestätigen“ (+ Erinnerung):
--     Kategorie sub_direct.
--   * Ausschreibung: alle mit wirksamer Vereinbarung für Studio und Format (Formate aus der Vereinbarung
--     sind hart, sonst nie), deren Filter passt (sub_open). „Schon vergeben“ nur In-App (erledigt).
--   * Kanäle und Ruhezeit folgen immer den Einstellungen der Person.
--
-- VERSAND IST AUS (Projektregel: keine automatischen Mails ohne Freigabe von jd)
--   * notification_delivery.push_enabled / mail_enabled stehen auf false; solange liefert
--     get_pending_notifications nichts. Zusätzlich muss die Function das Secret
--     NOTIFICATIONS_ENABLED=true haben.
--   * notify_dispatch() wird NICHT per pg_cron eingeplant. Einschalten (nur jd):
--       select vault.create_secret('<function-url>', 'notify_url');
--       select vault.create_secret('<secret>', 'notify_secret');   -- = NOTIFY_SECRET der Function
--       update notification_delivery set push_enabled = true, mail_enabled = true;
--       select cron.schedule('notifications', '* * * * *', 'select public.notify_dispatch()');
--   * Bis dahin entstehen nur In-App-Hinweise und Outbox-Zeilen; diese verfallen nach 24 Std.
--     (expires_at), alte Ausschreibungen werden also nie nachträglich verschickt.

-- ─────────────────────────────────────────────────────────────────
-- 1. EINSTELLUNGEN
-- ─────────────────────────────────────────────────────────────────
create table notification_settings (
  user_id               uuid primary key references profiles(id) on delete cascade,
  sub_direct_push       boolean not null default true,
  sub_direct_mail       boolean not null default true,
  sub_open_push         boolean not null default true,
  sub_open_mail         boolean not null default false,
  doc_ready_push        boolean not null default false,
  review_reminder_push  boolean not null default true,
  quiet_enabled         boolean not null default true,
  quiet_from            time not null default '22:00',
  quiet_to              time not null default '07:00',
  -- Einrichtungsassistent abgeschlossen („Jetzt einrichten“ oder „So wie empfohlen“).
  setup_done_at         timestamptz,
  updated_at            timestamptz not null default now()
);

comment on table notification_settings is
  'Benachrichtigungen je Person (Stufe 1). Keine Zeile = Standard. Nur über RPCs.';

-- Einstellungen mit Standardwerten, auch ohne Zeile.
create or replace function notification_settings_for(p_user_id uuid)
returns notification_settings
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select s from notification_settings s where s.user_id = p_user_id),
    row(p_user_id, true, true, true, false, false, true, true, '22:00'::time, '07:00'::time, null, now())::notification_settings
  );
$$;

-- ─────────────────────────────────────────────────────────────────
-- 2. FILTER FÜR AUSSCHREIBUNGEN
-- ─────────────────────────────────────────────────────────────────

-- Zeilen für „Wann kannst du?“ / „Wann kannst du nicht?“:
--   [{"days": [1..7] (ISO, Mo = 1), "from": "HH:MM" | null, "to": "HH:MM" | null}]
--   from null = ab Tagesbeginn, to null = bis Tagesende; beide null = ganztags.
create or replace function notification_time_rows_valid(p jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select jsonb_typeof(p) = 'array'
    and jsonb_array_length(p) <= 20
    and not exists (
      select 1 from jsonb_array_elements(p) r
      where jsonb_typeof(r) <> 'object'
         or jsonb_typeof(r -> 'days') <> 'array'
         or jsonb_array_length(r -> 'days') = 0
         or exists (
           select 1 from jsonb_array_elements(r -> 'days') d
           where jsonb_typeof(d) <> 'number' or d::text::int not between 1 and 7
         )
         or (r ? 'from' and r -> 'from' <> 'null'::jsonb and (r ->> 'from') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
         or (r ? 'to' and r -> 'to' <> 'null'::jsonb and (r ->> 'to') !~ '^([01][0-9]|2[0-4]):[0-5][0-9]$')
         or (
           coalesce(r ->> 'from', '') <> '' and coalesce(r ->> 'to', '') <> ''
           and (r ->> 'from') >= (r ->> 'to')
         )
    );
$$;

create table open_sub_filters (
  user_id                uuid primary key references profiles(id) on delete cascade,
  -- Leer = alle Studios, für die die Person freigegeben ist.
  studio_ids             uuid[] not null default '{}',
  -- Beide leer = alle Formate aus der Vereinbarung.
  course_type_ids        uuid[] not null default '{}',
  course_type_group_ids  uuid[] not null default '{}',
  availability           jsonb not null default '[]'::jsonb check (notification_time_rows_valid(availability)),
  blockers               jsonb not null default '[]'::jsonb check (notification_time_rows_valid(blockers)),
  -- Bestimmte Kurse (Plan-Slots): kommen immer, egal was sonst eingestellt ist.
  slot_ids               uuid[] not null default '{}',
  -- „Nur bestimmte Kurse“ aus dem Assistenten: sonst nichts.
  only_slots             boolean not null default false,
  skip_conflicts         boolean not null default true,
  min_lead_days          integer check (min_lead_days is null or min_lead_days between 1 and 30),
  updated_at             timestamptz not null default now()
);

comment on table open_sub_filters is
  'Filter für ausgeschriebene Vertretungen (Liste „Passend“ und Benachrichtigungen). Nur über RPCs.';

-- Bisherige Studio-Auswahl übernehmen.
insert into open_sub_filters (user_id, studio_ids)
select o.user_id, array_agg(o.studio_id order by o.studio_id)
from open_substitution_studios o
join profiles p on p.id = o.user_id
group by o.user_id
on conflict do nothing;

comment on table open_substitution_studios is
  'Abgelöst durch open_sub_filters.studio_ids (20261207130000), wird nicht mehr gelesen. Später entfernen.';

create or replace function open_sub_filter_for(p_user_id uuid)
returns open_sub_filters
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select f from open_sub_filters f where f.user_id = p_user_id),
    row(p_user_id, '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], '[]'::jsonb, '[]'::jsonb, '{}'::uuid[],
        false, true, null::integer, now())::open_sub_filters
  );
$$;

-- Liegt [p_start, p_end] am Wochentag p_dow komplett in einer Zeile?
create or replace function notification_rows_cover(p_rows jsonb, p_dow integer, p_start time, p_end time)
returns boolean
language sql
immutable
set search_path = public
as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
    where (r -> 'days') @> to_jsonb(p_dow)
      and p_start >= coalesce(nullif(r ->> 'from', '')::time, '00:00'::time)
      and (
        coalesce(r ->> 'to', '') in ('', '24:00')
        or p_end <= (r ->> 'to')::time
      )
  );
$$;

-- Überschneidet [p_start, p_end) am Wochentag p_dow eine Zeile?
create or replace function notification_rows_overlap(p_rows jsonb, p_dow integer, p_start time, p_end time)
returns boolean
language sql
immutable
set search_path = public
as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
    where (r -> 'days') @> to_jsonb(p_dow)
      and p_end > coalesce(nullif(r ->> 'from', '')::time, '00:00'::time)
      and (
        coalesce(r ->> 'to', '') in ('', '24:00')
        or p_start < (r ->> 'to')::time
      )
  );
$$;

-- Hat die Person zu der Zeit schon einen Kurs (eigener Plan-Slot ohne angenommene Vertretung oder
-- eine angenommene Vertretung)?
create or replace function trainer_busy_at(p_user_id uuid, p_date date, p_start time, p_end time)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from course_plan_slots sl
    join course_plans cp on cp.id = sl.course_plan_id
    where cp.status = 'active'
      and cp.valid_from <= p_date
      and (cp.valid_to is null or cp.valid_to >= p_date)
      and sl.weekday = extract(isodow from p_date)::int
      and p_user_id in (sl.trainer_id, sl.team_teach_trainer_id)
      and sl.start_time < p_end and sl.end_time > p_start
      and not exists (
        select 1 from substitute_assignments sa
        where sa.course_plan_slot_id = sl.id and sa.date = p_date
          and sa.original_trainer_id = p_user_id and sa.status = 'accepted'
      )
  ) or exists (
    select 1
    from substitute_assignments sa
    join course_plan_slots sl on sl.id = sa.course_plan_slot_id
    where sa.substitute_trainer_id = p_user_id
      and sa.date = p_date
      and sa.status = 'accepted'
      and sl.start_time < p_end and sl.end_time > p_start
  );
$$;

-- Passt ein Termin zum Filter? (ohne Freigabe-Prüfung; die macht open_sub_matches)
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
  select case
    when p_slot_id = any (f.slot_ids) then true
    when f.only_slots then false
    else
      (cardinality(f.studio_ids) = 0 or p_studio_id = any (f.studio_ids))
      and (
        (cardinality(f.course_type_ids) = 0 and cardinality(f.course_type_group_ids) = 0)
        or p_course_type_id = any (f.course_type_ids)
        or exists (
          select 1 from course_type_group_members m
          where m.group_id = any (f.course_type_group_ids) and m.course_type_id = p_course_type_id
        )
      )
      and (
        jsonb_array_length(f.availability) = 0
        or notification_rows_cover(f.availability, extract(isodow from p_date)::int, p_start, p_end)
      )
      -- „Wann kannst du nicht?“ gewinnt.
      and not notification_rows_overlap(f.blockers, extract(isodow from p_date)::int, p_start, p_end)
      and (f.min_lead_days is null or p_date - p_today >= f.min_lead_days)
      and (not f.skip_conflicts or not trainer_busy_at(f.user_id, p_date, p_start, p_end))
  end;
$$;

-- Passt eine Ausschreibung zur Person? Harte Regeln: wirksame Vereinbarung für Studio und Datum,
-- Format laut Vereinbarung, nicht die eigene bzw. eine Team-Teach-Ausschreibung; dann der Filter.
create or replace function open_sub_matches(p_user_id uuid, p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from substitute_assignments sa
    join course_plan_slots sl on sl.id = sa.course_plan_slot_id
    join course_plans cp on cp.id = sl.course_plan_id
    where sa.id = p_assignment_id
      and sa.original_trainer_id <> p_user_id
      and p_user_id is distinct from sl.trainer_id
      and p_user_id is distinct from sl.team_teach_trainer_id
      and substitution_trainer_cleared(p_user_id, cp.studio_id, sa.date)
      and trainer_cleared_for_course_type(p_user_id, sl.course_type_id, sa.date)
      and open_sub_filter_matches(open_sub_filter_for(p_user_id), sl.id, cp.studio_id, sl.course_type_id,
                                  sa.date, sl.start_time, sl.end_time)
  );
$$;

-- ─────────────────────────────────────────────────────────────────
-- 3. IN-APP UND OUTBOX
-- ─────────────────────────────────────────────────────────────────
create table app_notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  company_id  uuid references companies(id) on delete cascade,
  -- Einstellung, zu der die Nachricht gehört.
  category    text not null check (category in ('sub_direct', 'sub_open', 'doc_ready', 'review_reminder')),
  -- Genauer Anlass, bestimmt Text und Knöpfe.
  event       text not null check (event in (
                'sub_request', 'sub_accepted', 'sub_declined', 'sub_open_taken',
                'sub_report', 'sub_report_reminder', 'sub_open', 'doc_ready', 'review_reminder')),
  ref_type    text check (ref_type in ('substitute_assignment', 'substitution_report', 'billing_document')),
  ref_id      uuid,
  -- Kurs, Datum, Uhrzeit, Studio, Firma, Person … (keine Beträge).
  data        jsonb not null default '{}'::jsonb,
  url         text,
  read_at     timestamptz,
  -- Erledigt, z. B. Ausschreibung schon vergeben oder Anfrage beantwortet: keine Knöpfe mehr.
  done_at     timestamptz,
  created_at  timestamptz not null default now()
);

create index app_notifications_user_idx on app_notifications (user_id, created_at desc);
create index app_notifications_ref_idx on app_notifications (ref_id);
create unique index app_notifications_review_reminder_once
  on app_notifications (user_id, ref_id) where event = 'review_reminder';

create table notification_outbox (
  id               uuid primary key default gen_random_uuid(),
  notification_id  uuid not null references app_notifications(id) on delete cascade,
  user_id          uuid not null references profiles(id) on delete cascade,
  channel          text not null check (channel in ('push', 'mail')),
  send_after       timestamptz not null default now(),
  expires_at       timestamptz not null default now() + interval '24 hours',
  claimed_at       timestamptz,
  sent_at          timestamptz,
  attempts         integer not null default 0,
  last_error       text,
  created_at       timestamptz not null default now(),
  unique (notification_id, channel)
);

create index notification_outbox_due_idx on notification_outbox (send_after) where sent_at is null;

-- Versand-Schalter (eine Zeile). Standard aus, siehe Kopf.
create table notification_delivery (
  id            boolean primary key default true check (id),
  push_enabled  boolean not null default false,
  mail_enabled  boolean not null default false,
  updated_at    timestamptz not null default now()
);
insert into notification_delivery (id) values (true);

alter table notification_settings enable row level security;
alter table open_sub_filters enable row level security;
alter table app_notifications enable row level security;
alter table notification_outbox enable row level security;
alter table notification_delivery enable row level security;

-- Nur für Realtime (Glocke): eigene Zeilen lesen. Die App liest sonst über get_my_notifications().
create policy "app_notifications: eigene lesen"
  on app_notifications for select
  using (user_id = auth.uid());

revoke all on notification_settings, open_sub_filters, app_notifications, notification_outbox,
  notification_delivery from anon, authenticated;
grant select on app_notifications to authenticated;

create trigger read_only_view_notification_settings
  before insert or update or delete on notification_settings
  for each row execute function guard_read_only_view();
create trigger read_only_view_open_sub_filters
  before insert or update or delete on open_sub_filters
  for each row execute function guard_read_only_view();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table app_notifications;
  end if;
end;
$$;

-- Ende der Ruhezeit (Europe/Berlin), falls p_at in ihr liegt; sonst p_at.
create or replace function notification_quiet_until(p_from time, p_to time, p_at timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = public
as $$
declare
  v_local timestamp := p_at at time zone 'Europe/Berlin';
  v_t time := v_local::time;
  v_d date := v_local::date;
begin
  if p_from = p_to then
    return p_at;
  end if;
  if p_from < p_to then
    if v_t >= p_from and v_t < p_to then
      return (v_d + p_to) at time zone 'Europe/Berlin';
    end if;
    return p_at;
  end if;
  -- über Mitternacht, z. B. 22:00–07:00
  if v_t >= p_from then
    return ((v_d + 1) + p_to) at time zone 'Europe/Berlin';
  elsif v_t < p_to then
    return (v_d + p_to) at time zone 'Europe/Berlin';
  end if;
  return p_at;
end;
$$;

-- Eine Benachrichtigung anlegen: In-App immer, Push/Mail laut Einstellungen der Person.
create or replace function notify_user(
  p_user_id uuid,
  p_company_id uuid,
  p_category text,
  p_event text,
  p_ref_type text,
  p_ref_id uuid,
  p_data jsonb,
  p_url text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s notification_settings;
  v_id uuid;
  v_push boolean;
  v_mail boolean;
  v_push_at timestamptz;
begin
  if p_user_id is null then
    return null;
  end if;
  -- Gelöschte/anonymisierte Konten bekommen nichts.
  if exists (select 1 from profiles where id = p_user_id and deleted_at is not null) then
    return null;
  end if;

  insert into app_notifications (user_id, company_id, category, event, ref_type, ref_id, data, url)
  values (p_user_id, p_company_id, p_category, p_event, p_ref_type, p_ref_id, coalesce(p_data, '{}'::jsonb), p_url)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    return null;
  end if;

  s := notification_settings_for(p_user_id);
  v_push := case p_category
    when 'sub_direct' then s.sub_direct_push
    when 'sub_open' then s.sub_open_push
    when 'doc_ready' then s.doc_ready_push
    when 'review_reminder' then s.review_reminder_push
    else false end;
  -- Mails zu Belegen laufen weiter über billing_notifications (profiles.mail_*).
  v_mail := case p_category
    when 'sub_direct' then s.sub_direct_mail
    when 'sub_open' then s.sub_open_mail
    else false end;

  if v_push and exists (select 1 from push_subscriptions where user_id = p_user_id) then
    v_push_at := case when s.quiet_enabled then notification_quiet_until(s.quiet_from, s.quiet_to, now()) else now() end;
    insert into notification_outbox (notification_id, user_id, channel, send_after, expires_at)
    values (v_id, p_user_id, 'push', v_push_at, v_push_at + interval '24 hours');
  end if;
  if v_mail then
    insert into notification_outbox (notification_id, user_id, channel)
    values (v_id, p_user_id, 'mail');
  end if;
  return v_id;
end;
$$;

-- Benachrichtigungen zu einem Vorgang erledigen (keine Knöpfe mehr, Push/Mail entfallen).
create or replace function notifications_done(p_ref_id uuid, p_events text[], p_except_user uuid default null)
returns void
language sql
security definer
set search_path = public
as $$
  update app_notifications
  set done_at = coalesce(done_at, now())
  where ref_id = p_ref_id and event = any (p_events)
    and user_id is distinct from p_except_user;
  delete from notification_outbox o
  using app_notifications n
  where n.id = o.notification_id and n.ref_id = p_ref_id and n.event = any (p_events)
    and n.user_id is distinct from p_except_user
    and o.sent_at is null;
$$;

-- Daten zu einem Vertretungstermin für Texte (keine Beträge).
create or replace function substitution_notification_data(p_slot_id uuid, p_date date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'course', coalesce(nullif(trim(sl.title), ''), ct.name),
    'date', p_date,
    'start', to_char(sl.start_time, 'HH24:MI'),
    'end', to_char(sl.end_time, 'HH24:MI'),
    'studio', s.name,
    'studio_id', s.id,
    'company', c.name,
    'company_id', c.id,
    'slot_id', sl.id
  )
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id
  join studios s on s.id = cp.studio_id
  join companies c on c.id = s.company_id
  join course_types ct on ct.id = sl.course_type_id
  where sl.id = p_slot_id;
$$;

create or replace function notification_person_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1))
  from auth.users u
  left join profiles p on p.id = u.id
  where u.id = p_user_id;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 4. AUSLÖSER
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
                                             'note', left(coalesce(new.notes, ''), 200));
      for v_user in
        select distinct c.trainer_id
        from contracts c
        where c.company_id = v_company
          and c.status = 'active'
          and c.approval_status = 'approved'
          and c.valid_from <= new.date
          and (c.valid_to is null or c.valid_to >= new.date)
          and c.trainer_id <> new.original_trainer_id
          and c.trainer_id is distinct from new.requested_by
      loop
        if open_sub_matches(v_user, new.id) then
          perform notify_user(v_user, v_company, 'sub_open', 'sub_open', 'substitute_assignment', new.id,
                              v_data, '/courses?open=' || new.id);
        end if;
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

create trigger substitute_assignments_notify
  after insert or update of status on substitute_assignments
  for each row execute function notify_substitute_assignment();

-- „Vertretung bestätigen“: die Gegenseite der Meldung, bei Erinnerung noch einmal.
create or replace function notify_substitution_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_party uuid;
  v_data jsonb;
begin
  v_party := case new.direction when 'i_substituted' then new.original_trainer_id else new.substitute_trainer_id end;

  if tg_op = 'UPDATE' and old.status = 'pending_party' and new.status <> 'pending_party' then
    perform notifications_done(new.id, array['sub_report', 'sub_report_reminder']);
    return null;
  end if;
  if new.status <> 'pending_party' or v_party is null or v_party = new.reported_by then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.reminded_at is not distinct from old.reminded_at then
    return null;
  end if;

  v_data := substitution_notification_data(new.course_plan_slot_id, new.date)
    || jsonb_build_object('person', notification_person_name(new.reported_by), 'direction', new.direction);
  perform notify_user(v_party, new.company_id, 'sub_direct',
                      case when tg_op = 'INSERT' then 'sub_report' else 'sub_report_reminder' end,
                      'substitution_report', new.id, v_data, '/courses?report=' || new.id);
  return null;
exception when others then
  -- Benachrichtigen darf die Meldung selbst nie verhindern (fail-safe).
  raise warning 'notify_substitution_report failed: %', sqlerrm;
  return null;
end;
$$;

create trigger substitution_reports_notify
  after insert or update of status, reminded_at on substitution_reports
  for each row execute function notify_substitution_report();

-- Neuer Beleg: In-App + Push (Mail weiter über billing_notifications).
create or replace function notify_billing_document()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind in ('credit_note', 'statement') then
    perform notify_user(new.trainer_id, new.company_id, 'doc_ready', 'doc_ready', 'billing_document', new.id,
                        jsonb_build_object('kind', new.kind, 'month', new.month, 'review_due', new.review_due,
                                           'company', (select name from companies where id = new.company_id)),
                        '/courses/billing');
  end if;
  return null;
exception when others then
  -- Benachrichtigen darf den Beleg (Abrechnungslauf) nie verhindern (fail-safe).
  raise warning 'notify_billing_document failed: %', sqlerrm;
  return null;
end;
$$;

create trigger billing_documents_notify
  after insert on billing_documents
  for each row execute function notify_billing_document();

-- Letzter Prüftag: In-App + Push (Mail weiter über billing_run_daily). Einmal je Beleg; ruft die
-- Function send-notifications vor dem Versand auf.
create or replace function enqueue_review_reminder_notifications(
  p_today date default (now() at time zone 'Europe/Berlin')::date
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer := 0;
  r record;
begin
  for r in
    select d.id, d.trainer_id, d.company_id, d.kind, d.month, d.review_due, c.name as company
    from billing_documents d
    join companies c on c.id = d.company_id
    where d.kind in ('credit_note', 'statement')
      and d.status = 'open'
      and d.review_due = p_today
  loop
    begin
      if notify_user(r.trainer_id, r.company_id, 'review_reminder', 'review_reminder', 'billing_document', r.id,
                     jsonb_build_object('kind', r.kind, 'month', r.month, 'review_due', r.review_due, 'company', r.company),
                     '/courses/billing') is not null then
        v_n := v_n + 1;
      end if;
    exception when others then
      -- Ein fehlerhafter Beleg hält die Erinnerungen der anderen nicht auf.
      raise warning 'enqueue_review_reminder_notifications failed for %: %', r.id, sqlerrm;
    end;
  end loop;
  return v_n;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 5. FUNKTIONEN FÜR DIE APP
-- ─────────────────────────────────────────────────────────────────

create or replace function get_my_notification_settings()
returns notification_settings
language sql
stable
security definer
set search_path = public
as $$
  select notification_settings_for(effective_user_id());
$$;

-- Ob Push/Mail schon verschickt werden (Versand-Schalter). Solange nicht, startet der
-- Einrichtungsassistent nicht von selbst und das Profil zeigt einen Hinweis.
create or replace function get_notification_delivery_live()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select push_enabled or mail_enabled from notification_delivery limit 1), false);
$$;

-- Nur bekannte Schlüssel; fehlende bleiben, wie sie sind.
create or replace function save_my_notification_settings(p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;
  if (p ? 'quiet_from' and (p ->> 'quiet_from') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
     or (p ? 'quiet_to' and (p ->> 'quiet_to') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
    raise exception 'invalid_quiet_time';
  end if;
  insert into notification_settings (user_id) values (auth.uid()) on conflict do nothing;
  update notification_settings s set
    sub_direct_push      = coalesce((p ->> 'sub_direct_push')::boolean, s.sub_direct_push),
    sub_direct_mail      = coalesce((p ->> 'sub_direct_mail')::boolean, s.sub_direct_mail),
    sub_open_push        = coalesce((p ->> 'sub_open_push')::boolean, s.sub_open_push),
    sub_open_mail        = coalesce((p ->> 'sub_open_mail')::boolean, s.sub_open_mail),
    doc_ready_push       = coalesce((p ->> 'doc_ready_push')::boolean, s.doc_ready_push),
    review_reminder_push = coalesce((p ->> 'review_reminder_push')::boolean, s.review_reminder_push),
    quiet_enabled        = coalesce((p ->> 'quiet_enabled')::boolean, s.quiet_enabled),
    quiet_from           = coalesce((p ->> 'quiet_from')::time, s.quiet_from),
    quiet_to             = coalesce((p ->> 'quiet_to')::time, s.quiet_to),
    setup_done_at        = case when (p ->> 'setup_done')::boolean then now() else s.setup_done_at end,
    updated_at           = now()
  where s.user_id = auth.uid();
end;
$$;

create or replace function get_my_open_sub_filter()
returns open_sub_filters
language sql
stable
security definer
set search_path = public
as $$
  select open_sub_filter_for(effective_user_id());
$$;

-- Filter aus JSON (für Speichern und Vorschau).
create or replace function open_sub_filter_from_json(p_user_id uuid, p jsonb)
returns open_sub_filters
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f open_sub_filters := open_sub_filter_for(p_user_id);
begin
  if p ? 'studio_ids' then
    f.studio_ids := array(select jsonb_array_elements_text(p -> 'studio_ids')::uuid);
  end if;
  if p ? 'course_type_ids' then
    f.course_type_ids := array(select jsonb_array_elements_text(p -> 'course_type_ids')::uuid);
  end if;
  if p ? 'course_type_group_ids' then
    f.course_type_group_ids := array(select jsonb_array_elements_text(p -> 'course_type_group_ids')::uuid);
  end if;
  if p ? 'slot_ids' then
    f.slot_ids := array(select jsonb_array_elements_text(p -> 'slot_ids')::uuid);
  end if;
  if p ? 'availability' then
    f.availability := coalesce(p -> 'availability', '[]'::jsonb);
  end if;
  if p ? 'blockers' then
    f.blockers := coalesce(p -> 'blockers', '[]'::jsonb);
  end if;
  if p ? 'only_slots' then
    f.only_slots := coalesce((p ->> 'only_slots')::boolean, false);
  end if;
  if p ? 'skip_conflicts' then
    f.skip_conflicts := coalesce((p ->> 'skip_conflicts')::boolean, true);
  end if;
  if p ? 'min_lead_days' then
    f.min_lead_days := nullif(p ->> 'min_lead_days', '')::integer;
  end if;
  if not notification_time_rows_valid(f.availability) or not notification_time_rows_valid(f.blockers) then
    raise exception 'invalid_time_rows';
  end if;
  return f;
end;
$$;

create or replace function save_my_open_sub_filter(p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  f open_sub_filters;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;
  f := open_sub_filter_from_json(auth.uid(), coalesce(p, '{}'::jsonb));
  insert into open_sub_filters (user_id, studio_ids, course_type_ids, course_type_group_ids, availability,
                                blockers, slot_ids, only_slots, skip_conflicts, min_lead_days, updated_at)
  values (auth.uid(), f.studio_ids, f.course_type_ids, f.course_type_group_ids, f.availability, f.blockers,
          f.slot_ids, f.only_slots, f.skip_conflicts, f.min_lead_days, now())
  on conflict (user_id) do update set
    studio_ids = excluded.studio_ids,
    course_type_ids = excluded.course_type_ids,
    course_type_group_ids = excluded.course_type_group_ids,
    availability = excluded.availability,
    blockers = excluded.blockers,
    slot_ids = excluded.slot_ids,
    only_slots = excluded.only_slots,
    skip_conflicts = excluded.skip_conflicts,
    min_lead_days = excluded.min_lead_days,
    updated_at = now();
end;
$$;

-- „Hätte dich im Vormonat X-mal benachrichtigt“: Ausschreibungen des Vormonats in Firmen der Person,
-- die zum (noch nicht gespeicherten) Filter passen.
create or replace function preview_open_sub_filter(p jsonb)
returns table (matched integer, total integer, month date)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := effective_user_id();
  f open_sub_filters;
  v_month date := (date_trunc('month', (now() at time zone 'Europe/Berlin')::date) - interval '1 month')::date;
begin
  if v_user is null then
    raise exception 'not_authorized';
  end if;
  f := open_sub_filter_from_json(v_user, coalesce(p, '{}'::jsonb));
  return query
  select
    count(*) filter (where
      trainer_cleared_for_course_type(v_user, sl.course_type_id, sa.date)
      and substitution_trainer_cleared(v_user, cp.studio_id, sa.date)
      and open_sub_filter_matches(f, sl.id, cp.studio_id, sl.course_type_id, sa.date, sl.start_time, sl.end_time,
                                  (sa.created_at at time zone 'Europe/Berlin')::date))::int,
    count(*)::int,
    v_month
  from substitute_assignments sa
  join course_plan_slots sl on sl.id = sa.course_plan_slot_id
  join course_plans cp on cp.id = sl.course_plan_id
  join studios s on s.id = cp.studio_id
  where sa.is_open
    and sa.original_trainer_id <> v_user
    and sa.date >= v_month and sa.date < (v_month + interval '1 month')::date
    and exists (select 1 from contracts c where c.trainer_id = v_user and c.company_id = s.company_id
                  and c.status in ('active', 'ended'));
end;
$$;

-- Glocke: letzte 30 Tage, höchstens 50.
create or replace function get_my_notifications()
returns table (
  id uuid,
  company_id uuid,
  category text,
  event text,
  ref_type text,
  ref_id uuid,
  data jsonb,
  url text,
  read_at timestamptz,
  done_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select n.id, n.company_id, n.category, n.event, n.ref_type, n.ref_id, n.data, n.url, n.read_at,
         -- Ausschreibung inzwischen vergeben/abgesagt oder vorbei: erledigt.
         coalesce(n.done_at, case
           when n.event = 'sub_open' and not exists (
             select 1 from substitute_assignments sa
             where sa.id = n.ref_id and sa.status = 'pending' and sa.substitute_trainer_id is null
               and sa.date >= (now() at time zone 'Europe/Berlin')::date
           ) then n.created_at end),
         n.created_at
  from app_notifications n
  where n.user_id = effective_user_id()
    and n.created_at > now() - interval '30 days'
  order by n.created_at desc
  limit 50;
$$;

-- Gelesen markieren; p_ids null = alle.
create or replace function mark_my_notifications_read(p_ids uuid[] default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;
  if is_read_only_view() then
    raise exception 'read_only_view';
  end if;
  update app_notifications
  set read_at = now()
  where user_id = auth.uid() and read_at is null
    and (p_ids is null or id = any (p_ids));
end;
$$;

-- Offene Vertretungen: wie bisher, dazu „passt zu meinem Filter“ (Liste „Passend/Alle“).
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
  matches boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    sa.id, sa.course_plan_slot_id, sa.date, s.id, s.name, c.id, c.name,
    sl.start_time, sl.end_time, sl.course_type_id, ct.name,
    coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1)),
    sa.notes, sa.created_at,
    open_sub_matches(effective_user_id(), sa.id)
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
  order by sa.date, sl.start_time;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 6. VERSAND (Edge Function send-notifications, nur service_role)
-- ─────────────────────────────────────────────────────────────────

-- Fällige Push/Mails holen und für 10 Minuten reservieren. Liefert nichts, solange der Kanal in
-- notification_delivery aus ist. Ausschreibungen, die nicht mehr offen sind, und erledigte
-- Hinweise entfallen.
create or replace function get_pending_notifications(p_limit integer default 50)
returns table (
  id uuid,
  channel text,
  user_id uuid,
  email text,
  name text,
  locale text,
  category text,
  event text,
  data jsonb,
  url text,
  subscriptions jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  d notification_delivery;
begin
  select * into d from notification_delivery limit 1;
  if d is null or not (d.push_enabled or d.mail_enabled) then
    return;
  end if;

  -- Hinfälliges aussortieren.
  delete from notification_outbox o
  using app_notifications n
  where n.id = o.notification_id and o.sent_at is null
    and (
      n.done_at is not null
      or o.expires_at <= now()
      or (n.event = 'sub_open' and (
        not exists (
          select 1 from substitute_assignments sa
          where sa.id = n.ref_id and sa.status = 'pending' and sa.substitute_trainer_id is null
            and sa.date >= (now() at time zone 'Europe/Berlin')::date
        )
        or exists (select 1 from open_substitution_hidden h where h.user_id = n.user_id and h.assignment_id = n.ref_id)
      ))
    );

  return query
  with due as (
    select o.id
    from notification_outbox o
    where o.sent_at is null
      and o.attempts < 5
      and o.send_after <= now()
      and o.expires_at > now()
      and (o.claimed_at is null or o.claimed_at < now() - interval '10 minutes')
      and ((o.channel = 'push' and d.push_enabled) or (o.channel = 'mail' and d.mail_enabled))
    order by o.send_after
    limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update skip locked
  ),
  claimed as (
    update notification_outbox o
    set claimed_at = now()
    from due
    where o.id = due.id
    returning o.id, o.channel, o.user_id, o.notification_id
  )
  select
    cl.id, cl.channel, cl.user_id, u.email::text,
    notification_person_name(cl.user_id), coalesce(p.locale, 'de'),
    n.category, n.event, n.data, n.url,
    case when cl.channel = 'push' then coalesce((
      select jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth))
      from push_subscriptions ps where ps.user_id = cl.user_id
    ), '[]'::jsonb) else null end
  from claimed cl
  join app_notifications n on n.id = cl.notification_id
  join auth.users u on u.id = cl.user_id
  left join profiles p on p.id = cl.user_id;
end;
$$;

create or replace function mark_notification_sent(p_id uuid, p_error text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_error is null then
    update notification_outbox
    set sent_at = now(), claimed_at = null, last_error = null, attempts = attempts + 1
    where id = p_id and sent_at is null;
  else
    update notification_outbox
    set claimed_at = null, attempts = attempts + 1, last_error = left(p_error, 1000)
    where id = p_id and sent_at is null;
  end if;
end;
$$;

-- Aufruf der Edge Function (pg_net). NICHT eingeplant, siehe Kopf. Läuft nur mit Vault-Secrets
-- notify_url/notify_secret und eingeschaltetem Kanal.
create or replace function notify_dispatch()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (select 1 from notification_delivery where push_enabled or mail_enabled) then
    return false;
  end if;
  if to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return false;
  end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'notify_url' limit 1$q$ into v_url;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret' limit 1$q$ into v_secret;
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return false;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 60000)'
    using v_url,
          jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
          '{}'::jsonb;
  return true;
end;
$$;

-- Aufräumen: gelesene/erledigte In-App-Hinweise nach 30 Tagen, alle nach 90 Tagen, Outbox nach 7 Tagen.
-- Verschickt nichts; täglich per pg_cron (falls verfügbar).
create or replace function notifications_purge()
returns void
language sql
security definer
set search_path = public
as $$
  delete from notification_outbox where created_at < now() - interval '7 days';
  delete from app_notifications
  where (created_at < now() - interval '30 days' and (read_at is not null or done_at is not null))
     or created_at < now() - interval '90 days';
$$;

-- Datenschutz: Beim Anonymisieren einer Person entfallen Hinweise, Einstellungen und Filter.
create or replace function gdpr_drop_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from app_notifications where user_id = new.id;
  delete from notification_settings where user_id = new.id;
  delete from open_sub_filters where user_id = new.id;
  return null;
end;
$$;

create trigger profiles_gdpr_notifications
  after update of deleted_at on profiles
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function gdpr_drop_notifications();

-- ─────────────────────────────────────────────────────────────────
-- 7. RECHTE
-- ─────────────────────────────────────────────────────────────────
revoke all on function
  notification_settings_for(uuid),
  notification_time_rows_valid(jsonb),
  open_sub_filter_for(uuid),
  notification_rows_cover(jsonb, integer, time, time),
  notification_rows_overlap(jsonb, integer, time, time),
  trainer_busy_at(uuid, date, time, time),
  open_sub_filter_matches(open_sub_filters, uuid, uuid, uuid, date, time, time, date),
  open_sub_matches(uuid, uuid),
  notification_quiet_until(time, time, timestamptz),
  notify_user(uuid, uuid, text, text, text, uuid, jsonb, text),
  notifications_done(uuid, text[], uuid),
  substitution_notification_data(uuid, date),
  notification_person_name(uuid),
  notify_substitute_assignment(),
  notify_substitution_report(),
  notify_billing_document(),
  enqueue_review_reminder_notifications(date),
  open_sub_filter_from_json(uuid, jsonb),
  get_my_notification_settings(),
  get_notification_delivery_live(),
  save_my_notification_settings(jsonb),
  get_my_open_sub_filter(),
  save_my_open_sub_filter(jsonb),
  preview_open_sub_filter(jsonb),
  get_my_notifications(),
  mark_my_notifications_read(uuid[]),
  get_open_substitutions(),
  get_pending_notifications(integer),
  mark_notification_sent(uuid, text),
  notify_dispatch(),
  notifications_purge(),
  gdpr_drop_notifications()
from public, anon, authenticated;

grant execute on function
  get_my_notification_settings(),
  get_notification_delivery_live(),
  save_my_notification_settings(jsonb),
  get_my_open_sub_filter(),
  save_my_open_sub_filter(jsonb),
  preview_open_sub_filter(jsonb),
  get_my_notifications(),
  mark_my_notifications_read(uuid[]),
  get_open_substitutions()
to authenticated;

grant execute on function
  get_pending_notifications(integer),
  mark_notification_sent(uuid, text),
  enqueue_review_reminder_notifications(date)
to service_role;

-- Nur Aufräumen einplanen, kein Versand (siehe Kopf).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('notifications-purge', '41 3 * * *', 'select public.notifications_purge()');
  end if;
end;
$$;

notify pgrst, 'reload schema';
