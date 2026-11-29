-- Redesign Phase 3: „Als Company-Admin ansehen“ für Plattform-Admins (nur lesend).
-- Solange eine Ansicht aktiv ist (max. 2 Stunden), blockieren Trigger jeden Schreibzugriff der
-- Person auf Company-Daten, egal ob direkt oder über RPCs. Start und Ende stehen im Verlauf.

create table platform_view_sessions (
  user_id    uuid primary key references profiles(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);

alter table platform_view_sessions enable row level security;
create policy "platform_view_sessions: eigene lesen"
  on platform_view_sessions for select using (user_id = auth.uid());
grant select on platform_view_sessions to authenticated;

create or replace function is_read_only_view()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from platform_view_sessions
    where user_id = auth.uid() and expires_at > now()
  );
$$;

create or replace function start_view_as_company(target_company_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expires timestamptz;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  if not exists (select 1 from companies where id = target_company_id) then
    raise exception 'company_not_found';
  end if;

  insert into platform_view_sessions (user_id, company_id, started_at, expires_at)
  values (auth.uid(), target_company_id, now(), now() + interval '2 hours')
  on conflict (user_id) do update
    set company_id = excluded.company_id, started_at = excluded.started_at, expires_at = excluded.expires_at
  returning expires_at into v_expires;

  perform audit_write(target_company_id, 'platform', 'view_start',
    'Als Company-Admin angesehen (nur lesend) durch ' || audit_person_label(auth.uid()));
  return v_expires;
end;
$$;

create or replace function end_view_as_company()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid;
begin
  delete from platform_view_sessions where user_id = auth.uid() returning company_id into v_company;
  if v_company is not null then
    perform audit_write(v_company, 'platform', 'view_end', 'Ansicht als Company-Admin beendet');
  end if;
end;
$$;

create or replace function get_my_view_session()
returns table (company_id uuid, expires_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select s.company_id, s.expires_at
  from platform_view_sessions s
  where s.user_id = auth.uid() and s.expires_at > now();
$$;

-- Schreibsperre während der Ansicht.
create or replace function guard_read_only_view()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if is_read_only_view() then
    raise exception 'read_only_view';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'companies', 'studios', 'contracts', 'contract_studios', 'course_types', 'course_type_studios',
    'course_plans', 'course_plan_slots', 'course_sessions', 'substitute_assignments',
    'studio_admin_permissions', 'company_admins', 'studio_coordinators',
    'company_billing_settings', 'billing_documents', 'billing_comments'
  ]
  loop
    execute format('drop trigger if exists read_only_view_%1$s on %1$I', tbl);
    execute format(
      'create trigger read_only_view_%1$s before insert or update or delete on %1$I '
      'for each row execute function guard_read_only_view()',
      tbl
    );
  end loop;
end;
$$;

revoke execute on function is_read_only_view() from public, anon;
revoke execute on function guard_read_only_view() from public, anon, authenticated;
revoke execute on function start_view_as_company(uuid) from public, anon;
revoke execute on function end_view_as_company() from public, anon;
revoke execute on function get_my_view_session() from public, anon;
grant execute on function is_read_only_view() to authenticated;
grant execute on function start_view_as_company(uuid) to authenticated;
grant execute on function end_view_as_company() to authenticated;
grant execute on function get_my_view_session() to authenticated;
