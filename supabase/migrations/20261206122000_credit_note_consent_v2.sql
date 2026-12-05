-- Zustimmung zum Gutschriftverfahren, Fassung 2 (Variante A „nur Zahlungsfreigabe“).
--
-- Gespeichert werden Fassung und genauer Wortlaut, den die Person gesehen hat (wie beim
-- SEPA-Mandat, 20261130170000). Fassung 2 regelt: Prüffrist {days} Tage ab Ausstellung, danach
-- Auszahlung; Fehler auch später melden (fehlende Kurse auf die nächste Gutschrift, sonst Storno +
-- neue Gutschrift, Bezahltes wird verrechnet); Firma ändert die Frist (7–30 Tage) nur für künftige
-- Gutschriften.
--
-- Bestehende Zustimmungen (ohne Fassung = Fassung 1, auch legacy_import) bleiben gültig; die App
-- bittet nur um neue Zustimmung. Ohne sie wird nichts gesperrt.

alter table contracts
  add column credit_note_consent_version smallint check (credit_note_consent_version between 1 and 99),
  add column credit_note_consent_text text check (length(credit_note_consent_text) <= 5000);

comment on column contracts.credit_note_consent_version is
  'Fassung der Zustimmung zum Gutschriftverfahren; null = Fassung 1 (vor 20261206122000, auch legacy_import).';
comment on column contracts.credit_note_consent_text is
  'Wortlaut der Zustimmung, wie er der Person angezeigt wurde (ab Fassung 2).';

-- Zustimmung, Fassung, Wortlaut, Quelle und Bestätigung am Vertrag nur über RPCs.
create or replace function guard_contract_billing_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.credit_note_consent_at is not null or new.confirmed_at is not null
       or new.confirmed_by is not null or new.credit_note_consent_source is not null
       or new.credit_note_consent_version is not null or new.credit_note_consent_text is not null then
      raise exception 'contract_billing_fields_readonly';
    end if;
  elsif new.credit_note_consent_at is distinct from old.credit_note_consent_at
     or new.credit_note_consent_source is distinct from old.credit_note_consent_source
     or new.credit_note_consent_version is distinct from old.credit_note_consent_version
     or new.credit_note_consent_text is distinct from old.credit_note_consent_text
     or new.confirmed_at is distinct from old.confirmed_at
     or new.confirmed_by is distinct from old.confirmed_by then
    raise exception 'contract_billing_fields_readonly';
  end if;
  return new;
end;
$$;

-- Wortlaut prüfen: nicht leer, nicht zu lang.
create or replace function credit_note_consent_text_ok(p_text text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(length(trim(p_text)), 0) between 20 and 5000;
$$;

revoke all on function credit_note_consent_text_ok(text) from public, anon, authenticated;

-- Annahme mit Stammdaten: mit Wortlaut (neue Clients) wird Fassung 2 gespeichert, Datum = jetzt.
-- Ohne Wortlaut (alte PWA-Clients) bleibt es beim bisherigen Verhalten (Fassung 1).
drop function if exists accept_contract_with_master_data(uuid, text, text, text, text, text, text, text, text, boolean, boolean);
create function accept_contract_with_master_data(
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
  p_credit_note_consent boolean,
  p_credit_note_consent_text text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_contract contracts%rowtype;
  v_is_freelancer boolean;
  v_text text := nullif(trim(coalesce(p_credit_note_consent_text, '')), '');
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
    if v_text is not null and not credit_note_consent_text_ok(v_text) then
      raise exception 'consent_text_invalid';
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

  update contracts
  set status = 'active',
      accepted_at = coalesce(accepted_at, now()),
      credit_note_consent_at = case
        when not v_is_freelancer then credit_note_consent_at
        -- Neue Fassung: Datum der neuen Zustimmung.
        when v_text is not null and coalesce(credit_note_consent_version, 1) < 2 then now()
        else coalesce(credit_note_consent_at, now()) end,
      credit_note_consent_source = case when v_is_freelancer then 'user'
                                        else credit_note_consent_source end,
      credit_note_consent_version = case
        when v_is_freelancer and v_text is not null and coalesce(credit_note_consent_version, 1) < 2 then 2
        else credit_note_consent_version end,
      credit_note_consent_text = case
        when v_is_freelancer and v_text is not null and coalesce(credit_note_consent_version, 1) < 2 then v_text
        else credit_note_consent_text end
  where id = target_contract_id;
end;
$$;

-- Neu zustimmen (Fassung 2) ohne Stammdaten-Formular, z. B. „Neue Regeln zur Gutschrift“.
create or replace function accept_credit_note_consent(target_contract_id uuid, p_consent_text text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_contract contracts%rowtype;
  v_text text := nullif(trim(coalesce(p_consent_text, '')), '');
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select * into v_contract
  from contracts
  where id = target_contract_id and trainer_id = auth.uid()
  for update;

  if not found or v_contract.status not in ('pending', 'active') then
    raise exception 'contract_not_found';
  end if;
  if v_contract.employment_type is distinct from 'freelancer' then
    raise exception 'not_a_freelancer_contract';
  end if;
  if not credit_note_consent_text_ok(v_text) then
    raise exception 'consent_text_invalid';
  end if;
  if coalesce(v_contract.credit_note_consent_version, 1) >= 2 then
    return;
  end if;

  update contracts
  set credit_note_consent_at = now(),
      credit_note_consent_source = 'user',
      credit_note_consent_version = 2,
      credit_note_consent_text = v_text
  where id = target_contract_id;
end;
$$;

-- Eigene Verträge: zusätzlich Fassung, Wortlaut und Prüffrist der Firma (für den Text der Zustimmung).
-- effective_user_id() statt auth.uid(): „Als Person ansehen“ (20261201010000).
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
  credit_note_consent_source text,
  credit_note_consent_version smallint,
  credit_note_consent_text text,
  review_days smallint
)
language sql stable security definer set search_path = public as $$
  select c.id, c.company_id, co.name, c.employment_type, c.rate_model, c.rate_amount,
         c.valid_from, c.valid_to, c.status, c.accepted_at,
         c.credit_note_consent_at, c.confirmed_at,
         case when c.status in ('pending', 'active') then billing_master_data_gaps(c.id) else '{}'::text[] end,
         c.credit_note_consent_source,
         c.credit_note_consent_version,
         c.credit_note_consent_text,
         (billing_settings_for(c.company_id)).review_days
  from contracts c
  join companies co on co.id = c.company_id
  where c.trainer_id = effective_user_id()
    and c.approval_status = 'approved'
  order by c.created_at desc;
$$;

revoke all on function
  accept_contract_with_master_data(uuid, text, text, text, text, text, text, text, text, boolean, boolean, text),
  accept_credit_note_consent(uuid, text),
  get_my_contracts()
from public, anon;

grant execute on function
  accept_contract_with_master_data(uuid, text, text, text, text, text, text, text, text, boolean, boolean, text),
  accept_credit_note_consent(uuid, text),
  get_my_contracts()
to authenticated, service_role;

notify pgrst, 'reload schema';
