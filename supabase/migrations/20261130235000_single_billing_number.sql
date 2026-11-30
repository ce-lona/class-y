-- Ein einziges Nummernfeld „Abrechnungsnummer“ (Spalte contracts.supplier_number) für alle
-- Beschäftigungsarten (Freiberufler:innen, Minijob, Festanstellung):
--   - Falls irgendwo nur contracts.personnel_number gesetzt war, wird der Wert übernommen.
--   - contracts.personnel_number entfällt.
--   - get_contract_billing_options, set_contract_billing_options und get_payroll nutzen
--     contracts.supplier_number.

update contracts
set supplier_number = personnel_number
where (supplier_number is null or btrim(supplier_number) = '')
  and personnel_number is not null
  and btrim(personnel_number) <> '';

-- Trigger vor dem Löschen der Spalte umstellen (inkl. supplier_number, der eigene Trigger entfällt).
drop trigger if exists contracts_guard_supplier_number on contracts;
drop function if exists guard_contract_supplier_number();

create or replace function guard_contract_billing_options()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if (tg_op = 'INSERT' and (new.supplier_number is not null or new.provision_enabled
                            or new.credit_note_form <> 'list' or new.credit_note_label is not null))
     or (tg_op = 'UPDATE' and (new.supplier_number is distinct from old.supplier_number
                               or new.provision_enabled is distinct from old.provision_enabled
                               or new.credit_note_form is distinct from old.credit_note_form
                               or new.credit_note_label is distinct from old.credit_note_label)) then
    if not (is_platform_admin() or is_company_admin(new.company_id)) then
      raise exception 'not_authorized';
    end if;
  end if;
  return new;
end;
$$;

alter table contracts
  drop column personnel_number;

drop function if exists get_contract_billing_options(uuid);
create function get_contract_billing_options(target_company_id uuid)
returns table (
  contract_id uuid,
  trainer_id uuid,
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
    select c.id, c.trainer_id, c.supplier_number, c.provision_enabled,
           c.credit_note_form, c.credit_note_label
    from contracts c
    where c.company_id = target_company_id;
end;
$$;

drop function if exists set_contract_billing_options(uuid, text, boolean, text, text, text);
drop function if exists set_contract_billing_options(uuid, text, boolean, text, text);
create function set_contract_billing_options(
  target_contract_id uuid,
  p_supplier_number text,
  p_provision_enabled boolean,
  p_credit_note_form text,
  p_credit_note_label text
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
  if length(trim(coalesce(p_supplier_number, ''))) > 30 then
    raise exception 'supplier_number_too_long';
  end if;

  update contracts
  set supplier_number = nullif(trim(p_supplier_number), ''),
      provision_enabled = coalesce(p_provision_enabled, false),
      -- Die Gutschrift-Form gibt es nur bei Freiberufler:innen.
      credit_note_form = case when v_type = 'freelancer' then coalesce(p_credit_note_form, 'list') else 'list' end,
      credit_note_label = case when v_type = 'freelancer' then nullif(trim(p_credit_note_label), '') else null end
  where id = target_contract_id;
end;
$$;

-- Lohnliste liest die Abrechnungsnummer (supplier_number) aus dem Vertrag.
drop function if exists get_payroll(uuid, date);
create function get_payroll(target_company_id uuid, p_month date)
returns table (
  trainer_id uuid,
  supplier_number text,
  trainer_name text,
  employment_type text,
  row_type text,
  studio_id uuid,
  studio_name text,
  course_count integer,
  minutes integer,
  hours numeric,
  rate_model text,
  rate numeric,
  amount numeric
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_all_studios uuid[];
  v_rules company_billing_rules := billing_rules_for(target_company_id);
begin
  if not billing_can_read_payments(target_company_id) then
    raise exception 'not_authorized';
  end if;

  select coalesce(array_agg(st.id), '{}') into v_all_studios
  from studios st where st.company_id = target_company_id;

  return query
  with base as (
    select r.*,
           billing_hours(r.duration_min, v_rules.round_45) as hrs,
           case
             when coalesce((billing_contract_on(target_company_id, r.trainer_id, r.course_date)).provision_enabled, false)
               then billing_provision_amount(v_rules, r.studio_id, r.course_type_name, r.course_date, r.start_time, r.duration_min, cs.participant_count)
             else 0::numeric
           end as provision
    from billing_export_rows(target_company_id, v_from, v_to, v_all_studios, null) r
    left join course_sessions cs on cs.id = r.session_id
    where r.category in ('given', 'substitution')
      and r.employment_type in ('minijob', 'festangestellt')
  ),
  course_rows as (
    select b.trainer_id, max(b.trainer_name) as trainer_name, b.employment_type,
           'courses'::text as row_type, b.studio_id, b.studio_name,
           count(*)::integer as course_count, sum(b.duration_min)::integer as minutes,
           round(sum(b.hrs), 2) as hours,
           max(b.rate_model) as rate_model,
           max(b.rate_amount) filter (where b.rate_model <> 'fixed') as rate,
           sum(b.fee) as amount
    from base b
    group by b.trainer_id, b.employment_type, b.studio_id, b.studio_name
  ),
  provision_rows as (
    select b.trainer_id, max(b.trainer_name), b.employment_type, 'provision'::text,
           null::uuid, null::text, count(*)::integer, sum(b.duration_min)::integer,
           sum(ceil(b.duration_min / 60.0))::numeric, null::text, v_rules.provision_amount,
           sum(b.provision)
    from base b
    where b.provision > 0
    group by b.trainer_id, b.employment_type
  ),
  coordination_rows as (
    select f.trainer_id,
           coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)),
           (k.ec).employment_type, 'coordination'::text, f.studio_id, st.name,
           0, 0, 0::numeric, null::text, f.amount, f.amount
    from studio_coordination_fees f
    join studios st on st.id = f.studio_id
    join auth.users u on u.id = f.trainer_id
    left join profiles p on p.id = f.trainer_id
    cross join lateral (
      select billing_month_contract(target_company_id, f.trainer_id, 'statement', v_from) as ec,
             billing_month_contract(target_company_id, f.trainer_id, 'credit_note', v_from) as fc
    ) k
    where f.company_id = target_company_id
      and (k.ec).id is not null
      and (k.fc).id is null
  ),
  all_rows as (
    select * from course_rows
    union all select * from provision_rows
    union all select * from coordination_rows
  )
  select a.trainer_id,
         (billing_month_contract(target_company_id, a.trainer_id, 'statement', v_from)).supplier_number,
         a.trainer_name, a.employment_type, a.row_type, a.studio_id, a.studio_name,
         a.course_count, a.minutes, a.hours, a.rate_model, a.rate, a.amount
  from all_rows a
  order by a.employment_type, a.trainer_name, a.trainer_id,
           case a.row_type when 'courses' then 0 when 'provision' then 1 else 2 end,
           a.studio_name;
end;
$$;

revoke all on function
  guard_contract_billing_options()
from public, anon, authenticated;

revoke all on function
  get_contract_billing_options(uuid),
  set_contract_billing_options(uuid, text, boolean, text, text),
  get_payroll(uuid, date)
from public, anon;

grant execute on function
  get_contract_billing_options(uuid),
  set_contract_billing_options(uuid, text, boolean, text, text),
  get_payroll(uuid, date)
to authenticated, service_role;
