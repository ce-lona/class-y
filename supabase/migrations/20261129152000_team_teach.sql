-- Team Teach: zwei Trainer:innen geben einen Kurs gemeinsam.
--
-- Ablauf: Wer den Kurs als gegeben einträgt, lädt eine Kolleg:in ein (invite_team_teach).
-- Nimmt sie an (respond_team_teach), entsteht für sie ein eigener Eintrag (course_sessions mit
-- team_teach_of = Eintrag der einladenden Person). Beide werden nach ihrem eigenen Vertrag
-- vergütet. Ohne Bestätigung zählt der Kurs für die eingeladene Person nicht.
-- Nur möglich, wenn die Company Team Teach erlaubt (company_course_settings.team_teach).

alter table course_sessions
  add column team_teach_of uuid references course_sessions(id) on delete cascade;

create index course_sessions_team_teach_of_idx on course_sessions (team_teach_of)
  where team_teach_of is not null;

create table team_teach_invites (
  id                 uuid primary key default gen_random_uuid(),
  session_id         uuid not null unique references course_sessions(id) on delete cascade,
  partner_id         uuid not null references profiles(id) on delete cascade,
  status             text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined')),
  partner_session_id uuid references course_sessions(id) on delete set null,
  created_at         timestamptz not null default now(),
  responded_at       timestamptz
);

create index team_teach_invites_partner_idx on team_teach_invites (partner_id);

alter table team_teach_invites enable row level security;

-- Lesen nur für die beiden Beteiligten und Admins; schreiben nur über die RPCs.
create policy "team_teach_invites: beteiligte und admins lesen"
  on team_teach_invites for select
  using (
    partner_id = auth.uid()
    or exists (
      select 1 from course_sessions cs
      join studios s on s.id = cs.studio_id
      where cs.id = team_teach_invites.session_id
        and (cs.trainer_id = auth.uid()
             or is_platform_admin()
             or is_company_admin(s.company_id)
             or is_studio_coordinator(s.id))
    )
  );

-- Eintrag der eingeladenen Person ist keine Vertretung, auch wenn sie nicht im Plan steht.
create or replace function derive_course_session_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot_trainer_id uuid;
  v_slot_course_type_id uuid;
  v_found boolean := false;
begin
  if tg_op = 'INSERT' and new.logged_by is null then
    new.logged_by := auth.uid();
  end if;

  if new.course_plan_slot_id is not null then
    select sl.trainer_id, sl.course_type_id, true
    into v_slot_trainer_id, v_slot_course_type_id, v_found
    from course_plan_slots sl
    where sl.id = new.course_plan_slot_id;

    if v_found then
      new.is_substitution := v_slot_trainer_id is not null
        and new.trainer_id <> v_slot_trainer_id
        and new.team_teach_of is null;
      if new.course_type_id is null then
        new.course_type_id := v_slot_course_type_id;
      end if;
      if new.course_type_id is null then
        raise exception 'course_type_required';
      end if;
    end if;
  end if;

  if new.team_teach_of is not null then
    new.is_substitution := false;
  end if;

  return new;
end;
$$;

revoke all on function derive_course_session_fields() from public, anon, authenticated;

-- team_teach_of setzen nur die RPCs (security definer), nie der Client direkt.
create or replace function guard_course_session_team_teach()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and new.team_teach_of is not null then
      raise exception 'team_teach_readonly';
    end if;
    if tg_op = 'UPDATE' and new.team_teach_of is distinct from old.team_teach_of then
      raise exception 'team_teach_readonly';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function guard_course_session_team_teach() from public, anon, authenticated;

create trigger course_sessions_guard_team_teach
  before insert or update on course_sessions
  for each row execute function guard_course_session_team_teach();

-- ─────────────────────────────────────────────────────────────────
-- RPCs
-- ─────────────────────────────────────────────────────────────────

