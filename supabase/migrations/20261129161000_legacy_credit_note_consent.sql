-- Zustimmung zum Gutschriftverfahren aus dem Altverfahren (gsystem) übernehmen.
--
-- Die Gutschriften für November sollen entstehen, bevor alle Trainer:innen ihre Einladung
-- angenommen haben. Der Personen-Import (Skript, service_role) legt dafür Verträge als aktiv und
-- bestätigt an, setzt Stammdaten/IBAN und die bestehende Zustimmung mit
-- set_legacy_credit_note_consent(): credit_note_consent_source = 'legacy_import'. Damit fehlt
-- für billing_master_data_gaps() keine Zustimmung mehr, die Erstellung hängt also nicht an
-- accept_contract_with_master_data().
-- Beim ersten Login bestätigt die Trainer:in die Zustimmung nur noch
-- (confirm_credit_note_consent, oder beim Ergänzen der Stammdaten); danach ist die Quelle 'user'.

alter table contracts
  add column credit_note_consent_source text
    check (credit_note_consent_source in ('user', 'legacy_import'));

update contracts set credit_note_consent_source = 'user'
where credit_note_consent_at is not null and credit_note_consent_source is null;

-- Zustimmung, Quelle und Bestätigung am Vertrag nur über RPCs.
create or replace function guard_contract_billing_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.credit_note_consent_at is not null or new.confirmed_at is not null
       or new.confirmed_by is not null or new.credit_note_consent_source is not null then
      raise exception 'contract_billing_fields_readonly';
    end if;
  elsif new.credit_note_consent_at is distinct from old.credit_note_consent_at
     or new.credit_note_consent_source is distinct from old.credit_note_consent_source
     or new.confirmed_at is distinct from old.confirmed_at
     or new.confirmed_by is distinct from old.confirmed_by then
    raise exception 'contract_billing_fields_readonly';
  end if;
  return new;
end;
$$;

