-- „Als Person ansehen“: Firmen-Daten so begrenzen, wie die angesehene Person sie sieht.
--
-- Bisher lieferten die Firmen-Lesefunktionen Plattform-Admins immer alles (is_platform_admin()),
-- auch während einer Personen-Ansicht. Bei Studio-Admins (Kurskoordination) zeigte die Ansicht
-- deshalb Daten aller Studios, wo die Person nur ihre eigenen sieht.
--
-- Jetzt gilt während einer Personen-Ansicht:
--   • Die Rollen-Prüfungen (is_company_admin, is_company_coordinator, is_studio_coordinator,
--     is_company_bookkeeper, coordinator_can_access_contract) prüfen die angesehene Person
--     (effective_user_id() statt auth.uid()).
--   • Die Firmen-Lesefunktionen unten behandeln die Plattform-Admin nicht mehr als Plattform-Admin
--     (acts_as_platform_admin()) und lesen „ich“ als die angesehene Person. Sie liefern also genau
--     das, was die Person selbst bekäme.
-- Außerhalb einer Personen-Ansicht ist effective_user_id() = auth.uid() und
-- acts_as_platform_admin() = is_platform_admin(): für alle anderen ändert sich nichts.
-- Tabellen-Policies behalten den Plattform-Zugriff (is_platform_admin()), damit Plattform-Seiten
-- und die Trainer-Sicht weiter funktionieren. Schreiben bleibt während der Ansicht gesperrt.

create or replace function acts_as_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select is_platform_admin() and effective_user_id() is not distinct from auth.uid();
$$;

comment on function acts_as_platform_admin() is
  'Plattform-Admin, die gerade nicht „Als Person ansehen“ nutzt. In Firmen-Lesefunktionen statt is_platform_admin().';

do $$
declare
  -- Rollen-Prüfungen: nur auth.uid() → effective_user_id().
  v_roles text[] := array[
    'is_company_admin',
    'is_company_coordinator',
    'is_studio_coordinator',
    'is_company_bookkeeper',
    'coordinator_can_access_contract'
  ];
  -- Firmen-Lesefunktionen: zusätzlich is_platform_admin() → acts_as_platform_admin().
  v_reads text[] := array[
    'get_company_team',
    'get_company_people',
    'get_company_contracts',
    'get_company_coordinators',
    'get_company_active_trainers',
    'get_company_colleagues',
    'get_company_monitoring',
    'get_company_open_substitutions',
    'get_course_reviews',
    'get_plan_slots_detailed',
    'get_studio_admin_permissions',
    'get_company_billing_settings',
    'get_billing_comments',
    'billing_can_issue'
  ];
  v_fn record;
  v_def text;
  v_seen text[] := '{}';
begin
  for v_fn in
    select p.oid, p.proname, p.prosecdef, p.provolatile
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (v_roles || v_reads)
  loop
    -- effective_user_id() ist nur für security-definer-Funktionen ausführbar.
    if not v_fn.prosecdef then
      raise exception 'view_as_person_scope: % ist nicht security definer', v_fn.proname;
    end if;
    -- Nur Lesefunktionen: Schreibpfade bleiben bei der eingeloggten Person.
    if v_fn.provolatile = 'v' then
      raise exception 'view_as_person_scope: % ist nicht stable', v_fn.proname;
    end if;
    v_def := pg_get_functiondef(v_fn.oid);
    if v_fn.proname = any (v_reads) then
      if position('is_platform_admin()' in v_def) = 0 then
        raise exception 'view_as_person_scope: % enthält kein is_platform_admin()', v_fn.proname;
      end if;
      v_def := replace(v_def, 'is_platform_admin()', 'acts_as_platform_admin()');
    elsif position('auth.uid()' in v_def) = 0 then
      raise exception 'view_as_person_scope: % enthält kein auth.uid()', v_fn.proname;
    end if;
    execute replace(v_def, 'auth.uid()', 'effective_user_id()');
    v_seen := v_seen || v_fn.proname::text;
  end loop;

  if exists (select 1 from unnest(v_roles || v_reads) n where n <> all (v_seen)) then
    raise exception 'view_as_person_scope: nicht alle Funktionen gefunden (%)', v_seen;
  end if;
end;
$$;

revoke execute on function acts_as_platform_admin() from public, anon, authenticated;
