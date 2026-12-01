-- „Als Person ansehen“ auch für Firmen-Admins, Studio-Admins (Kurskoordination) und Buchhaltung.
--
-- Bisher ging die Personen-Ansicht nur bei Personen mit Vereinbarung und zeigte nur die
-- Trainer-Seiten. Jetzt reicht jede Rolle in der Firma: Vereinbarung, Firmen-Admin,
-- Kurskoordination eines Studios der Firma oder Buchhaltung. Welche Bereiche die Oberfläche zeigt,
-- folgt aus get_my_managed_companies(), das während der Ansicht die Firmen und Rollen der
-- angesehenen Person liefert (effective_user_id() statt auth.uid()). Lesen dürfen
-- Plattform-Admins die Firmendaten ohnehin; geschrieben wird weiter nichts (read_only_view-Trigger).

-- ─────────────────────────────────────────────────────────────────
-- Ziel: irgendeine Rolle in der Firma
-- ─────────────────────────────────────────────────────────────────
create or replace function start_view_as_person(target_user_id uuid, target_company_id uuid)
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
  if target_user_id is null or target_user_id = auth.uid() then
    raise exception 'invalid_target';
  end if;
  -- Nur Personen mit einer Rolle in dieser Firma: in deren Verlauf steht die Ansicht.
  if not (
    exists (
      select 1 from contracts c
      where c.trainer_id = target_user_id and c.company_id = target_company_id
    )
    or exists (
      select 1 from company_admins a
      where a.user_id = target_user_id and a.company_id = target_company_id
    )
    or exists (
      select 1 from studio_coordinators sc
      join studios s on s.id = sc.studio_id
      where sc.user_id = target_user_id and s.company_id = target_company_id
    )
    or exists (
      select 1 from company_bookkeepers b
      where b.user_id = target_user_id and b.company_id = target_company_id
    )
  ) then
    raise exception 'person_not_found';
  end if;

  insert into platform_view_sessions (user_id, company_id, viewed_user_id, started_at, expires_at)
  values (auth.uid(), target_company_id, target_user_id, now(), now() + interval '2 hours')
  on conflict (user_id) do update
    set company_id = excluded.company_id,
        viewed_user_id = excluded.viewed_user_id,
        started_at = excluded.started_at,
        expires_at = excluded.expires_at
  returning expires_at into v_expires;

  perform audit_write(target_company_id, 'platform', 'view_person_start',
    'Als ' || audit_person_label(target_user_id) || ' angesehen (nur lesend) durch '
      || audit_person_label(auth.uid()),
    target_user_id);
  return v_expires;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- Firmen und Rollen der angesehenen Person.
-- Übernimmt die aktuelle Definition (wie 20261201010000_platform_view_as_person.sql).
-- ─────────────────────────────────────────────────────────────────
do $$
declare
  v_fn record;
  v_def text;
begin
  select p.oid, p.prosecdef into v_fn
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'get_my_managed_companies';
  if v_fn.oid is null then
    raise exception 'view_as_person: get_my_managed_companies nicht gefunden';
  end if;
  if not v_fn.prosecdef then
    raise exception 'view_as_person: get_my_managed_companies ist nicht security definer';
  end if;
  v_def := pg_get_functiondef(v_fn.oid);
  if position('auth.uid()' in v_def) = 0 then
    raise exception 'view_as_person: get_my_managed_companies enthält kein auth.uid()';
  end if;
  execute replace(v_def, 'auth.uid()', 'effective_user_id()');
end;
$$;

revoke execute on function start_view_as_person(uuid, uuid) from public, anon;
revoke execute on function get_my_managed_companies() from public, anon;
grant execute on function start_view_as_person(uuid, uuid) to authenticated;
grant execute on function get_my_managed_companies() to authenticated;
