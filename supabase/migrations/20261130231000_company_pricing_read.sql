-- Firmen sehen ihre eigenen class-y-Preise samt Rabatt (Einstellungen › Abrechnung, Nutzungsgebühren).
-- Nur lesend für Company-Admins und Buchhaltung; ändern weiterhin nur Plattform-Admins.
-- Rabatt wie in platform_invoice_compute: bis einschließlich discount_until der erste Rabatt,
-- danach der Folgerabatt.

create function get_company_platform_pricing(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pricing company_platform_pricing;
  v_month date := date_trunc('month', current_date)::date;
  v_first boolean;
begin
  if not can_read_company_billing(p_company_id) then
    raise exception 'not_authorized';
  end if;

  select * into v_pricing from company_platform_pricing where company_id = p_company_id;
  if not found then
    return jsonb_build_object(
      'configured', false, 'base_fee', 22, 'extra_studio_fee', 19, 'freelancer_fee', 2.50,
      'employee_fee', 1.25, 'discount_percent', 0, 'discount_label', null, 'discount_until', null,
      'followup_discount_percent', 0, 'billing_start', null);
  end if;

  v_first := v_pricing.discount_percent > 0
    and (v_pricing.discount_until is null or v_month <= v_pricing.discount_until);

  return jsonb_build_object(
    'configured', true,
    'base_fee', v_pricing.base_fee,
    'extra_studio_fee', v_pricing.extra_studio_fee,
    'freelancer_fee', v_pricing.freelancer_fee,
    'employee_fee', v_pricing.employee_fee,
    'billing_start', v_pricing.billing_start,
    -- aktuell gültiger Rabatt
    'discount_percent', case when v_first then v_pricing.discount_percent
                             else v_pricing.followup_discount_percent end,
    'discount_label', case when v_first then v_pricing.discount_label
                           when v_pricing.followup_discount_percent > 0 then v_pricing.followup_discount_label end,
    'discount_until', case when v_first then v_pricing.discount_until end,
    'followup_discount_percent', case when v_first then v_pricing.followup_discount_percent else 0 end
  );
end;
$$;

revoke all on function get_company_platform_pricing(uuid) from public, anon;
grant execute on function get_company_platform_pricing(uuid) to authenticated, service_role;
