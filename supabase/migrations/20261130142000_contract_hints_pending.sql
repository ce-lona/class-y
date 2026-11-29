-- Hinweise schon bei offenen Angeboten (2026-11-30)
--
-- Fehlende Stammdaten (master_data_gaps) liefern get_company_contracts und get_my_contracts jetzt
-- auch für offene Angebote (status 'pending'), nicht nur für aktive Verträge. So sehen Firma und
-- Trainer:in vor der Annahme, was für die Abrechnung noch fehlt (z. B. bei per Import angelegten
-- Angeboten). Geliefert werden nur Codes wie 'iban_missing', keine Werte; die Stammdaten selbst
-- sieht die Firma weiterhin erst nach der Annahme.
-- „Beschäftigungsart ungeklärt“ ergibt sich aus employment_type IS NULL (Migration
-- 20261130140000) und wird im UI angezeigt.

-- Neueste Definition aus 20261128150000_studio_admin_permissions.sql, nur die Bedingung für
-- master_data_gaps geändert.
create or replace function get_company_contracts(target_company_id uuid)
returns table (
  id uuid,
  trainer_email text,
  trainer_name text,
  employment_type text,
  rate_model text,
  rate_amount numeric,
  valid_from date,
  valid_to date,
  status text,
  accepted_at timestamptz,
  studio_ids uuid[],
  confirmed_at timestamptz,
  master_data_gaps text[],
  master_data_changed boolean,
  approval_status text,
  created_by_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_full_admin boolean;
begin
  v_is_full_admin := is_platform_admin() or is_company_admin(target_company_id);

  if not (v_is_full_admin or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select
      c.id,
      u.email::text,
      case when c.accepted_at is not null then p.full_name end,
      c.employment_type,
      c.rate_model,
      c.rate_amount,
      c.valid_from,
      c.valid_to,
      c.status,
      c.accepted_at,
      coalesce(
        (select array_agg(cs.studio_id) from contract_studios cs where cs.contract_id = c.id),
        array[]::uuid[]
      ) as studio_ids,
      c.confirmed_at,
      case when c.status in ('pending', 'active') then billing_master_data_gaps(c.id) else '{}'::text[] end,
      (c.confirmed_at is not null and greatest(p.master_data_updated_at, d.updated_at) > c.confirmed_at),
      c.approval_status,
      (select coalesce(nullif(trim(cp.full_name), ''), cu.email::text)
         from auth.users cu left join profiles cp on cp.id = cu.id
        where cu.id = c.created_by)
    from contracts c
    join auth.users u on u.id = c.trainer_id
    left join profiles p on p.id = c.trainer_id
    left join trainer_billing_details d on d.user_id = c.trainer_id
    where c.company_id = target_company_id
      and (v_is_full_admin or coordinator_can_access_contract(c.id))
    order by (c.approval_status = 'pending_approval') desc, c.created_at desc;
end;
$$;

-- Neueste Definition aus 20261129161000_legacy_credit_note_consent.sql, nur die Bedingung für
-- master_data_gaps geändert.
create or replace function get_my_contracts()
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
         case when c.status in ('pending', 'active') then billing_master_data_gaps(c.id) else '{}'::text[] end,
         c.credit_note_consent_source
  from contracts c
  join companies co on co.id = c.company_id
  where c.trainer_id = auth.uid()
    and c.approval_status = 'approved'
  order by c.created_at desc;
$$;

notify pgrst, 'reload schema';
