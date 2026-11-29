-- Lieferantennummer: Nummer der Trainer:in als Lieferant:in in der Buchhaltung der Firma
-- (Kreditorennummer). Je Vertrag, gepflegt vom Firmen-Admin wie die Personalnummer, und auf
-- der Gutschrift gedruckt (Snapshot recipient.supplier_number).

alter table contracts
  add column supplier_number text
    check (supplier_number is null or length(supplier_number) between 1 and 30);

-- Nur Firmen-Admins (und Plattform) dürfen die Lieferantennummer setzen.
create or replace function guard_contract_supplier_number()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.supplier_number is not null)
     or (tg_op = 'UPDATE' and new.supplier_number is distinct from old.supplier_number) then
    if not (is_platform_admin() or is_company_admin(new.company_id)) then
      raise exception 'not_authorized';
    end if;
  end if;
  return new;
end;
$$;

create trigger contracts_guard_supplier_number
  before insert or update on contracts
  for each row execute function guard_contract_supplier_number();

-- Lesen/Schreiben der Vertragsoptionen um die Lieferantennummer erweitert.
drop function if exists get_contract_billing_options(uuid);
create function get_contract_billing_options(target_company_id uuid)
returns table (
  contract_id uuid,
  trainer_id uuid,
  personnel_number text,
  supplier_number text,
  provision_enabled boolean,
  credit_note_form text,
  credit_note_label text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select c.id, c.trainer_id, c.personnel_number, c.supplier_number, c.provision_enabled,
           c.credit_note_form, c.credit_note_label
    from contracts c
    where c.company_id = target_company_id;
end;
$$;

drop function if exists set_contract_billing_options(uuid, text, boolean, text, text);
create function set_contract_billing_options(
  target_contract_id uuid,
  p_personnel_number text,
  p_provision_enabled boolean,
  p_credit_note_form text,
  p_credit_note_label text,
  p_supplier_number text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_company uuid;
  v_type text;
begin
  select company_id, employment_type into v_company, v_type
  from contracts where id = target_contract_id for update;
  if not found then
    raise exception 'contract_not_found';
  end if;
  if not (is_platform_admin() or is_company_admin(v_company)) then
    raise exception 'not_authorized';
  end if;
  if coalesce(p_credit_note_form, 'list') not in ('list', 'summary') then
    raise exception 'invalid_credit_note_form';
  end if;
  if p_credit_note_form = 'summary' and coalesce(trim(p_credit_note_label), '') = '' then
    raise exception 'credit_note_label_required';
  end if;
  if length(trim(coalesce(p_personnel_number, ''))) > 30 then
    raise exception 'personnel_number_too_long';
  end if;
  if length(trim(coalesce(p_supplier_number, ''))) > 30 then
    raise exception 'supplier_number_too_long';
  end if;

  update contracts
  set personnel_number = nullif(trim(p_personnel_number), ''),
      supplier_number = nullif(trim(p_supplier_number), ''),
      provision_enabled = coalesce(p_provision_enabled, false),
      -- Die Gutschrift-Form gibt es nur bei Freiberufler:innen.
      credit_note_form = case when v_type = 'freelancer' then coalesce(p_credit_note_form, 'list') else 'list' end,
      credit_note_label = case when v_type = 'freelancer' then nullif(trim(p_credit_note_label), '') else null end
  where id = target_contract_id;
end;
$$;

-- Neue Gutschriften und Stornos bekommen die Lieferantennummer des Vertrags im Snapshot.
-- (Ein Trigger statt einer Änderung an billing_issue_internal; bestehende Belege bleiben unverändert.)
create or replace function billing_documents_add_supplier_number()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_number text;
begin
  if new.kind not in ('credit_note', 'cancellation')
     or new.snapshot -> 'recipient' ? 'supplier_number' then
    return new;
  end if;
  v_number := (billing_month_contract(new.company_id, new.trainer_id, 'credit_note', new.month)).supplier_number;
  if v_number is not null then
    new.snapshot := jsonb_set(new.snapshot, '{recipient,supplier_number}', to_jsonb(v_number), true);
  end if;
  return new;
end;
$$;

create trigger billing_documents_supplier_number
  before insert on billing_documents
  for each row execute function billing_documents_add_supplier_number();

revoke all on function
  guard_contract_supplier_number(),
  billing_documents_add_supplier_number()
from public, anon, authenticated;

revoke all on function
  get_contract_billing_options(uuid),
  set_contract_billing_options(uuid, text, boolean, text, text, text)
from public, anon;

grant execute on function
  get_contract_billing_options(uuid),
  set_contract_billing_options(uuid, text, boolean, text, text, text)
to authenticated, service_role;
