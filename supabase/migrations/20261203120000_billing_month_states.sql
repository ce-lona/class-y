-- Gebündelter Monatsstatus für die Abrechnungsseite (useBillingMonth):
-- liefert in einer Abfrage je angefragtem Monat, ob Belege existieren (has_docs) und ob bei den
-- Gutschriften noch etwas offen ist (is_open: offene/unbezahlte Gutschriften, Korrekturwünsche
-- oder – sofern die Person Belege erstellen darf – noch nicht erstellte/geänderte/blockierte
-- Gutschriften in der Vorschau).
--
-- Ersetzt bis zu 39 einzelne Client-Abfragen (13 Monate × Dokumente + Vorschau + Status).

create or replace function get_billing_month_states(
  target_company_id uuid,
  p_months date[]
)
returns table (
  month date,
  has_docs boolean,
  is_open boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_can_preview boolean;
begin
  if not (can_read_company_billing(target_company_id)
          or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  v_can_preview := billing_can_issue(target_company_id, null);

  return query
    with req_months as (
      select distinct date_trunc('month', m)::date as m
      from unnest(coalesce(p_months, array[]::date[])) as m
      where m is not null
    ),
    doc_stats as (
      select
        rm.m,
        count(d.id) > 0 as has_docs,
        coalesce(
          bool_or(
            d.kind = 'credit_note'
            and (
              d.status in ('open', 'correction_requested')
              or (d.status in ('approved', 'auto_approved') and d.paid_at is null)
            )
          ),
          false
        ) as doc_open
      from req_months rm
      left join billing_documents d
        on d.company_id = target_company_id
       and d.month = rm.m
      group by rm.m
    )
    select
      ds.m as month,
      ds.has_docs,
      (
        ds.doc_open
        or (
          v_can_preview
          and not ds.doc_open
          and exists (
            select 1
            from billing_preview_rows(target_company_id, ds.m, null) p
            where p.kind = 'credit_note'
              and (
                coalesce(cardinality(p.skip_reasons), 0) > 0
                or p.change in ('new', 'changed')
              )
          )
        )
      ) as is_open
    from doc_stats ds
    order by ds.m;
end;
$$;

revoke all on function get_billing_month_states(uuid, date[]) from public, anon;
grant execute on function get_billing_month_states(uuid, date[]) to authenticated, service_role;
