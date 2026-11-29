-- Redesign Phase 3: Änderungsverlauf je Company (Einstellungen › Verlauf).
-- Einträge entstehen ausschließlich über Trigger bzw. security-definer-Funktionen; niemand schreibt
-- direkt. Lesen dürfen Company-Admins der Company und Plattform-Admins. Aufbewahrung 24 Monate.

create table audit_log (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references companies(id) on delete cascade,
  actor_id    uuid references profiles(id) on delete set null,
  area        text not null check (area in
                ('contract', 'plan', 'course_type', 'permissions', 'team', 'billing', 'studio', 'platform')),
  action      text not null,
  summary     text not null,
  entity_id   uuid,
  created_at  timestamptz not null default now()
);

create index audit_log_company_created_idx on audit_log (company_id, created_at desc);

alter table audit_log enable row level security;

create policy "audit_log: company-admins und plattform lesen"
  on audit_log for select
  using (is_platform_admin() or is_company_admin(company_id));

grant select on audit_log to authenticated;

-- Anzeigename einer Person (Name, sonst E-Mail).
create or replace function audit_person_label(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(trim(p.full_name), ''), u.email::text, '—')
  from auth.users u left join profiles p on p.id = u.id
  where u.id = p_user_id;
$$;

create or replace function audit_write(
  p_company_id uuid,
  p_area text,
  p_action text,
  p_summary text,
  p_entity_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Beim Löschen einer Company (Kaskade) keine Einträge mehr schreiben.
  if p_company_id is null or not exists (select 1 from companies where id = p_company_id) then
    return;
  end if;
  insert into audit_log (company_id, actor_id, area, action, summary, entity_id)
  values (p_company_id, auth.uid(), p_area, p_action, left(p_summary, 500), p_entity_id);
end;
$$;

-- Ein Trigger für alle beobachteten Tabellen; Text je Tabelle und Aktion.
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
        'Rechte der Studio-Admins: Kurstypen ' || r.course_types || ', Verträge ' || r.contracts || ', Abrechnung ' || r.billing end;
    when 'company_admins' then
      v_area := 'team';
      v_company := r.company_id;
      v_summary := audit_person_label(r.user_id)
        || case when tg_op = 'INSERT' then ' als Admin hinzugefügt' when tg_op = 'DELETE' then ' als Admin entfernt' else null end;
    when 'studio_coordinators' then
      v_area := 'team';
      select s.company_id, s.name into v_company, v_studio from studios s where s.id = r.studio_id;
      v_summary := audit_person_label(r.user_id)
        || case when tg_op = 'INSERT' then ' als Studio-Admin für ' || v_studio || ' eingetragen'
                when tg_op = 'DELETE' then ' als Studio-Admin für ' || v_studio || ' entfernt' else null end;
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
      v_summary := case when tg_op = 'INSERT' then
        case r.kind when 'credit_note' then 'Gutschrift ' when 'cancellation' then 'Stornogutschrift ' else 'Tätigkeitsnachweis ' end
        || coalesce(r.number, '') || ' für ' || audit_person_label(r.trainer_id) || ' erstellt'
        else null end;
    else
      return null;
  end case;

  if v_summary is not null then
    perform audit_write(v_company, v_area, v_action, v_summary, v_entity);
  end if;
  return null;
end;
$$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'contracts', 'course_plans', 'course_types', 'studio_admin_permissions', 'company_admins',
    'studio_coordinators', 'studios', 'company_billing_settings', 'billing_documents'
  ]
  loop
    execute format('drop trigger if exists audit_%1$s on %1$I', tbl);
    execute format(
      'create trigger audit_%1$s after insert or update or delete on %1$I for each row execute function audit_row()',
      tbl
    );
  end loop;
end;
$$;

-- Verlauf lesen (Company-Admins, Plattform-Admins) mit Filter nach Bereich.
create or replace function get_audit_log(
  target_company_id uuid,
  p_area text default null,
  p_limit int default 500
)
returns table (
  id bigint,
  created_at timestamptz,
  actor_name text,
  area text,
  action text,
  summary text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select a.id, a.created_at,
      case when a.actor_id is null then null else audit_person_label(a.actor_id) end,
      a.area, a.action, a.summary
    from audit_log a
    where a.company_id = target_company_id
      and (p_area is null or a.area = p_area)
    order by a.created_at desc, a.id desc
    limit greatest(1, least(coalesce(p_limit, 500), 5000));
end;
$$;

-- Aufbewahrung: Einträge älter als 24 Monate löschen (täglich, sofern pg_cron verfügbar).
create or replace function audit_log_purge()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  delete from audit_log where created_at < now() - interval '24 months';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function audit_person_label(uuid) from public, anon, authenticated;
revoke execute on function audit_write(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke execute on function audit_row() from public, anon, authenticated;
revoke execute on function audit_log_purge() from public, anon, authenticated;
revoke execute on function get_audit_log(uuid, text, int) from public, anon;
grant execute on function get_audit_log(uuid, text, int) to authenticated;
grant execute on function audit_log_purge() to service_role;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('audit-log-purge', '17 3 * * *', 'select public.audit_log_purge()');
  end if;
end;
$$;
