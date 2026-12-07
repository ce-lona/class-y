-- class-y-Rechnungen: Nachberechnung auf der nächsten Rechnung statt Monatssperre
-- (Entscheidung jd, 07.12.2026; AGB § 6 Abs. 4; Prototyp design/prototypes/nachberechnung-folgerechnung.html).
--
-- 1. Die Monatssperre aus 20261130160000 entfällt: Trigger auf course_sessions, billing_documents und
--    contracts samt Prüffunktionen werden entfernt. Abgerechnete Monate bleiben bearbeitbar.
--    (Die Sperre abgerechneter Kurse gegenüber Gutschriften, course_session_billed, bleibt.)
-- 2. Nachberechnung: Beim Berechnen einer Rechnung für Monat N wird jeder früher abgerechnete Monat M
--    (gültige Rechnung, M < N) neu gezählt, je Art: freiberuflich, angestellt, angestellt mit
--    Tätigkeitsnachweis. Liegt die Zahl über dem Stand der Rechnung plus den Nachberechnungen, die
--    schon auf anderen gültigen Rechnungen stehen, kommt die Differenz als Position
--    key = 'adjustment' auf die Rechnung N.
--      • Nur nach oben. Weniger Personen werden nicht automatisch gutgeschrieben (weiter über
--        „Korrektur anfragen“). Durch die Summe der bisherigen Nachberechnungen gilt je Monat der
--        höchste schon berechnete Stand: Weg- und Wiederkommen kostet nicht doppelt.
--      • Preis wie auf der Ursprungsrechnung (Einzelpreis der Position, prozentualer Rabatt, wenn er
--        nicht nur auf die Grundgebühr galt), sonst aktueller Preis.
--      • Bezug über die Rechnungs-ID: Wird die Rechnung für M storniert und neu ausgestellt, zählt
--        die neue Rechnung ohnehin alles, alte Nachberechnungen dazu zählen nicht mehr.
--      • Wird eine Rechnung mit Nachberechnung storniert, ist die Differenz wieder offen.
--      • Rechnung N selbst zählt beim Neuberechnen von N nicht mit (Vorschau/Neuausstellung zeigen
--        dieselbe Nachberechnung wieder), Rechnungen anderer Monate schon (keine Doppelberechnung).
--    Technisch: Die bisherige Berechnung heißt jetzt platform_invoice_compute_base; die neue
--    platform_invoice_compute hängt die Nachberechnung an. Preisänderungen künftig in _base.
-- 3. get_company_platform_invoice_adjustments(company): offene Nachberechnung für die Firma
--    (Hinweis unter Abrechnung › Nutzungsgebühren).

-- ─────────────────────────────────────────────────────────────────
-- 1. SPERRE ENTFERNEN
-- ─────────────────────────────────────────────────────────────────
drop trigger if exists course_sessions_platform_invoice_lock on course_sessions;
drop trigger if exists billing_documents_platform_invoice_lock on billing_documents;
drop trigger if exists contracts_platform_invoice_lock on contracts;
drop function if exists platform_invoice_lock_course_sessions();
drop function if exists platform_invoice_lock_billing_documents();
drop function if exists platform_invoice_lock_contracts();
drop function if exists platform_invoice_lock_check(uuid, date);

-- ─────────────────────────────────────────────────────────────────
-- 2. NACHBERECHNUNG
-- ─────────────────────────────────────────────────────────────────
alter function platform_invoice_compute(uuid, date) rename to platform_invoice_compute_base;

