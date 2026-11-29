-- Plattform-Übersicht (Redesign Phase 2): Kennzahlen je Company für Plattform-Admins.
--   open_approvals   offene Vertragsangebote von Studio-Admins + Kurstyp-Vorschläge/-Änderungen
--   overdue_courses  vergangene Plan-Termine der letzten 14 Tage ohne Erfassung
--   last_activity    jüngste Änderung (Company, Kurse erfasst, Verträge, Kurspläne)
-- Nur Plattform-Admins; Ausführung explizit für authenticated, Prüfung in der Funktion.

create or replace function get_platform_company_overview()
returns table (
  company_id uuid,
  studio_count int,
  trainer_count int,
  open_approvals int,
  overdue_courses int,
  last_activity timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;

  return query
    select
      c.id,
      (select count(*)::int from studios s where s.company_id = c.id),
      (select count(distinct ct.trainer_id)::int
         from contracts ct where ct.company_id = c.id and ct.status = 'active'),
      ((select count(*) from contracts ct
          where ct.company_id = c.id and ct.status = 'pending'
            and ct.approval_status = 'pending_approval')
       + (select count(*) from course_types t
          where t.company_id = c.id
            and (t.approval_status = 'pending_approval' or t.pending_change is not null)))::int,
      (select count(*)::int
         from get_company_monitoring(c.id, current_date - 14, current_date - 1) m
         where m.status = 'overdue'),
      greatest(
        c.created_at,
        (select max(cs.logged_at) from course_sessions cs
           join studios s on s.id = cs.studio_id where s.company_id = c.id),
        (select max(ct.created_at) from contracts ct where ct.company_id = c.id),
        (select max(cp.created_at) from course_plans cp
           join studios s on s.id = cp.studio_id where s.company_id = c.id)
      )
    from companies c;
end;
$$;

revoke execute on function get_platform_company_overview() from public, anon;
grant execute on function get_platform_company_overview() to authenticated;
