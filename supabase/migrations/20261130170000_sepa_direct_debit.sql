-- SEPA-Lastschrift für die class-y-Rechnungen.
--
-- Die Plattform-Betreiberin trägt ihre Gläubiger-ID in den Absenderdaten ein. Erst dann können
-- Company-Admins im Portal ein SEPA-Basislastschriftmandat (CORE) erteilen: Kontoinhaber, IBAN,
-- optional BIC und die Zustimmung zum Mandatstext. Die Mandatsreferenz vergibt die Datenbank.
-- Je Company gibt es höchstens ein aktives Mandat; ein neues ersetzt das alte, Widerruf geht
-- jederzeit (Company-Admin oder Plattform-Admin).
--
-- Rechnungen, die bei aktivem Mandat ausgestellt werden, bekommen im Snapshot den Block
-- `payment` (Lastschrift, Mandatsreferenz, Gläubiger-ID, maskierte IBAN). Die Rechnung dient als
-- Vorabankündigung; eingezogen wird zum Fälligkeitsdatum. Den Einzug selbst macht die
-- Betreiberin in ihrem Online-Banking (Qonto), class-y bewegt kein Geld.

-- ─────────────────────────────────────────────────────────────────
-- 1. GLÄUBIGER-ID IN DEN ABSENDERDATEN
-- ─────────────────────────────────────────────────────────────────
alter table platform_invoice_issuer
  add column creditor_id text
    check (creditor_id is null or creditor_id ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$');

-- ─────────────────────────────────────────────────────────────────
-- 2. MANDATE
-- ─────────────────────────────────────────────────────────────────
create table company_sepa_mandates (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  reference       text not null unique check (reference ~ '^[A-Z0-9-]{1,35}$'),
  scheme          text not null default 'CORE' check (scheme in ('CORE')),
  account_holder  text not null check (length(trim(account_holder)) between 1 and 70),
  iban            text not null check (is_valid_iban(iban)),
  bic             text check (bic is null or bic ~ '^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$'),
  -- Gläubiger und Mandatstext zum Zeitpunkt der Erteilung (Nachweis).
  creditor_name   text not null,
  creditor_id     text not null,
  consent_text    text not null,
  signed_at       timestamptz not null default now(),
  signed_by       uuid references profiles(id) on delete set null,
  signer_name     text,
  revoked_at      timestamptz,
  revoked_by      uuid references profiles(id) on delete set null
);

create index company_sepa_mandates_company_idx on company_sepa_mandates (company_id, signed_at desc);
create unique index company_sepa_mandates_one_active
  on company_sepa_mandates (company_id) where revoked_at is null;

alter table company_sepa_mandates enable row level security;

-- Lesen: Plattform-Admin, Company-Admin und Buchhaltung der Company. Schreiben nur über die RPCs.
create policy "company_sepa_mandates: billing liest"
  on company_sepa_mandates for select using (can_read_platform_invoices(company_id));

-- ─────────────────────────────────────────────────────────────────
-- 3. RPCs
-- ─────────────────────────────────────────────────────────────────

-- Gläubigerdaten für den Mandatstext. null, solange keine Gläubiger-ID hinterlegt ist.
create or replace function get_sepa_creditor(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not can_read_platform_invoices(p_company_id) then
    raise exception 'not_authorized';
  end if;
  return (
    select jsonb_build_object(
      'name', coalesce(nullif(trim(i.business_name), '') || ', Inh. ' || i.name, i.name),
      'creditor_id', i.creditor_id,
      'street', i.street, 'house_number', i.house_number,
      'postal_code', i.postal_code, 'city', i.city,
      'payment_days', i.payment_days)
    from platform_invoice_issuer i
    where i.id and i.creditor_id is not null and trim(i.name) <> ''
  );
end;
$$;

create or replace function grant_sepa_mandate(
  p_company_id uuid,
  p_account_holder text,
  p_iban text,
  p_bic text,
  p_consent_text text
) returns company_sepa_mandates
language plpgsql security definer set search_path = public as $$
declare
  v_creditor jsonb;
  v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g'));
  v_bic text := nullif(upper(regexp_replace(coalesce(p_bic, ''), '\s', '', 'g')), '');
  v_prefix text;
  v_seq integer;
  v_row company_sepa_mandates;
begin
  if not is_company_admin(p_company_id) then
    raise exception 'not_authorized';
  end if;
  v_creditor := get_sepa_creditor(p_company_id);
  if v_creditor is null then
    raise exception 'sepa_not_available';
  end if;
  if not is_valid_iban(v_iban) then
    raise exception 'iban_invalid';
  end if;
  if coalesce(trim(p_account_holder), '') = '' then
    raise exception 'account_holder_required';
  end if;
  if coalesce(trim(p_consent_text), '') = '' then
    raise exception 'consent_required';
  end if;

  perform pg_advisory_xact_lock(hashtext('sepa_mandate:' || p_company_id::text));

  update company_sepa_mandates
  set revoked_at = now(), revoked_by = auth.uid()
  where company_id = p_company_id and revoked_at is null;

  -- Referenz: Rechnungspräfix, Kürzel der Company, laufende Nummer (z. B. CY-3F2A91C0-01).
  select coalesce(number_prefix, 'CY') into v_prefix from platform_invoice_issuer where id;
  select count(*) + 1 into v_seq from company_sepa_mandates where company_id = p_company_id;

  insert into company_sepa_mandates (
    company_id, reference, account_holder, iban, bic, creditor_name, creditor_id, consent_text,
    signed_by, signer_name)
  values (
    p_company_id,
    coalesce(v_prefix, 'CY') || '-' || upper(substr(replace(p_company_id::text, '-', ''), 1, 8)) || '-'
      || lpad(v_seq::text, 2, '0'),
    trim(p_account_holder), v_iban, v_bic,
    v_creditor->>'name', v_creditor->>'creditor_id', trim(p_consent_text),
    auth.uid(), (select full_name from profiles where id = auth.uid()))
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function revoke_sepa_mandate(p_company_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (is_company_admin(p_company_id) or is_platform_admin()) then
    raise exception 'not_authorized';
  end if;
  update company_sepa_mandates
  set revoked_at = now(), revoked_by = auth.uid()
  where company_id = p_company_id and revoked_at is null;
  if not found then
    raise exception 'mandate_not_found';
  end if;
end;
$$;

revoke all on function
  get_sepa_creditor(uuid),
  grant_sepa_mandate(uuid, text, text, text, text),
  revoke_sepa_mandate(uuid)
from public, anon;

grant execute on function
  get_sepa_creditor(uuid),
  grant_sepa_mandate(uuid, text, text, text, text),
  revoke_sepa_mandate(uuid)
to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 4. LASTSCHRIFT-HINWEIS IM RECHNUNGS-SNAPSHOT
-- ─────────────────────────────────────────────────────────────────
-- Greift bei jeder neuen Rechnung (auch bei "Stornieren und neu ausstellen"), nicht bei Stornos.
create or replace function platform_invoice_add_sepa_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_mandate company_sepa_mandates;
  v_creditor_id text;
begin
  if new.kind <> 'invoice' or new.company_id is null then
    return new;
  end if;
  select creditor_id into v_creditor_id from platform_invoice_issuer where id;
  if v_creditor_id is null then
    return new;
  end if;
  select * into v_mandate from company_sepa_mandates
  where company_id = new.company_id and revoked_at is null;
  if not found then
    return new;
  end if;
  new.snapshot := new.snapshot || jsonb_build_object('payment', jsonb_build_object(
    'method', 'sepa_debit',
    'mandate_reference', v_mandate.reference,
    'mandate_signed_at', v_mandate.signed_at::date,
    'creditor_id', v_creditor_id,
    'account_holder', v_mandate.account_holder,
    'iban_masked', left(v_mandate.iban, 4) || ' **** ' || right(v_mandate.iban, 4),
    'debit_date', new.due_date));
  return new;
end;
$$;

revoke all on function platform_invoice_add_sepa_payment() from public, anon, authenticated;

create trigger platform_invoices_sepa_payment
  before insert on platform_invoices
  for each row execute function platform_invoice_add_sepa_payment();

notify pgrst, 'reload schema';
