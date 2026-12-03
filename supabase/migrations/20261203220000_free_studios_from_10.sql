-- Deckel für weitere Studios: ab dem 10. Studio kostenlos (Entscheidung jd, 03.12.2026;
-- docs/pricing.md). Höchstens 8 bezahlte Zusatzstudios, Studio-Anteil also max. 22 + 8 × 9 = 94 €.
--
-- Neues Feld company_platform_pricing.free_studios_from: Studio-Nummer, ab der jedes weitere
-- kostenlos ist; null = kein Deckel. Standard 10, auch für bestehende Zeilen (Bestandskunden
-- bekommen den Deckel mit). Firmen ohne eigene Zeile rechnen ebenfalls mit 10.

alter table company_platform_pricing
  add column free_studios_from integer default 10
    check (free_studios_from is null or free_studios_from >= 2);

comment on column company_platform_pricing.free_studios_from is
  'Ab dieser Studio-Nummer kostet jedes weitere Studio nichts (null = kein Deckel).';

create or replace function platform_invoice_compute(p_company_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_pricing company_platform_pricing;
  v_studios integer;
  v_paid_studios integer;
  v_freelancers integer;
  v_employees integer;
  v_statements integer := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(12, 2);
  v_discount_label text;
  v_discount_percent numeric(5, 2) := 0;
  v_discount_base_only boolean := false;
  v_discount numeric(12, 2) := 0;
  v_net numeric(12, 2);
begin
  select * into v_pricing from company_platform_pricing where company_id = p_company_id;
  if not found then
    v_pricing.base_fee := 22;
    v_pricing.extra_studio_fee := 9;
    v_pricing.free_studios_from := 10;
    v_pricing.freelancer_fee := 2.50;
    v_pricing.employee_fee := 1.25;
    v_pricing.freelancer_min_net := 50;
    v_pricing.discount_percent := 0;
    v_pricing.followup_discount_percent := 0;
    v_pricing.discount_base_only := false;
  end if;

  select count(*)::integer into v_studios
  from studios where company_id = p_company_id and created_at::date <= v_month_end;

  select a.freelancers, a.employees into v_freelancers, v_employees
  from platform_invoice_active_people(p_company_id, v_month) a;

  v_lines := v_lines || jsonb_build_object(
    'key', 'base', 'quantity', 1, 'unit_price', v_pricing.base_fee, 'amount', v_pricing.base_fee);
  -- Deckel: ab Studio Nr. free_studios_from kostet jedes weitere nichts (null = kein Deckel).
  v_paid_studios := greatest(0, case when v_pricing.free_studios_from is null then v_studios
                                     else least(v_studios, v_pricing.free_studios_from - 1) end - 1);
  if v_paid_studios > 0 and v_pricing.extra_studio_fee > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'extra_studios', 'quantity', v_paid_studios, 'unit_price', v_pricing.extra_studio_fee,
      'amount', round(v_paid_studios * v_pricing.extra_studio_fee, 2));
  end if;
  if v_freelancers > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'freelancers', 'quantity', v_freelancers, 'unit_price', v_pricing.freelancer_fee,
      'amount', round(v_freelancers * v_pricing.freelancer_fee, 2));
  end if;
  -- Angestellte mit eigenem Beleg (Tätigkeitsnachweis) kosten wie eine Gutschrift.
  v_statements := least(platform_invoice_statement_people(p_company_id, v_month), v_employees);
  if v_employees - v_statements > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'employees', 'quantity', v_employees - v_statements, 'unit_price', v_pricing.employee_fee,
      'amount', round((v_employees - v_statements) * v_pricing.employee_fee, 2));
  end if;
  if v_statements > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'employees_statement', 'quantity', v_statements, 'unit_price', v_pricing.freelancer_fee,
      'amount', round(v_statements * v_pricing.freelancer_fee, 2));
  end if;

  select coalesce(sum((l->>'amount')::numeric), 0) into v_subtotal from jsonb_array_elements(v_lines) l;

  if v_pricing.company_id is not null and v_month >= v_pricing.billing_start then
    if v_pricing.discount_percent > 0
       and (v_pricing.discount_until is null or v_month <= v_pricing.discount_until) then
      v_discount_label := v_pricing.discount_label;
      v_discount_percent := v_pricing.discount_percent;
      v_discount_base_only := v_pricing.discount_base_only;
    elsif v_pricing.followup_discount_percent > 0 then
      v_discount_label := v_pricing.followup_discount_label;
      v_discount_percent := v_pricing.followup_discount_percent;
    end if;
  end if;

  if v_discount_percent > 0 then
    v_discount := round(
      case when v_discount_base_only then v_pricing.base_fee else v_subtotal end * v_discount_percent / 100, 2);
    v_lines := v_lines || jsonb_build_object(
      'key', 'discount', 'label', v_discount_label, 'percent', v_discount_percent,
      'base_only', v_discount_base_only,
      'quantity', 1, 'unit_price', -v_discount, 'amount', -v_discount);
  end if;

  v_net := v_subtotal - v_discount;

  return jsonb_build_object(
    'company_id', p_company_id,
    'period_month', v_month,
    'period_from', v_month,
    'period_to', v_month_end,
    'pricing_configured', v_pricing.company_id is not null,
    'billing_start', v_pricing.billing_start,
    'counts', jsonb_build_object(
      'studios', v_studios, 'freelancers', v_freelancers, 'employees', v_employees,
      'employees_statement', v_statements),
    'lines', v_lines,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'net', v_net,
    'vat', 0,
    'total', v_net
  );
