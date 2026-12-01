-- Firmenname (Firmierung) für Freelancer:innen, optional: z. B. „Muster.Fit GmbH“. Steht auf der
-- Gutschrift über dem Namen der Person (leistendes Unternehmen). Nur für Gutschriften, nicht für
-- Tätigkeitsnachweise. Pflegen können ihn die Person selbst (Profil › Stammdaten) und die Firma
-- (Personal › Person › Stammdaten).

alter table trainer_billing_details
  add column company_name text
  constraint trainer_billing_details_company_name_length check (char_length(company_name) <= 200);

-- Normalisieren (leer → null) und als Stammdaten-Änderung zählen.
create or replace function track_billing_details()
returns trigger language plpgsql set search_path = public as $$
begin
  new.tax_number := nullif(trim(new.tax_number), '');
  new.vat_id := nullif(upper(replace(trim(new.vat_id), ' ', '')), '');
  new.iban := nullif(upper(replace(trim(new.iban), ' ', '')), '');
  new.company_name := nullif(regexp_replace(trim(new.company_name), '\s+', ' ', 'g'), '');

  if tg_op = 'INSERT'
     or new.tax_number is distinct from old.tax_number
     or new.vat_id is distinct from old.vat_id
     or new.iban is distinct from old.iban
     or new.company_name is distinct from old.company_name then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;

  if new.iban is not null and not is_valid_iban(new.iban) then
    raise exception 'invalid_iban';
  end if;
  return new;
end;
$$;

-- Profilseite: eigene Steuer-/Bankdaten plus Firmenname.
drop function get_my_billing_details();
create function get_my_billing_details()
returns table (tax_number text, vat_id text, iban text, company_name text)
language sql
stable
security definer
set search_path = public
as $$
  select d.tax_number,
         d.vat_id,
         case
           when effective_user_id() = auth.uid() or d.iban is null then d.iban
           else '•••• ' || right(d.iban, 4)
         end,
         d.company_name
  from trainer_billing_details d
  where d.user_id = effective_user_id();
$$;

revoke execute on function get_my_billing_details() from public, anon;
grant execute on function get_my_billing_details() to authenticated;

-- Personal › Person › Stammdaten
drop function get_member_master_data(uuid, uuid);
create function get_member_master_data(target_company_id uuid, target_user_id uuid)
returns table (
  full_name text,
  phone text,
  street text,
  house_number text,
  postal_code text,
  city text,
  country text,
  kleinunternehmer boolean,
  tax_number text,
  iban text,
  company_name text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;
  if not member_master_data_visible(target_company_id, target_user_id) then
    raise exception 'not_visible';
  end if;

  return query
    select p.full_name, p.phone, p.street, p.house_number, p.postal_code, p.city, p.country,
           p.kleinunternehmer, d.tax_number, d.iban, d.company_name
    from profiles p
    left join trainer_billing_details d on d.user_id = p.id
    where p.id = target_user_id;
end;
$$;

revoke all on function get_member_master_data(uuid, uuid) from public, anon;
grant execute on function get_member_master_data(uuid, uuid) to authenticated;

drop function set_member_master_data(uuid, uuid, text, text, text, text, text, text, text, boolean, text, text);
create function set_member_master_data(
  target_company_id uuid,
  target_user_id uuid,
  p_full_name text,
  p_phone text,
  p_street text,
  p_house_number text,
  p_postal_code text,
  p_city text,
  p_country text,
  p_kleinunternehmer boolean,
  p_tax_number text,
  p_iban text,
  p_company_name text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_contract record;
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;
  if not member_master_data_visible(target_company_id, target_user_id) then
    raise exception 'not_visible';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'name_required';
  end if;

  update profiles
  set full_name = trim(p_full_name),
      phone = nullif(trim(p_phone), ''),
      street = nullif(trim(p_street), ''),
      house_number = nullif(trim(p_house_number), ''),
      postal_code = nullif(trim(p_postal_code), ''),
      city = nullif(trim(p_city), ''),
      country = coalesce(nullif(trim(p_country), ''), country),
      kleinunternehmer = coalesce(p_kleinunternehmer, kleinunternehmer)
  where id = target_user_id;

  -- Steuernummer/IBAN/Firmenname: Trigger normalisiert und prüft die IBAN (invalid_iban).
  insert into trainer_billing_details (user_id, tax_number, iban, company_name)
  values (target_user_id, p_tax_number, p_iban, p_company_name)
  on conflict (user_id) do update
    set tax_number = excluded.tax_number,
        iban = excluded.iban,
        company_name = excluded.company_name;

  -- Von der Firma selbst eingetragen = von der Firma bestätigt (nur vollständige, aktive).
  for v_contract in
    select c.id from contracts c
    where c.company_id = target_company_id and c.trainer_id = target_user_id and c.status = 'active'
  loop
    if cardinality(billing_master_data_gaps(v_contract.id)) = 0 then
      update contracts set confirmed_at = now(), confirmed_by = auth.uid() where id = v_contract.id;
    end if;
  end loop;
end;
$$;

revoke all on function set_member_master_data(uuid, uuid, text, text, text, text, text, text, text, boolean, text, text, text)
  from public, anon;
grant execute on function set_member_master_data(uuid, uuid, text, text, text, text, text, text, text, boolean, text, text, text)
  to authenticated;

-- Beleg-Snapshot: Firmenname der Empfänger:in (nur Gutschriften).
create or replace function billing_document_snapshot(
  p_company_id uuid, p_month date, p_studio_id uuid, p_trainer_id uuid, p_kind text, p_purpose text,
  p_employment_type text, p_kleinunternehmer boolean, p_lines jsonb, p_fixed_amount numeric,
  p_course_count integer, p_minutes integer, p_extras jsonb
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_settings company_billing_settings := billing_settings_for(p_company_id);
  v_company companies%rowtype;
  v_studio_name text;
  v_profile profiles%rowtype;
  v_details trainer_billing_details%rowtype;
  v_contract contracts%rowtype;
  v_snapshot jsonb;
  r record;
begin
  select * into v_company from companies where id = p_company_id;
  select name into v_studio_name from studios where id = p_studio_id;
  select * into v_profile from profiles where id = p_trainer_id;
  select * into v_details from trainer_billing_details where user_id = p_trainer_id;
  v_contract := billing_month_contract(p_company_id, p_trainer_id, p_kind, v_month);
  select p_employment_type as employment_type, p_kleinunternehmer as kleinunternehmer,
         p_lines as lines, p_fixed_amount as fixed_amount, p_course_count as course_count,
         p_minutes as minutes, p_extras as extras, p_purpose as purpose
  into r;

    v_snapshot := jsonb_build_object(
      'issuer', jsonb_build_object(
        'name', v_company.name, 'street', v_company.street, 'house_number', v_company.house_number,
        'postal_code', v_company.postal_code, 'city', v_company.city, 'country', v_company.country),
      'recipient', jsonb_build_object(
        'name', v_profile.full_name, 'street', v_profile.street,
        'house_number', v_profile.house_number, 'postal_code', v_profile.postal_code,
        'city', v_profile.city, 'country', v_profile.country,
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

notify pgrst, 'reload schema';
