-- Benachrichtigungen Stufe 0: Formatgruppen und Formate in Vereinbarungen
-- (Plan design/prototypes/benachrichtigungen-PLAN.md, Abschnitt 1b).
--
-- 1. Formatgruppen: Firmen-Admins fassen Kursformate (course_types) zu Gruppen zusammen,
--    z. B. „Tanz“: Zumba, SH’BAM, Dance Fitness. Ein Format kann in mehreren Gruppen sein.
--    Kurspläne und Abrechnung bleiben unberührt.
-- 2. Formate in Vereinbarungen: welche Formate eine Person unterrichtet, einzeln oder als
--    „ganze Gruppe“ (neue Formate der Gruppe zählen automatisch dazu). Keine Zeile = alle
--    Formate (Bestand, wie bisher). Änderungen braucht die Person nicht neu zu bestätigen
--    (keine Vergütungsänderung). Nur Firmen-Admins ändern, die Person sieht es lesend.
-- 3. trainer_cleared_for_course_type(): Grundlage für die Warnung im Kursplan und den Filter bei
--    Ausschreibungen (Stufe 1). Übernehmen und Erfassen bleiben erlaubt (nur Warnung).

-- ─────────────────────────────────────────────────────────────────
-- 1. FORMATGRUPPEN
-- ─────────────────────────────────────────────────────────────────
create table course_type_groups (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references companies(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 60),
  color       text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index course_type_groups_company_name on course_type_groups (company_id, lower(trim(name)));

create table course_type_group_members (
  group_id        uuid not null references course_type_groups(id) on delete cascade,
  course_type_id  uuid not null references course_types(id) on delete cascade,
  primary key (group_id, course_type_id)
);

create index course_type_group_members_type_idx on course_type_group_members (course_type_id);

-- ─────────────────────────────────────────────────────────────────
-- 2. FORMATE IN VEREINBARUNGEN
-- ─────────────────────────────────────────────────────────────────
create table contract_course_types (
  contract_id     uuid not null references contracts(id) on delete cascade,
  course_type_id  uuid not null references course_types(id) on delete cascade,
  primary key (contract_id, course_type_id)
);

create index contract_course_types_type_idx on contract_course_types (course_type_id);

create table contract_course_type_groups (
  contract_id  uuid not null references contracts(id) on delete cascade,
  group_id     uuid not null references course_type_groups(id) on delete cascade,
  primary key (contract_id, group_id)
);

create index contract_course_type_groups_group_idx on contract_course_type_groups (group_id);

-- Alles muss zur selben Firma gehören.
create or replace function check_course_type_group_links()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_left uuid;
  v_right uuid;
begin
  if tg_table_name = 'course_type_group_members' then
    select company_id into v_left from course_type_groups where id = new.group_id;
    select company_id into v_right from course_types where id = new.course_type_id;
  elsif tg_table_name = 'contract_course_types' then
    select company_id into v_left from contracts where id = new.contract_id;
    select company_id into v_right from course_types where id = new.course_type_id;
  else
    select company_id into v_left from contracts where id = new.contract_id;
    select company_id into v_right from course_type_groups where id = new.group_id;
  end if;
  if v_left is null or v_right is null or v_left <> v_right then
    raise exception 'course_type_company_mismatch';
  end if;
  return new;
end;
$$;

create trigger course_type_group_members_company_check
  before insert or update on course_type_group_members
  for each row execute function check_course_type_group_links();
create trigger contract_course_types_company_check
  before insert or update on contract_course_types
  for each row execute function check_course_type_group_links();
create trigger contract_course_type_groups_company_check
  before insert or update on contract_course_type_groups
  for each row execute function check_course_type_group_links();

-- ─────────────────────────────────────────────────────────────────
-- RLS: lesen wie Kursformate bzw. contract_studios, schreiben nur über die Funktionen unten.
-- ─────────────────────────────────────────────────────────────────
alter table course_type_groups enable row level security;
alter table course_type_group_members enable row level security;
alter table contract_course_types enable row level security;
alter table contract_course_type_groups enable row level security;

create policy "course_type_groups: firma lesen"
  on course_type_groups for select
  using (
    is_platform_admin()
    or is_company_admin(company_id)
    or is_company_coordinator(company_id)
    or has_active_contract(auth.uid(), company_id)
  );

create policy "course_type_group_members: firma lesen"
  on course_type_group_members for select
  using (
    exists (
      select 1 from course_type_groups g
      where g.id = course_type_group_members.group_id
        and (
          is_platform_admin()
          or is_company_admin(g.company_id)
          or is_company_coordinator(g.company_id)
          or has_active_contract(auth.uid(), g.company_id)
        )
    )
  );

create policy "contract_course_types: beteiligte, admins und koordination lesen"
  on contract_course_types for select
  using (
    exists (
      select 1 from contracts c
      where c.id = contract_course_types.contract_id
        and (
          c.trainer_id = auth.uid()
          or is_platform_admin()
          or is_company_admin(c.company_id)
          or is_company_coordinator(c.company_id)
        )
    )
  );

create policy "contract_course_type_groups: beteiligte, admins und koordination lesen"
  on contract_course_type_groups for select
  using (
    exists (
      select 1 from contracts c
      where c.id = contract_course_type_groups.contract_id
        and (
          c.trainer_id = auth.uid()
          or is_platform_admin()
          or is_company_admin(c.company_id)
          or is_company_coordinator(c.company_id)
        )
    )
  );

revoke all on course_type_groups, course_type_group_members, contract_course_types, contract_course_type_groups
  from anon;
revoke insert, update, delete on course_type_groups, course_type_group_members, contract_course_types,
  contract_course_type_groups from authenticated;
grant select on course_type_groups, course_type_group_members, contract_course_types, contract_course_type_groups
  to authenticated;

-- „Als Firmen-Admin/Person ansehen“: nichts ändern.
create trigger read_only_view_course_type_groups
  before insert or update or delete on course_type_groups
  for each row execute function guard_read_only_view();
create trigger read_only_view_course_type_group_members
  before insert or update or delete on course_type_group_members
  for each row execute function guard_read_only_view();
create trigger read_only_view_contract_course_types
  before insert or update or delete on contract_course_types
  for each row execute function guard_read_only_view();
create trigger read_only_view_contract_course_type_groups
  before insert or update or delete on contract_course_type_groups
  for each row execute function guard_read_only_view();

-- ─────────────────────────────────────────────────────────────────
-- 3. FUNKTIONEN
-- ─────────────────────────────────────────────────────────────────

-- Gruppe anlegen (p_id null) oder ändern, Formate werden komplett ersetzt.
create or replace function save_course_type_group(
  p_id uuid,
  p_company_id uuid,
  p_name text,
  p_color text,
  p_course_type_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_company uuid := p_company_id;
begin
  if v_id is not null then
    select company_id into v_company from course_type_groups where id = v_id;
    if v_company is null then
      raise exception 'group_not_found';
    end if;
  end if;
  if v_company is null or not (is_platform_admin() or is_company_admin(v_company)) then
    raise exception 'not_authorized';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'name_required';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_course_type_ids, '{}'::uuid[])) t(id)
    where not exists (select 1 from course_types ct where ct.id = t.id and ct.company_id = v_company)
  ) then
    raise exception 'course_type_company_mismatch';
  end if;
  if exists (
    select 1 from course_type_groups
    where company_id = v_company and lower(trim(name)) = lower(trim(p_name))
      and id is distinct from v_id
  ) then
    raise exception 'group_name_taken';
  end if;

  if v_id is null then
    insert into course_type_groups (company_id, name, color, sort)
    values (
      v_company, trim(p_name), nullif(trim(coalesce(p_color, '')), ''),
      coalesce((select max(sort) + 1 from course_type_groups where company_id = v_company), 0)
    )
    returning id into v_id;
  else
    update course_type_groups
    set name = trim(p_name), color = nullif(trim(coalesce(p_color, '')), ''), updated_at = now()
    where id = v_id;
  end if;

  delete from course_type_group_members
  where group_id = v_id and course_type_id <> all (coalesce(p_course_type_ids, '{}'::uuid[]));
  insert into course_type_group_members (group_id, course_type_id)
  select v_id, t.id from unnest(coalesce(p_course_type_ids, '{}'::uuid[])) t(id)
  on conflict do nothing;

  perform audit_write(v_company, 'course_type', case when p_id is null then 'insert' else 'update' end,
    'Formatgruppe „' || trim(p_name) || '“ ' || case when p_id is null then 'angelegt' else 'geändert' end, v_id);
  return v_id;