end;
$$;

revoke all on function platform_invoice_compute(uuid, date) from public, anon, authenticated;

create or replace function get_company_platform_pricing(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pricing company_platform_pricing;
  v_month date := date_trunc('month', current_date)::date;
  v_active boolean;
  v_first boolean;
begin
  if not can_read_company_billing(p_company_id) then
    raise exception 'not_authorized';
  end if;

  select * into v_pricing from company_platform_pricing where company_id = p_company_id;
  if not found then
    return jsonb_build_object(
      'configured', false, 'base_fee', 22, 'extra_studio_fee', 9, 'free_studios_from', 10, 'freelancer_fee', 2.50,
      'employee_fee', 1.25, 'freelancer_min_net', coalesce((select i.freelancer_min_net from platform_invoice_issuer i where i.id), 50), 'discount_percent', 0, 'discount_label', null,
      'discount_until', null, 'discount_base_only', false, 'followup_discount_percent', 0, 'billing_start', null);
  end if;

  v_active := v_month >= v_pricing.billing_start;
  v_first := v_active
    and v_pricing.discount_percent > 0
    and (v_pricing.discount_until is null or v_month <= v_pricing.discount_until);

  return jsonb_build_object(
    'configured', true,
    'base_fee', v_pricing.base_fee,
    'extra_studio_fee', v_pricing.extra_studio_fee,
    'free_studios_from', v_pricing.free_studios_from,
    'freelancer_fee', v_pricing.freelancer_fee,
    'employee_fee', v_pricing.employee_fee,
    'freelancer_min_net', coalesce(v_pricing.freelancer_min_net, (select i.freelancer_min_net from platform_invoice_issuer i where i.id), 50),
    'freelancer_min_net_custom', v_pricing.freelancer_min_net is not null,
    'billing_start', v_pricing.billing_start,
    'discount_percent', case when v_first then v_pricing.discount_percent
                             when v_active then v_pricing.followup_discount_percent
                             else 0 end,
    'discount_label', case when v_first then v_pricing.discount_label
                           when v_active and v_pricing.followup_discount_percent > 0 then v_pricing.followup_discount_label end,
    'discount_until', case when v_first then v_pricing.discount_until end,
    'discount_base_only', v_first and v_pricing.discount_base_only,
    'followup_discount_percent', case when v_first then v_pricing.followup_discount_percent else 0 end
  );
end;
$$;

revoke all on function get_company_platform_pricing(uuid) from public, anon;
grant execute on function get_company_platform_pricing(uuid) to authenticated;

notify pgrst, 'reload schema';
