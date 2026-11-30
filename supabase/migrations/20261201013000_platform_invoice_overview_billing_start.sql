-- Übersicht der class-y-Rechnungen: Monate vor dem Abrechnungsbeginn einer Company nicht mehr als
-- „noch nicht erstellt“ führen.
--
-- Bisher lieferte get_platform_invoice_overview jede Company für jeden Monat. Für Bestandskunden mit
-- Abrechnungsbeginn 01/2027 erschien deshalb z. B. „Rechnungen Oktober 2026: 2 noch nicht erstellt“
-- in „Zu prüfen“ und in „Ausstehend“, obwohl issue_platform_invoice diese Monate ohnehin mit
-- before_billing_start ablehnt. Jetzt fehlt eine Company mit hinterlegten Preisen in Monaten vor
-- ihrem billing_start, außer es gibt (wider Erwarten) schon eine gültige Rechnung für den Monat.
-- Companies ohne Preise bleiben drin (Hinweis „Preise fehlen“).

create or replace function get_platform_invoice_overview(p_month date)
returns table (
  company_id uuid,
  company_name text,
  studio_code text,
  pricing_configured boolean,
  preview_total numeric,
  freelancers integer,
  employees integer,
  studios integer,
  invoice_id uuid,
  invoice_number text,
  invoice_status text,
  invoice_total numeric,
  open_requests integer
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;

  return query
  select c.id, c.name, c.studio_code,
         (pc.p->>'pricing_configured')::boolean,
         (pc.p->>'total')::numeric,
         (pc.p->'counts'->>'freelancers')::integer,
         (pc.p->'counts'->>'employees')::integer,
         (pc.p->'counts'->>'studios')::integer,
         i.id, i.number, i.status, i.total,
         (select count(*)::integer from platform_invoice_correction_requests r
          where r.invoice_id = i.id and r.status = 'open')
  from companies c
  cross join lateral (select platform_invoice_compute(c.id, v_month) as p) pc
  left join platform_invoices i
    on i.company_id = c.id and i.period_month = v_month and i.kind = 'invoice' and i.status <> 'cancelled'
  where (c.deletion_scheduled_for is null or c.deletion_scheduled_for > current_date)
    and (i.id is not null
         or not (pc.p->>'pricing_configured')::boolean
         or v_month >= (pc.p->>'billing_start')::date)
  order by c.name;
end;
$$;

revoke all on function get_platform_invoice_overview(date) from public, anon;
grant execute on function get_platform_invoice_overview(date) to authenticated;
