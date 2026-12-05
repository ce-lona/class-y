-- Überweisung: offene Differenzen aus Vormonaten in die nächste Überweisung.
--
-- Bisher berechnete die Überweisung nur die Belege des gewählten Monats. Wurde eine schon bezahlte
-- Gutschrift korrigiert (Storno + neue Gutschrift), blieb die Differenz im alten Monat stehen; ein
-- negativer Rest („Überzahlung“) wartete dort für immer, obwohl das PDF (paymentReplacedNegative)
-- die Verrechnung mit der nächsten Abrechnung zusagt.
--
-- Neu: „Verrechnungsposten“ sind unbezahlte Stornos bezahlter Gutschriften (cancels_paid) und die
-- unbezahlten Gutschriften derselben Person, desselben Monats und Zwecks, die zusammen mit so einem
-- Storno entstanden sind (neue Gutschrift nach Korrektur). Sie gehören in die Überweisung des
-- neuesten Abrechnungsmonats der Firma:
--   * Abfrage für den neuesten Monat: zusätzlich alle offenen Verrechnungsposten aus früheren
--     Monaten, markiert mit from_month (Monat des Belegs).
--   * Abfrage für einen älteren Monat: dessen offene Verrechnungsposten fehlen (sie stehen schon in
--     der neuesten Überweisung), bezahlte bleiben sichtbar.
-- lib/paymentRun.ts verrechnet je Person: positive Differenz → Überweisung (auch ohne neue
-- Gutschrift), negative nur gegen eine positive Gutschrift, sonst wartet sie weiter.
-- „Als bezahlt markieren“ (mark_billing_documents_paid) markiert die Belege aus Vormonaten mit.

drop function if exists get_payment_documents(uuid, date);
create function get_payment_documents(target_company_id uuid, p_month date)
returns table (
  id uuid,
  trainer_id uuid,
  trainer_name text,
  kind text,
  purpose text,
  number text,
  status text,
  issue_date date,
  review_due date,
  gross numeric,
  iban text,
  cancels_id uuid,
  cancels_paid boolean,
  paid_at timestamptz,
  open_corrections integer,
  from_month date
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_latest date;
begin
  if not billing_can_read_payments(target_company_id) then
    raise exception 'not_authorized';
  end if;

  select max(b.month) into v_latest
  from billing_documents b
  where b.company_id = target_company_id and b.kind in ('credit_note', 'cancellation');

  return query
    with docs as (
      select d.*, (o.paid_at is not null) as orig_paid
      from billing_documents d
      left join billing_documents o on o.id = d.cancels_id
      where d.company_id = target_company_id
        and d.kind in ('credit_note', 'cancellation')
        and d.month <= v_month
    ),
    tagged as (
      select x.*,
             x.paid_at is null and (
               (x.kind = 'cancellation' and x.orig_paid)
               or (x.kind = 'credit_note'
                   and x.status in ('open', 'approved', 'auto_approved', 'correction_requested')
                   and exists (
                     select 1 from docs c
                     where c.kind = 'cancellation' and c.orig_paid and c.paid_at is null
                       and c.trainer_id = x.trainer_id and c.month = x.month and c.purpose = x.purpose
                   ))
             ) as is_offset
      from docs x
    )
    select t.id, t.trainer_id, t.snapshot -> 'recipient' ->> 'name', t.kind, t.purpose, t.number,
           t.status, t.issue_date, t.review_due, t.gross, t.snapshot -> 'recipient' ->> 'iban',
           t.cancels_id, t.orig_paid, t.paid_at,
           (select count(*)::integer from billing_comments c
            where c.document_id = t.id and c.kind = 'correction_request' and c.resolved_at is null),
           case when t.month < v_month then t.month end
    from tagged t
    where (t.month = v_month and not (t.is_offset and v_month < v_latest))
       or (t.month < v_month and t.is_offset and v_month = v_latest)
    order by t.snapshot -> 'recipient' ->> 'name', t.month, t.created_at;
end;
$$;

revoke all on function get_payment_documents(uuid, date) from public, anon;
grant execute on function get_payment_documents(uuid, date) to authenticated, service_role;

notify pgrst, 'reload schema';