end;
$$;

create or replace function delete_course_type_group(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid;
begin
  select company_id into v_company from course_type_groups where id = p_id;
  if v_company is null then
    raise exception 'group_not_found';
  end if;
  if not (is_platform_admin() or is_company_admin(v_company)) then
    raise exception 'not_authorized';
  end if;
  -- Vereinbarungen mit „ganzer Gruppe“ behalten die Formate der Gruppe einzeln, damit niemand
  -- durch das Löschen plötzlich für alle Formate freigegeben ist.
  insert into contract_course_types (contract_id, course_type_id)
  select g.contract_id, m.course_type_id
  from contract_course_type_groups g
  join course_type_group_members m on m.group_id = g.group_id
  where g.group_id = p_id
  on conflict do nothing;
  perform audit_write(v_company, 'course_type', 'delete',
    'Formatgruppe „' || (select name from course_type_groups where id = p_id) || '“ gelöscht', p_id);
  delete from course_type_groups where id = p_id;
end;
$$;

-- Formate einer Vereinbarung festlegen; beide Listen leer = alle Formate.
create or replace function set_contract_course_types(
  target_contract_id uuid,
  p_course_type_ids uuid[],
  p_group_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid;
begin
  select company_id into v_company from contracts where id = target_contract_id;
  if v_company is null then
    raise exception 'contract_not_found';
  end if;
  if not (is_platform_admin() or is_company_admin(v_company)) then
    raise exception 'not_authorized';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_course_type_ids, '{}'::uuid[])) t(id)
    where not exists (select 1 from course_types ct where ct.id = t.id and ct.company_id = v_company)
  ) or exists (
    select 1 from unnest(coalesce(p_group_ids, '{}'::uuid[])) g(id)
    where not exists (select 1 from course_type_groups cg where cg.id = g.id and cg.company_id = v_company)
  ) then
    raise exception 'course_type_company_mismatch';
  end if;

  delete from contract_course_types where contract_id = target_contract_id;
  delete from contract_course_type_groups where contract_id = target_contract_id;
  insert into contract_course_types (contract_id, course_type_id)
  select target_contract_id, t.id from unnest(coalesce(p_course_type_ids, '{}'::uuid[])) t(id)
  on conflict do nothing;
  insert into contract_course_type_groups (contract_id, group_id)
  select target_contract_id, g.id from unnest(coalesce(p_group_ids, '{}'::uuid[])) g(id)
  on conflict do nothing;

  perform audit_write(v_company, 'contract', 'update',
    'Formate der Vereinbarung von '
      || audit_person_label((select trainer_id from contracts where id = target_contract_id))
      || ' geändert', target_contract_id);
