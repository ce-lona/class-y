-- Dry Run (nur lesen) vor den Migrationen 20261201001000_billing_number_auto und
-- 20261201004500_provision_company_rules_only:
--   supabase db query --linked -f scripts/oneoff/dryrun_billing_number_provision.sql
--
-- 1. Wer steht heute auf „Provision aus“ und bekäme ab der Migration Provision nach Firmenregeln?
--    (nur offene/aktive Vereinbarungen; Firmenregel „Provision“ steht daneben)
select co.name as firma,
       coalesce(nullif(trim(p.full_name), ''), u.email) as person,
       c.employment_type as art,
       c.status,
       coalesce(r.provision_enabled, false) as firmenregel_provision
from contracts c
join companies co on co.id = c.company_id
join auth.users u on u.id = c.trainer_id
left join profiles p on p.id = c.trainer_id
left join company_billing_rules r on r.company_id = c.company_id
where c.status in ('pending', 'active') and not c.provision_enabled
order by 1, 3, 2;

-- 2. Welche offenen/aktiven Vereinbarungen haben keine Abrechnungsnummer und welche bekämen sie?
--    (eigene frühere Nummer der Person, sonst größte numerische Nummer der Firma + 1, in
--    Reihenfolge der Anlage; mehrere neue in einer Firma zählen hoch)
with missing as (
  select c.id, c.company_id, c.trainer_id, c.created_at,
         (select c2.supplier_number from contracts c2
           where c2.company_id = c.company_id and c2.trainer_id = c.trainer_id
             and coalesce(trim(c2.supplier_number), '') <> ''
           order by c2.created_at desc limit 1) as own_number
  from contracts c
  where c.status in ('pending', 'active') and coalesce(trim(c.supplier_number), '') = ''
),
base as (
  select company_id, coalesce(max(supplier_number::bigint), 0) as max_nr
  from contracts where supplier_number ~ '^[0-9]{1,15}$' group by company_id
)
select co.name as firma,
       coalesce(nullif(trim(p.full_name), ''), u.email) as person,
       coalesce(m.own_number,
                (coalesce(b.max_nr, 0)
                 + row_number() over (partition by m.company_id, (m.own_number is null)
                                      order by m.created_at))::text) as neue_nummer
from missing m
join companies co on co.id = m.company_id
join auth.users u on u.id = m.trainer_id
left join profiles p on p.id = m.trainer_id
left join base b on b.company_id = m.company_id
order by 1, 3;
