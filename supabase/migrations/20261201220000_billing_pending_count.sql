-- Zähler „Abrechnung“ in der Sidebar: wie viele Belege sind in der Firma zu erstellen oder zu prüfen?
--
-- Zählt je Monat, Person, Belegart und Zweck einmal (letzte 12 abgeschlossene Monate):
--   new      Gutschrift/Tätigkeitsnachweis neu zu erstellen (Stammdaten vollständig)
--   changed  Korrektur zu erstellen (Kurse nach dem Erstellen geändert)
--   request  offener Korrekturwunsch, für den noch keine Korrektur ansteht
-- Nicht gezählt: laufender Monat, Personen mit fehlenden Stammdaten (skip_reasons), Belege in
-- Prüfung oder mit offener Zahlung, Tätigkeitsnachweise wenn ausgeschaltet. Bei automatischer
-- Erstellung zählen neue Belege des Vormonats erst ab dem Stichtag (der Lauf erstellt sie sonst).
-- Ohne Recht zum Erstellen (Buchhaltung, Kurskoordination ohne Recht): leeres Ergebnis.

create or replace function get_billing_pending_count(target_company_id uuid, p_today date default current_date)
returns table (month date, kind text, category text, count integer)
language sql stable security definer set search_path = public as $$
  with settings as (
    select coalesce(s.mode, 'manual') as mode,
           coalesce(s.run_day, 1) as run_day,
           coalesce(s.employee_statements, false) as statements
    from (select 1) one
    left join company_billing_settings s on s.company_id = target_company_id
  ),
  bounds as (
    select greatest(
             (date_trunc('month', p_today) - interval '12 months')::date,
             date_trunc('month', least(
               (select c.created_at::date from companies c where c.id = target_company_id),
               (select min(k.valid_from) from contracts k where k.company_id = target_company_id)
             ))::date
           ) as first_month,
           (date_trunc('month', p_today) - interval '1 month')::date as last_month
  ),
  months as (
    select g::date as m
    from bounds b, generate_series(b.first_month, b.last_month, interval '1 month') g
    where billing_can_issue(target_company_id, null)
  ),
  preview as (
    select mo.m, p.kind, p.trainer_id, p.purpose, p.change
    from months mo
    cross join lateral billing_preview_rows(target_company_id, mo.m, null) p
    cross join settings st
    where coalesce(cardinality(p.skip_reasons), 0) = 0
      and p.change in ('new', 'changed')
      and (p.kind = 'credit_note' or (p.kind = 'statement' and st.statements))
      and not (p.change = 'new' and st.mode = 'scheduled'
               and mo.m = (date_trunc('month', p_today) - interval '1 month')::date
               and extract(day from p_today)::integer < st.run_day)
  ),
  requests as (
    select d.month as m, d.kind, d.trainer_id, d.purpose
    from billing_documents d
    join months mo on mo.m = d.month
    cross join settings st
    where d.company_id = target_company_id
      and d.status = 'correction_requested'
      and (d.kind = 'credit_note' or (d.kind = 'statement' and st.statements))
      and not exists (
        select 1 from preview p
        where p.m = d.month and p.kind = d.kind and p.trainer_id = d.trainer_id and p.purpose = d.purpose
      )
  ),
  items as (
    select p.m, p.kind, p.change as category, p.trainer_id, p.purpose from preview p
    union
    select r.m, r.kind, 'request', r.trainer_id, r.purpose from requests r
  )
  select i.m, i.kind, i.category, count(*)::integer
  from items i
  group by i.m, i.kind, i.category
  order by i.m, i.kind, i.category;
$$;

revoke all on function get_billing_pending_count(uuid, date) from public, anon;
grant execute on function get_billing_pending_count(uuid, date) to authenticated, service_role;