end;
$$;

-- Darf die Vereinbarung dieses Format? Keine Formate eingetragen = alle Formate.
create or replace function contract_allows_course_type(p_contract_id uuid, p_course_type_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (
      not exists (select 1 from contract_course_types where contract_id = p_contract_id)
      and not exists (select 1 from contract_course_type_groups where contract_id = p_contract_id)
    )
    or exists (
      select 1 from contract_course_types
      where contract_id = p_contract_id and course_type_id = p_course_type_id
    )
    or exists (
      select 1 from contract_course_type_groups g
      join course_type_group_members m on m.group_id = g.group_id
      where g.contract_id = p_contract_id and m.course_type_id = p_course_type_id
    );
$$;

-- Hat die Person am Tag eine wirksame Vereinbarung, die das Format erlaubt? (Ohne Rechteprüfung
-- des Aufrufers; nur intern und in Benachrichtigungen genutzt, nicht für authenticated freigegeben.)
create or replace function trainer_cleared_for_course_type(
  p_trainer_id uuid,
  p_course_type_id uuid,
  p_on date default current_date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from contracts c
    join course_types ct on ct.id = p_course_type_id and ct.company_id = c.company_id
    where c.trainer_id = p_trainer_id
      and c.status = 'active'
      and c.approval_status = 'approved'
      and c.valid_from <= p_on
      and (c.valid_to is null or c.valid_to >= p_on)
      and contract_allows_course_type(c.id, p_course_type_id)
  );
$$;

revoke all on function
  check_course_type_group_links(),
  save_course_type_group(uuid, uuid, text, text, uuid[]),
  delete_course_type_group(uuid),
  set_contract_course_types(uuid, uuid[], uuid[]),
  contract_allows_course_type(uuid, uuid),
  trainer_cleared_for_course_type(uuid, uuid, date)
from public, anon, authenticated;

grant execute on function
  save_course_type_group(uuid, uuid, text, text, uuid[]),
  delete_course_type_group(uuid),
  set_contract_course_types(uuid, uuid[], uuid[])
to authenticated;

notify pgrst, 'reload schema';
