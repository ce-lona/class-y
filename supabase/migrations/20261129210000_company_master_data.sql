-- Firmenstammdaten der Company: Firmierung, Register, Vertretung, Steuer, Kontakt, Bank.
-- Pflegen dürfen Plattform-Admins und Company-Admins (bestehende Policy "companies: bearbeiten").
-- Die Daten erscheinen als Empfänger auf den class-y-Rechnungen (Migration 20261129211000).

alter table companies
  add column legal_name         text,
  add column legal_form         text,
  add column register_court     text,
  add column register_number    text,
  add column managing_directors text,
  add column vat_id             text,
  add column tax_number         text,
  add column invoice_email      text,
  add column phone              text,
  add column iban               text,
  add column bic                text,
  add column bank_name          text,
  add column studio_code        text;

comment on column companies.legal_name is 'Vollständige Firmierung inkl. Rechtsform, z. B. "bene System GmbH"';
comment on column companies.legal_form is 'Rechtsform, z. B. GmbH, UG (haftungsbeschränkt), e. K., GbR';
comment on column companies.register_court is 'Registergericht, z. B. Amtsgericht Münster';
comment on column companies.register_number is 'Registernummer, z. B. HRB 12345';
comment on column companies.managing_directors is 'Geschäftsführung / Vertretungsberechtigte (Freitext)';
comment on column companies.studio_code is 'Optionales Kürzel der Company, z. B. BFCN oder BFMS';

-- Leere Strings als NULL speichern und Schreibweisen vereinheitlichen.
create or replace function normalize_company_master_data()
returns trigger language plpgsql set search_path = public as $$
begin
  new.legal_name := nullif(btrim(new.legal_name), '');
  new.legal_form := nullif(btrim(new.legal_form), '');
  new.register_court := nullif(btrim(new.register_court), '');
  new.register_number := nullif(btrim(new.register_number), '');
  new.managing_directors := nullif(btrim(new.managing_directors), '');
  new.vat_id := nullif(upper(replace(coalesce(new.vat_id, ''), ' ', '')), '');
  new.tax_number := nullif(btrim(new.tax_number), '');
  new.invoice_email := nullif(lower(btrim(new.invoice_email)), '');
  new.phone := nullif(btrim(new.phone), '');
  new.iban := nullif(upper(replace(coalesce(new.iban, ''), ' ', '')), '');
  new.bic := nullif(upper(replace(coalesce(new.bic, ''), ' ', '')), '');
  new.bank_name := nullif(btrim(new.bank_name), '');
  new.studio_code := nullif(upper(btrim(new.studio_code)), '');
  return new;
end;
$$;

revoke all on function normalize_company_master_data() from public, anon, authenticated;

create trigger companies_normalize_master_data
  before insert or update on companies
  for each row execute function normalize_company_master_data();

alter table companies
  add constraint companies_iban_valid check (iban is null or is_valid_iban(iban)),
  add constraint companies_bic_format check (bic is null or bic ~ '^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$'),
  add constraint companies_vat_id_format check (vat_id is null or vat_id ~ '^[A-Z]{2}[A-Z0-9]{2,13}$'),
  add constraint companies_invoice_email_format check (
    invoice_email is null or invoice_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  add constraint companies_studio_code_format check (studio_code is null or studio_code ~ '^[A-Z0-9]{2,10}$');

notify pgrst, 'reload schema';
