-- Elektronische Adressen (BT-34 / BT-49) für ZUGFeRD 2.3 / EN 16931 im Beleg-Snapshot:
--   - issuer.invoice_email (companies.invoice_email → Buyer BT-49, schemeID="EM")
--   - recipient.email (auth.users.email → Seller BT-34, schemeID="EM")
--
-- Bestehende unveränderliche Belege bleiben unverändert (guard_billing_documents);
-- der ZUGFeRD-XML-Generator lässt BT-34 / BT-49 bei älteren Snapshots ohne diese Felder
-- regelkonform weg (im Profil EN 16931 optional).

create or replace function billing_issuer_snapshot(p_company_id uuid)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'name', c.name, 'street', c.street, 'house_number', c.house_number,
    'postal_code', c.postal_code, 'city', c.city, 'country', c.country,
    'legal_name', c.legal_name, 'legal_form', c.legal_form,
    'registered_office', c.registered_office,
    'register_court', c.register_court, 'register_number', c.register_number,
    'managing_directors', c.managing_directors, 'vat_id', c.vat_id,
    'invoice_email', c.invoice_email)
  from companies c
  where c.id = p_company_id;
$$;

revoke all on function billing_issuer_snapshot(uuid) from public, anon, authenticated;

create or replace function billing_document_snapshot(
  p_company_id uuid, p_month date, p_studio_id uuid, p_trainer_id uuid, p_kind text, p_purpose text,
  p_employment_type text, p_kleinunternehmer boolean, p_lines jsonb, p_fixed_amount numeric,
  p_course_count integer, p_minutes integer, p_extras jsonb
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_settings company_billing_settings := billing_settings_for(p_company_id);
  v_studio_name text;
  v_profile profiles%rowtype;
  v_email text;
  v_details trainer_billing_details%rowtype;
  v_contract contracts%rowtype;
  v_snapshot jsonb;
  r record;
begin
  select name into v_studio_name from studios where id = p_studio_id;
  select * into v_profile from profiles where id = p_trainer_id;
  select nullif(lower(btrim(email)), '') into v_email from auth.users where id = p_trainer_id;
  select * into v_details from trainer_billing_details where user_id = p_trainer_id;
  v_contract := billing_month_contract(p_company_id, p_trainer_id, p_kind, v_month);
  select p_employment_type as employment_type, p_kleinunternehmer as kleinunternehmer,
         p_lines as lines, p_fixed_amount as fixed_amount, p_course_count as course_count,
         p_minutes as minutes, p_extras as extras, p_purpose as purpose
  into r;

    v_snapshot := jsonb_build_object(
      'issuer', billing_issuer_snapshot(p_company_id),
      'recipient', jsonb_build_object(
        'name', v_profile.full_name, 'street', v_profile.street,
        'house_number', v_profile.house_number, 'postal_code', v_profile.postal_code,
        'city', v_profile.city, 'country', v_profile.country,
        'email', v_email,
        'tax_number', v_details.tax_number, 'vat_id', v_details.vat_id, 'iban', v_details.iban,
        'kleinunternehmer', r.kleinunternehmer,
        'company_name', case when p_kind = 'credit_note' then v_details.company_name end),
      'studio_name', v_studio_name,
      'employment_type', coalesce(r.employment_type, v_contract.employment_type),
      'rate_model', v_contract.rate_model,
      'rate_amount', v_contract.rate_amount,
      'consent_at', v_contract.credit_note_consent_at,
      'period_from', v_month,
      'period_to', (v_month + interval '1 month' - interval '1 day')::date,
      'payment_due', current_date + v_settings.payment_days,
      'payment_days', v_settings.payment_days,
      'lines', r.lines,
      'fixed_amount', r.fixed_amount,
      'course_count', r.course_count,
      'minutes', r.minutes
    );
    if r.extras <> '{}'::jsonb then
      v_snapshot := v_snapshot || jsonb_build_object('extras', r.extras);
    end if;
    if r.purpose <> 'courses' then
      v_snapshot := v_snapshot || jsonb_build_object('purpose', r.purpose);
    end if;

  return v_snapshot;
end;
$$;

revoke all on function billing_document_snapshot(
  uuid, date, uuid, uuid, text, text, text, boolean, jsonb, numeric, integer, integer, jsonb
) from public, anon, authenticated;

notify pgrst, 'reload schema';