create or replace function accept_contract_with_master_data(
  target_contract_id uuid,
  p_full_name text,
  p_street text,
  p_house_number text,
  p_postal_code text,
  p_city text,
  p_iban text,
  p_tax_number text,
  p_vat_id text,
  p_kleinunternehmer boolean,
  p_credit_note_consent boolean
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_contract contracts%rowtype;
  v_is_freelancer boolean;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select * into v_contract
  from contracts
  where id = target_contract_id and trainer_id = auth.uid()
  for update;

  if not found or v_contract.status not in ('pending', 'active')
     or (v_contract.status = 'pending' and v_contract.valid_to is not null
         and v_contract.valid_to < current_date) then
    raise exception 'contract_not_found_or_not_acceptable';
  end if;

  v_is_freelancer := v_contract.employment_type = 'freelancer';

  if coalesce(trim(p_full_name), '') = '' then raise exception 'name_missing'; end if;
  if coalesce(trim(p_street), '') = '' or coalesce(trim(p_house_number), '') = ''
     or coalesce(trim(p_postal_code), '') = '' or coalesce(trim(p_city), '') = '' then
    raise exception 'address_missing';
  end if;
  if coalesce(trim(p_iban), '') = '' then raise exception 'iban_missing'; end if;
  if not is_valid_iban(p_iban) then raise exception 'invalid_iban'; end if;
  if v_is_freelancer then
    if coalesce(trim(p_tax_number), '') = '' and coalesce(trim(p_vat_id), '') = '' then
      raise exception 'tax_number_missing';
    end if;
    if not coalesce(p_credit_note_consent, false) then
      raise exception 'consent_missing';
    end if;
  end if;

  update profiles
  set full_name = trim(p_full_name),
      street = trim(p_street),
      house_number = trim(p_house_number),
      postal_code = trim(p_postal_code),
      city = trim(p_city),
      kleinunternehmer = case when v_is_freelancer then coalesce(p_kleinunternehmer, false)
                              else kleinunternehmer end
  where id = auth.uid();

  insert into trainer_billing_details (user_id, tax_number, vat_id, iban)
  values (auth.uid(), p_tax_number, p_vat_id, p_iban)
  on conflict (user_id) do update
    set tax_number = excluded.tax_number,
        vat_id = excluded.vat_id,
        iban = excluded.iban;

  -- Eine aus dem Altverfahren übernommene Zustimmung (legacy_import) behält ihr Datum; mit der
  -- eigenen Bestätigung wird die Quelle 'user'.
  update contracts
  set status = 'active',
      accepted_at = coalesce(accepted_at, now()),
      credit_note_consent_at = case when v_is_freelancer
                                    then coalesce(credit_note_consent_at, now())
                                    else credit_note_consent_at end,
      credit_note_consent_source = case when v_is_freelancer then 'user'
                                        else credit_note_consent_source end
  where id = target_contract_id;
end;
$$;

-- Import-Skript (service_role) oder Plattform-Admin: bestehende Zustimmung übernehmen. Eine
-- bereits selbst erteilte Zustimmung (user) wird nie überschrieben.
create or replace function set_legacy_credit_note_consent(target_contract_id uuid, p_consented_at date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_contract contracts%rowtype;
begin
  if not (coalesce(auth.role(), '') = 'service_role' or is_platform_admin()) then
    raise exception 'not_authorized';
  end if;

  select * into v_contract from contracts where id = target_contract_id for update;
  if not found then
    raise exception 'contract_not_found';
  end if;
  if v_contract.employment_type <> 'freelancer' then
    raise exception 'not_a_freelancer_contract';
  end if;
  if p_consented_at is null or p_consented_at > current_date then
    raise exception 'invalid_consent_date';
  end if;
  if v_contract.credit_note_consent_source = 'user' then
    return;
  end if;

  update contracts
  set credit_note_consent_at = p_consented_at::timestamptz,
      credit_note_consent_source = 'legacy_import'
  where id = target_contract_id;
end;
$$;

-- Trainer:in bestätigt eine übernommene Zustimmung; danach ist die Quelle 'user'.
create or replace function confirm_credit_note_consent(target_contract_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update contracts
  set credit_note_consent_source = 'user'
  where id = target_contract_id
    and trainer_id = auth.uid()
    and credit_note_consent_source = 'legacy_import';

  if not found then
    raise exception 'contract_not_found';
  end if;
end;
$$;

drop function if exists get_my_contracts();
create function get_my_contracts()
returns table (
  id uuid,
  company_id uuid,
  company_name text,
  employment_type text,
  rate_model text,
  rate_amount numeric,
  valid_from date,
  valid_to date,
  status text,
  accepted_at timestamptz,
  credit_note_consent_at timestamptz,
  confirmed_at timestamptz,
  master_data_gaps text[],
  credit_note_consent_source text
)
language sql stable security definer set search_path = public as $$
  select c.id, c.company_id, co.name, c.employment_type, c.rate_model, c.rate_amount,
         c.valid_from, c.valid_to, c.status, c.accepted_at,
         c.credit_note_consent_at, c.confirmed_at,
         case when c.status = 'active' then billing_master_data_gaps(c.id) else '{}'::text[] end,
         c.credit_note_consent_source
  from contracts c
  join companies co on co.id = c.company_id
  where c.trainer_id = auth.uid()
    and c.approval_status = 'approved'
  order by c.created_at desc;
$$;

revoke all on function
  set_legacy_credit_note_consent(uuid, date),
  confirm_credit_note_consent(uuid),
  get_my_contracts(),
  accept_contract_with_master_data(uuid, text, text, text, text, text, text, text, text, boolean, boolean)
from public, anon;

grant execute on function
  set_legacy_credit_note_consent(uuid, date),
  confirm_credit_note_consent(uuid),
  get_my_contracts(),
  accept_contract_with_master_data(uuid, text, text, text, text, text, text, text, text, boolean, boolean)
to authenticated, service_role;

notify pgrst, 'reload schema';
