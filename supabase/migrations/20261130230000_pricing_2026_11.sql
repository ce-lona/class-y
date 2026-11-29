-- Neues Preismodell class-y (Entscheidung jd, 29.11.2026):
--   Grundgebühr 22 € inkl. 1 Studio (weitere Studios unverändert 19 €),
--   2,50 € je Person mit Beleg (Freelancer:innen mit Gutschrift, Angestellte mit Tätigkeitsnachweis),
--   1,25 € je angestellter Person ohne Beleg (nur Lohnliste).
-- Neue Standardwerte, bestehende Preiszeilen mit den alten Listenpreisen (29/19/4/2) ziehen mit.
-- beneFit MS1 und bene System: 12 % Rabatt bis einschließlich 12/2027, danach kein Folgerabatt.

alter table company_platform_pricing
  alter column base_fee set default 22,
  alter column freelancer_fee set default 2.50,
  alter column employee_fee set default 1.25;

update company_platform_pricing
set base_fee = 22, freelancer_fee = 2.50, employee_fee = 1.25, updated_at = now()
where base_fee = 29 and extra_studio_fee = 19 and freelancer_fee = 4 and employee_fee = 2;

-- bene System (5f5873e4-…) und beneFit MS1 (23463d1a-…)
update company_platform_pricing
set discount_percent = 12, discount_until = '2027-12-01', followup_discount_percent = 0, updated_at = now()
where company_id in ('5f5873e4-9e1f-4c15-9cf5-a67c28405872', '23463d1a-4ad1-4e4a-aa3e-777a713f1a9a');

create or replace function platform_invoice_compute(p_company_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_pricing company_platform_pricing;
  v_studios integer;
  v_freelancers integer;
  v_employees integer;
  v_statements integer := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(12, 2);
  v_discount_label text;
  v_discount_percent numeric(5, 2) := 0;
  v_discount numeric(12, 2) := 0;
  v_net numeric(12, 2);
begin
  select * into v_pricing from company_platform_pricing where company_id = p_company_id;
  if not found then
    v_pricing.base_fee := 22;
    v_pricing.extra_studio_fee := 19;
    v_pricing.freelancer_fee := 2.50;
    v_pricing.employee_fee := 1.25;
    v_pricing.discount_percent := 0;
    v_pricing.followup_discount_percent := 0;
  end if;

  select count(*)::integer into v_studios
  from studios where company_id = p_company_id and created_at::date <= v_month_end;

  select a.freelancers, a.employees into v_freelancers, v_employees
  from platform_invoice_active_people(p_company_id, v_month) a;

  v_lines := v_lines || jsonb_build_object(
    'key', 'base', 'quantity', 1, 'unit_price', v_pricing.base_fee, 'amount', v_pricing.base_fee);
  if v_studios > 1 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'extra_studios', 'quantity', v_studios - 1, 'unit_price', v_pricing.extra_studio_fee,
      'amount', round((v_studios - 1) * v_pricing.extra_studio_fee, 2));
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

  if v_pricing.discount_percent > 0
     and (v_pricing.discount_until is null or v_month <= v_pricing.discount_until) then
    v_discount_label := v_pricing.discount_label;
    v_discount_percent := v_pricing.discount_percent;
  elsif v_pricing.followup_discount_percent > 0 then
    v_discount_label := v_pricing.followup_discount_label;
    v_discount_percent := v_pricing.followup_discount_percent;
  end if;

  if v_discount_percent > 0 then
    v_discount := round(v_subtotal * v_discount_percent / 100, 2);
    v_lines := v_lines || jsonb_build_object(
      'key', 'discount', 'label', v_discount_label, 'percent', v_discount_percent,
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
