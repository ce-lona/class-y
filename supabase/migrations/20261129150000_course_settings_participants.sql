-- Kurserfassung je Company konfigurierbar + Teilnehmerzahl je Kurs.
--
-- company_course_settings (eine Zeile je Company, fehlt sie, gelten die Standardwerte):
--   * participants_mode: 'off' (Feld nicht zeigen), 'optional', 'required' (Pflicht bei „gegeben“)
--   * team_teach: zweite Trainer:in pro Kurs erlaubt (Migration 20261129152000)
--   * review_deviations / review_time_tolerance_min / review_hold_unreviewed:
--     Prüfliste für Abweichungen vom Kursplan (Migration 20261129153000)
-- Lesen: alle, die mit der Company arbeiten (Admins, Studio-Admins, Trainer:innen mit Vertrag).
-- Ändern: nur Company-/Platform-Admins.

create table company_course_settings (
  company_id                uuid primary key references companies(id) on delete cascade,
  participants_mode         text not null default 'off'
    check (participants_mode in ('off', 'optional', 'required')),
  team_teach                boolean not null default false,
  review_deviations         boolean not null default false,
  review_time_tolerance_min smallint not null default 10
    check (review_time_tolerance_min between 0 and 120),
  review_hold_unreviewed    boolean not null default true,
  updated_at                timestamptz not null default now(),
  updated_by                uuid references profiles(id) on delete set null
);

alter table company_course_settings enable row level security;

create policy "company_course_settings: lesen"
  on company_course_settings for select
  using (
    is_platform_admin()
    or is_company_admin(company_id)
    or is_company_coordinator(company_id)
    or has_active_contract(auth.uid(), company_id)
  );

create policy "company_course_settings: admins anlegen"
  on company_course_settings for insert
  with check (is_platform_admin() or is_company_admin(company_id));

create policy "company_course_settings: admins bearbeiten"
  on company_course_settings for update
  using (is_platform_admin() or is_company_admin(company_id))
  with check (is_platform_admin() or is_company_admin(company_id));

create or replace function touch_company_course_settings()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

revoke all on function touch_company_course_settings() from public, anon, authenticated;

create trigger company_course_settings_touch
  before insert or update on company_course_settings
  for each row execute function touch_company_course_settings();

-- Einstellungen einer Company inkl. Standardwerte (für Trigger und RPCs).
create or replace function course_settings_for(p_company_id uuid)
returns company_course_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s from company_course_settings s where s.company_id = p_company_id),
    row(p_company_id, 'off', false, false, 10, true, now(), null)::company_course_settings
  );
$$;

revoke all on function course_settings_for(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- Teilnehmerzahl
-- ─────────────────────────────────────────────────────────────────

alter table course_sessions
  add column participant_count integer
    check (participant_count is null or participant_count between 0 and 999);

-- Pflichtfeld nur bei gegebenen Kursen und nur, wenn die Company es verlangt.
create or replace function check_course_session_participants()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_mode text;
begin
  if new.status <> 'completed' or new.participant_count is not null then
    return new;
  end if;

  select (course_settings_for(s.company_id)).participants_mode into v_mode
  from studios s where s.id = new.studio_id;

  if v_mode = 'required' then
    raise exception 'participants_required';
  end if;
  return new;
end;
$$;

revoke all on function check_course_session_participants() from public, anon, authenticated;

create trigger course_sessions_check_participants
  before insert or update of status, participant_count on course_sessions
  for each row execute function check_course_session_participants();

-- ─────────────────────────────────────────────────────────────────
-- RPCs: Trainer:innen brauchen die Einstellung beim Eintragen
-- ─────────────────────────────────────────────────────────────────

drop function if exists get_trainer_studios();
create function get_trainer_studios()
returns table (
  studio_id uuid,
  studio_name text,
  company_id uuid,
  company_name text,
  participants_mode text,
  team_teach boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id as studio_id,
    s.name as studio_name,
    c.id as company_id,
    c.name as company_name,
    (course_settings_for(c.id)).participants_mode,
    (course_settings_for(c.id)).team_teach
  from studios s
  join companies c on c.id = s.company_id
  where trainer_cleared_for_studio(auth.uid(), s.id)
  order by c.name asc, s.name asc;
$$;

drop function if exists get_my_course_sessions(date, date);
create function get_my_course_sessions(
  p_from date default null,
  p_to date default null
)
returns table (
  id uuid,
  studio_id uuid,
  studio_name text,
  company_id uuid,
  company_name text,
  course_plan_slot_id uuid,
  course_type_id uuid,
  course_type_name text,
  date date,
  start_time time,
  end_time time,
  trainer_id uuid,
  is_substitution boolean,
  scheduled_trainer_name text,
  status text,
  notes text,
  logged_at timestamptz,
  locked_at timestamptz,
  participant_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    cs.id,
    cs.studio_id,
    s.name as studio_name,
    c.id as company_id,
    c.name as company_name,
    cs.course_plan_slot_id,
    coalesce(cs.course_type_id, sl.course_type_id) as course_type_id,
    ct.name as course_type_name,
    cs.date,
    cs.start_time,
    cs.end_time,
    cs.trainer_id,
    cs.is_substitution,
    case
      when sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id then
        coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1))
      else null
    end as scheduled_trainer_name,
    cs.status,
    cs.notes,
    cs.logged_at,
    cs.locked_at,
    cs.participant_count
  from course_sessions cs
  join studios s on s.id = cs.studio_id
  join companies c on c.id = s.company_id
  left join course_plan_slots sl on sl.id = cs.course_plan_slot_id
  left join course_types ct on ct.id = coalesce(cs.course_type_id, sl.course_type_id)
  left join auth.users su on su.id = sl.trainer_id
  left join profiles sp on sp.id = sl.trainer_id
  where cs.trainer_id = auth.uid()
    and (p_from is null or cs.date >= p_from)
    and (p_to is null or cs.date <= p_to)
  order by cs.date desc, cs.start_time desc, cs.logged_at desc;
$$;

revoke all on function
  get_trainer_studios(),
  get_my_course_sessions(date, date)
from public, anon;

grant execute on function
  get_trainer_studios(),
  get_my_course_sessions(date, date)
to authenticated;

-- „Als Company-Admin ansehen“ (Plattform-Admins) ist nur lesend: wie bei den anderen Tabellen.
create trigger read_only_view_company_course_settings
  before insert or update or delete on company_course_settings
  for each row execute function guard_read_only_view();