-- Positionen der Nachberechnung. p_for_month = Monat der Rechnung, die gerade berechnet wird;
-- null = alles, was noch auf keiner gültigen Rechnung steht (Anzeige für die Firma).
create or replace function platform_invoice_adjustment_lines(p_company_id uuid, p_for_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_for date := date_trunc('month', p_for_month)::date;
  v_pricing company_platform_pricing;
  v_inv platform_invoices;
  v_lines jsonb := '[]'::jsonb;
  v_employees integer;
  v_now jsonb;
  v_billed jsonb;
  v_done jsonb;
  v_pct numeric;
  v_kind text;
  v_delta integer;
  v_unit numeric(12, 2);
begin
  select * into v_pricing from company_platform_pricing where company_id = p_company_id;

  for v_inv in
    select * from platform_invoices
    where company_id = p_company_id and kind = 'invoice' and status <> 'cancelled'
      and (v_for is null or period_month < v_for)
    order by period_month
  loop
    -- Stand heute
    select a.freelancers, a.employees into v_delta, v_employees
    from platform_invoice_active_people(p_company_id, v_inv.period_month) a;
    v_now := jsonb_build_object('freelancers', v_delta);
    v_delta := least(platform_invoice_statement_people(p_company_id, v_inv.period_month), v_employees);
    v_now := v_now || jsonb_build_object('employees_statement', v_delta, 'employees', v_employees - v_delta);

    -- Stand der Rechnung
    v_billed := jsonb_build_object(
      'freelancers', coalesce((v_inv.snapshot->'counts'->>'freelancers')::integer, 0),
      'employees_statement', coalesce((v_inv.snapshot->'counts'->>'employees_statement')::integer, 0),
      'employees', coalesce((v_inv.snapshot->'counts'->>'employees')::integer, 0)
                   - coalesce((v_inv.snapshot->'counts'->>'employees_statement')::integer, 0));

    -- Schon nachberechnet (auf gültigen Rechnungen anderer Monate)
    select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) into v_done
    from (
      select l->>'person_kind' as k, sum((l->>'quantity')::integer) as n
      from platform_invoices i, jsonb_array_elements(i.snapshot->'lines') l
      where i.company_id = p_company_id and i.kind = 'invoice' and i.status <> 'cancelled'
        and (v_for is null or i.period_month <> v_for)
        and l->>'key' = 'adjustment'
        and l->>'adjusts_invoice_id' = v_inv.id::text
      group by 1
    ) s;

    -- Prozentualer Rabatt der Ursprungsrechnung (nicht: nur Grundgebühr)
    select coalesce(max((l->>'percent')::numeric), 0) into v_pct
    from jsonb_array_elements(v_inv.snapshot->'lines') l
    where l->>'key' = 'discount' and not coalesce((l->>'base_only')::boolean, false);

    foreach v_kind in array array['freelancers', 'employees', 'employees_statement'] loop
      v_delta := (v_now->>v_kind)::integer
                 - (v_billed->>v_kind)::integer
                 - coalesce((v_done->>v_kind)::integer, 0);
      continue when v_delta <= 0;

      select (l->>'unit_price')::numeric into v_unit
      from jsonb_array_elements(v_inv.snapshot->'lines') l
      where l->>'key' = v_kind
      limit 1;
      if v_unit is null then
        v_unit := case when v_kind = 'employees' then coalesce(v_pricing.employee_fee, 1.25)
                       else coalesce(v_pricing.freelancer_fee, 2.50) end;
      end if;
      v_unit := round(v_unit * (100 - v_pct) / 100, 2);

      v_lines := v_lines || jsonb_build_object(
        'key', 'adjustment',
        'person_kind', v_kind,
        'period_month', v_inv.period_month,
        'adjusts_invoice_id', v_inv.id,
        'adjusts_number', v_inv.number,
        'billed', (v_billed->>v_kind)::integer + coalesce((v_done->>v_kind)::integer, 0),
        'current', (v_now->>v_kind)::integer,
        'quantity', v_delta,
        'unit_price', v_unit,
        'amount', round(v_delta * v_unit, 2));
    end loop;
  end loop;

  return v_lines;
end;
$$;

revoke all on function platform_invoice_adjustment_lines(uuid, date) from public, anon, authenticated;

create or replace function platform_invoice_compute(p_company_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_result jsonb := platform_invoice_compute_base(p_company_id, p_month);
  v_adjust jsonb := platform_invoice_adjustment_lines(p_company_id, date_trunc('month', p_month)::date);
  v_amount numeric(12, 2);
begin
  if jsonb_array_length(v_adjust) = 0 then
    return v_result || jsonb_build_object('adjustment', 0);
  end if;
  select coalesce(sum((l->>'amount')::numeric), 0) into v_amount from jsonb_array_elements(v_adjust) l;

  return v_result || jsonb_build_object(
    -- Nachberechnung nach den regulären Positionen, Rabattzeile bleibt am Ende.
    'lines', coalesce((select jsonb_agg(l order by o) from jsonb_array_elements(v_result->'lines') with ordinality x(l, o)
                       where l->>'key' <> 'discount'), '[]'::jsonb)
             || v_adjust
             || coalesce((select jsonb_agg(l order by o) from jsonb_array_elements(v_result->'lines') with ordinality x(l, o)
                          where l->>'key' = 'discount'), '[]'::jsonb),
    'adjustment', v_amount,
    'subtotal', (v_result->>'subtotal')::numeric + v_amount,
    'net', (v_result->>'net')::numeric + v_amount,
    'total', (v_result->>'total')::numeric + v_amount);
end;
$$;

revoke all on function platform_invoice_compute(uuid, date) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 3. ANZEIGE FÜR DIE FIRMA
-- ─────────────────────────────────────────────────────────────────
create or replace function get_company_platform_invoice_adjustments(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not can_read_company_billing(p_company_id) then
    raise exception 'not_authorized';
  end if;
  return platform_invoice_adjustment_lines(p_company_id, null);
end;
$$;

revoke all on function get_company_platform_invoice_adjustments(uuid) from public, anon;
grant execute on function get_company_platform_invoice_adjustments(uuid) to authenticated;

notify pgrst, 'reload schema';
