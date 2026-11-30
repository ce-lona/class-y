-- Abrechnungsnummer automatisch (2026-12-01, Entscheidung jd)
--
-- Abrechnungsnummer (contracts.supplier_number): Pflicht, aber nicht mehr von Hand gepflegt.
--    Neue Vereinbarungen bekommen automatisch die nächste freie Nummer der Firma (größte rein
--    numerische Nummer + 1). Eine neue Vereinbarung derselben Person behält ihre bisherige Nummer.
--    Vorhandene Nummern bleiben unverändert; offene und aktive Vereinbarungen ohne Nummer
--    bekommen einmalig eine. Leeren lässt sich eine Nummer nicht mehr.
-- Der Trigger heißt bewusst contracts_zz_…, damit er nach contracts_guard_billing_options
-- läuft (Postgres feuert Trigger alphabetisch): Die Rechteprüfung sieht nur, was die
-- aufrufende Person selbst setzt. Provision pro Vereinbarung entfällt in 20261201002000.

create or replace function next_contract_billing_number(p_company_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select (coalesce(max(supplier_number::bigint), 0) + 1)::text
  from contracts
  where company_id = p_company_id
    and supplier_number ~ '^[0-9]{1,15}$';
$$;

revoke all on function next_contract_billing_number(uuid) from public, anon, authenticated;

create or replace function contracts_assign_billing_number()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if coalesce(trim(new.supplier_number), '') = '' then
      new.supplier_number := old.supplier_number;
    end if;
    return new;
  end if;

  if coalesce(trim(new.supplier_number), '') = '' then
    -- Pro Firma nacheinander vergeben, damit zwei gleichzeitige Angebote nicht dieselbe Nummer ziehen.
    perform pg_advisory_xact_lock(hashtext('contract_billing_number:' || new.company_id::text));
    select c.supplier_number into new.supplier_number
    from contracts c
    where c.company_id = new.company_id
      and c.trainer_id = new.trainer_id
      and coalesce(trim(c.supplier_number), '') <> ''
    order by c.created_at desc
    limit 1;
    if new.supplier_number is null then
      new.supplier_number := next_contract_billing_number(new.company_id);
    end if;
  end if;
  return new;
end;
$$;

revoke all on function contracts_assign_billing_number() from public, anon, authenticated;

drop trigger if exists contracts_zz_assign_billing_number on contracts;
create trigger contracts_zz_assign_billing_number
  before insert or update on contracts
  for each row execute function contracts_assign_billing_number();

-- Bestand: fehlende Nummern offener und aktiver Vereinbarungen nachtragen.
do $$
declare
  r record;
  v_number text;
begin
  for r in
    select c.id, c.company_id, c.trainer_id
    from contracts c
    where c.status in ('pending', 'active')
      and coalesce(trim(c.supplier_number), '') = ''
    order by c.company_id, c.created_at
  loop
    select c.supplier_number into v_number
    from contracts c
    where c.company_id = r.company_id and c.trainer_id = r.trainer_id
      and coalesce(trim(c.supplier_number), '') <> ''
    order by c.created_at desc
    limit 1;
    if v_number is null then
      v_number := next_contract_billing_number(r.company_id);
    end if;
    update contracts set supplier_number = v_number where id = r.id;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