create or replace function invite_team_teach(p_session_id uuid, p_partner_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_session course_sessions%rowtype;
  v_company_id uuid;
  v_id uuid;
begin
  select * into v_session from course_sessions where id = p_session_id;
  if not found or v_session.trainer_id is distinct from auth.uid() then
    raise exception 'not_authorized';
  end if;

  select company_id into v_company_id from studios where id = v_session.studio_id;

  if not (course_settings_for(v_company_id)).team_teach then
    raise exception 'team_teach_disabled';
  end if;
  if v_session.status <> 'completed' or v_session.team_teach_of is not null then
    raise exception 'team_teach_not_possible';
  end if;
  -- Gleiche Bedingung wie trainer_cleared_for_studio, aber für eine andere Person.
  if p_partner_id is null or p_partner_id = auth.uid() or not exists (
    select 1
    from contracts c
    where c.trainer_id = p_partner_id
      and c.company_id = v_company_id
      and c.status = 'active'
      and c.approval_status = 'approved'
      and c.valid_from <= v_session.date
      and (c.valid_to is null or c.valid_to >= v_session.date)
      and (
        not exists (select 1 from contract_studios cs where cs.contract_id = c.id)
        or exists (select 1 from contract_studios cs
                   where cs.contract_id = c.id and cs.studio_id = v_session.studio_id)
      )
  ) then
    raise exception 'partner_not_allowed';
  end if;
  if exists (select 1 from team_teach_invites where session_id = p_session_id) then
    raise exception 'team_teach_exists';
  end if;

  insert into team_teach_invites (session_id, partner_id)
  values (p_session_id, p_partner_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Einladende Person zieht eine noch offene Einladung zurück.
create or replace function cancel_team_teach(p_invite_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from team_teach_invites i
  using course_sessions cs
  where i.id = p_invite_id
    and cs.id = i.session_id
    and cs.trainer_id = auth.uid()
    and i.status = 'pending';
  if not found then
    raise exception 'not_authorized';
  end if;
end;
$$;

create or replace function respond_team_teach(p_invite_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_invite team_teach_invites%rowtype;
  v_session course_sessions%rowtype;
  v_new_id uuid;
begin
  select * into v_invite from team_teach_invites where id = p_invite_id for update;
  if not found or v_invite.partner_id is distinct from auth.uid() then
    raise exception 'not_authorized';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'already_answered';
  end if;

  if not coalesce(p_accept, false) then
    update team_teach_invites
    set status = 'declined', responded_at = now()
    where id = p_invite_id;
    return;
  end if;

  select * into v_session from course_sessions where id = v_invite.session_id;
  if not trainer_cleared_for_studio(auth.uid(), v_session.studio_id) then
    raise exception 'partner_not_allowed';
  end if;
  if v_session.course_plan_slot_id is not null and exists (
    select 1 from course_sessions
    where course_plan_slot_id = v_session.course_plan_slot_id
      and date = v_session.date
      and trainer_id = auth.uid()
  ) then
    raise exception 'already_logged';
  end if;

  insert into course_sessions (
    studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time,
    trainer_id, is_substitution, status, participant_count, logged_by, team_teach_of
  )
  values (
    v_session.studio_id, v_session.course_plan_slot_id, v_session.course_type_id,
    v_session.date, v_session.start_time, v_session.end_time,
    auth.uid(), false, 'completed', v_session.participant_count, auth.uid(), v_session.id
  )
  returning id into v_new_id;

  update team_teach_invites
  set status = 'accepted', responded_at = now(), partner_session_id = v_new_id
  where id = p_invite_id;
end;
$$;

-- Offene Einladungen an mich.
create or replace function get_my_team_teach_invites()
returns table (
  invite_id uuid,
  session_id uuid,
  studio_name text,
  company_name text,
  course_type_name text,
  date date,
  start_time time,
  end_time time,
  lead_name text,
  created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select
    i.id,
    cs.id,
    s.name,
    c.name,
    ct.name,
    cs.date,
    cs.start_time,
    cs.end_time,
    coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)),
    i.created_at
  from team_teach_invites i
  join course_sessions cs on cs.id = i.session_id
  join studios s on s.id = cs.studio_id
  join companies c on c.id = s.company_id
  left join course_types ct on ct.id = cs.course_type_id
  join auth.users u on u.id = cs.trainer_id
  left join profiles p on p.id = cs.trainer_id
  where i.partner_id = auth.uid()
    and i.status = 'pending'
  order by cs.date desc, cs.start_time desc;
$$;

-- Eigene Einträge inkl. Team-Teach-Infos.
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
  participant_count integer,
  team_teach_invite_id uuid,
  team_teach_partner_name text,
  team_teach_status text,
  team_teach_lead_name text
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
      when cs.team_teach_of is null and sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id then
        coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1))
      else null
    end as scheduled_trainer_name,
    cs.status,
    cs.notes,
    cs.logged_at,
    cs.locked_at,
    cs.participant_count,
    tti.id as team_teach_invite_id,
    case when tti.id is not null then
      coalesce(nullif(trim(pp.full_name), ''), split_part(pu.email::text, '@', 1))
    end as team_teach_partner_name,
    tti.status as team_teach_status,
    case when cs.team_teach_of is not null then
      coalesce(nullif(trim(lp.full_name), ''), split_part(lu.email::text, '@', 1))
    end as team_teach_lead_name
  from course_sessions cs
  join studios s on s.id = cs.studio_id
  join companies c on c.id = s.company_id
  left join course_plan_slots sl on sl.id = cs.course_plan_slot_id
  left join course_types ct on ct.id = coalesce(cs.course_type_id, sl.course_type_id)
  left join auth.users su on su.id = sl.trainer_id
  left join profiles sp on sp.id = sl.trainer_id
  left join team_teach_invites tti on tti.session_id = cs.id
  left join auth.users pu on pu.id = tti.partner_id
  left join profiles pp on pp.id = tti.partner_id
  left join course_sessions lead on lead.id = cs.team_teach_of
  left join auth.users lu on lu.id = lead.trainer_id
  left join profiles lp on lp.id = lead.trainer_id
  where cs.trainer_id = auth.uid()
    and (p_from is null or cs.date >= p_from)
    and (p_to is null or cs.date <= p_to)
  order by cs.date desc, cs.start_time desc, cs.logged_at desc;
$$;

revoke all on function
  invite_team_teach(uuid, uuid),
  cancel_team_teach(uuid),
  respond_team_teach(uuid, boolean),
  get_my_team_teach_invites(),
  get_my_course_sessions(date, date)
from public, anon;

grant execute on function
  invite_team_teach(uuid, uuid),
  cancel_team_teach(uuid),
  respond_team_teach(uuid, boolean),
  get_my_team_teach_invites(),
  get_my_course_sessions(date, date)
to authenticated;

notify pgrst, 'reload schema';

-- „Als Company-Admin ansehen“ ist nur lesend.
create trigger read_only_view_team_teach_invites
  before insert or update or delete on team_teach_invites
  for each row execute function guard_read_only_view();
