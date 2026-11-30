-- Provision nur noch nach Firmenregeln (2026-12-01, Entscheidung jd)
--
-- Der Schalter „je Kurs + Provision“ pro Vereinbarung (contracts.provision_enabled) entfällt
-- ganz. Ob und wie viel Provision es gibt, legen allein die Firmenregeln fest
-- (company_billing_rules.provision_enabled und die Schwellen in Einstellungen › Abrechnung).
-- Provision gibt es weiterhin nur für Kurse mit gültiger Vereinbarung am Kurstag.
--   * billing_compute, get_billing_export, get_payroll: statt des Vertragsschalters nur noch
--     „Vereinbarung am Kurstag vorhanden“ (wie bisher, nur ohne Schalter).
--   * get_contract_billing_options / set_contract_billing_options ohne Provision.
--   * guard_contract_billing_options ohne Provision, Spalte contracts.provision_enabled gelöscht.
-- Dry Run vor dem Einspielen (wer heute „aus“ hat): scripts/oneoff/dryrun_billing_number_provision.sql
-- (Stand 30.11.: bei beneFit MS1 nur ein offenes Angebot, bei bene System ist die Firmenregel aus).

create or replace function billing_compute(p_company_id uuid, p_month date, p_studio_id uuid)
returns table (
  trainer_id uuid,
  kind text,
  purpose text,
  employment_type text,
  lines jsonb,
  course_count integer,
  minutes integer,
  fixed_amount numeric,
  net numeric,
  missing_rate integer,
  extras jsonb
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_all_studios uuid[];
  v_rules company_billing_rules := billing_rules_for(p_company_id);
  v_deduct boolean;
begin
  v_deduct := v_rules.deduction_enabled and v_rules.deduction_confirmed and v_rules.deduction_amount > 0;

  select coalesce(array_agg(st.id), '{}') into v_all_studios
  from studios st where st.company_id = p_company_id;

  return query
  with all_rows as (
    select r.*,
           case when r.employment_type = 'freelancer' or r.employment_type is null
                then 'credit_note' else 'statement' end as doc_kind
    from billing_export_rows(p_company_id, v_from, v_to, v_all_studios, null) r
    where r.category in ('given', 'substitution')
      and (p_studio_id is null or r.studio_id = p_studio_id)
  ),
  with_prov as (
    select a.*,
           cs.participant_count,
           case
             when a.rate_model is not null
                  and (billing_contract_on(p_company_id, a.trainer_id, a.course_date)).id is not null
               then billing_provision_amount(v_rules, a.studio_id, a.course_type_name, a.course_date, a.start_time, a.duration_min, cs.participant_count)
             else 0::numeric
           end as provision
    from all_rows a
    left join course_sessions cs on cs.id = a.session_id
  ),
  course_agg as (
    select
      s.trainer_id,
      s.doc_kind,
      (array_agg(s.employment_type order by s.course_date desc) filter (where s.employment_type is not null))[1] as employment_type,
      jsonb_agg(
        jsonb_build_object(
          'key', s.row_key,
          'date', s.course_date,
          'start', to_char(s.start_time, 'HH24:MI'),
          'end', to_char(s.end_time, 'HH24:MI'),
          'minutes', s.duration_min,
          'studio_id', s.studio_id,
          'studio', s.studio_name,
          'course', s.course_type_name,
          'substitution', s.category = 'substitution',
          'ad_hoc', s.is_ad_hoc,
          'rate_model', s.rate_model,
          'fee', s.fee
        )
        || case when s.provision > 0
                then jsonb_build_object('participants', s.participant_count, 'provision', s.provision)
                else '{}'::jsonb end
        order by s.course_date, s.start_time, s.studio_name, s.row_key
      ) as lines,
      count(*)::integer as course_count,
      sum(s.duration_min)::integer as minutes,
      case when p_studio_id is null then max(s.rate_amount) filter (where s.rate_model = 'fixed') end as fixed_amount,
      coalesce(sum(s.fee), 0) as fees,
      coalesce(sum(s.provision), 0) as provision,
      (count(*) filter (where s.provision > 0))::integer as provision_count,
      coalesce(sum(ceil(s.duration_min / 60.0)) filter (where s.provision > 0), 0)::integer as provision_hours,
      (count(*) filter (where s.rate_model is null))::integer as missing_rate
    from with_prov s
    group by s.trainer_id, s.doc_kind
  ),
  coord_src as (
    select f.trainer_id, f.studio_id, st.name as studio_name, f.amount,
           billing_month_contract(p_company_id, f.trainer_id, 'credit_note', v_from) as fc
    from studio_coordination_fees f
    join studios st on st.id = f.studio_id
    where p_studio_id is null and f.company_id = p_company_id
  ),
  -- Angestellte bekommen die Pauschale über die Lohnliste, nicht über einen Beleg. Ohne
  -- Freiberufler-Vertrag im Monat (z. B. vor Vertragsbeginn) gibt es keine Pauschale.
  coord as (
    select c.trainer_id,
           jsonb_agg(jsonb_build_object('studio_id', c.studio_id, 'studio', c.studio_name, 'amount', c.amount)
                     order by c.studio_name, c.studio_id) as items,
           sum(c.amount) as amount,
           max(coalesce((c.fc).credit_note_form, 'list')) as form
    from coord_src c
    where (c.fc).id is not null
    group by c.trainer_id
  ),
  credit_courses as (
    select coalesce(ca.trainer_id, co.trainer_id) as trainer_id,
           ca.employment_type,
           coalesce(ca.lines, '[]'::jsonb) as lines,
           coalesce(ca.course_count, 0) as course_count,
           coalesce(ca.minutes, 0) as minutes,
           ca.fixed_amount,
           coalesce(ca.fees, 0) as fees,
           coalesce(ca.provision, 0) as provision,
           coalesce(ca.provision_count, 0) as provision_count,
           coalesce(ca.provision_hours, 0) as provision_hours,
           co.items as coord_items,
           coalesce(co.amount, 0) as coord_amount,
           coalesce(ca.missing_rate, 0) as missing_rate
    from (select * from course_agg x where x.doc_kind = 'credit_note') ca
    full join (
      -- Zeile auf der Kurs-Gutschrift; bei „Eine Summenzeile“ immer im selben Betrag.
      select * from coord y where v_rules.coordination_document = 'line' or y.form = 'summary'
    ) co on co.trainer_id = ca.trainer_id
  ),
  credit_calc as (
    select cc.*,
           coalesce((k.c).credit_note_form, 'list') as form,
           (k.c).credit_note_label as label,
           cc.fees + coalesce(cc.fixed_amount, 0) + cc.provision + cc.coord_amount as pre_net
    from credit_courses cc
    cross join lateral (
      select billing_month_contract(p_company_id, cc.trainer_id, 'credit_note', v_from) as c
    ) k
  ),
  credit_final as (
    select x.*,
           case when v_deduct and x.pre_net > 0 and x.pre_net >= v_rules.deduction_min_net
                then least(v_rules.deduction_amount, x.pre_net)
                else 0::numeric end as deduction
    from credit_calc x
  )
  select f.trainer_id, 'credit_note'::text, 'courses'::text, f.employment_type, f.lines,
         f.course_count, f.minutes, f.fixed_amount, f.pre_net - f.deduction, f.missing_rate,
         jsonb_strip_nulls(jsonb_build_object(
           'provision', case when f.provision > 0 then jsonb_build_object(
               'amount', f.provision, 'count', f.provision_count, 'hours', f.provision_hours,
               'rate', v_rules.provision_amount) end,
           'coordination', case when f.coord_amount > 0 then f.coord_items end,
           'deduction', case when f.deduction > 0 then jsonb_build_object(
               'label', v_rules.deduction_label, 'amount', f.deduction) end,
           'summary', case
               when f.form = 'summary' then jsonb_build_object(
                 'label', coalesce(nullif(trim(f.label), ''), 'Kurskoordination'), 'amount', f.pre_net)
               -- Zusammengefasste Gutschrift: Kurse + Kurskoordination als ein Betrag.
               when v_rules.coordination_document = 'line' and f.coord_amount > 0 then jsonb_build_object(
                 'label', coalesce(nullif(trim(v_rules.coordination_label), ''), 'Kurskoordination'),
                 'amount', f.pre_net)
             end
         ))
  from credit_final f
  union all
  select s.trainer_id, 'statement'::text, 'courses'::text, s.employment_type, s.lines,
         s.course_count, s.minutes, s.fixed_amount, s.fees + coalesce(s.fixed_amount, 0) + s.provision,
         s.missing_rate,
         case when s.provision > 0 then jsonb_build_object('provision', jsonb_build_object(
             'amount', s.provision, 'count', s.provision_count, 'hours', s.provision_hours,
             'rate', v_rules.provision_amount))
              else '{}'::jsonb end
  from course_agg s
  where s.doc_kind = 'statement'
  union all
  select c.trainer_id, 'credit_note'::text, 'coordination'::text, 'freelancer'::text, '[]'::jsonb,
         0, 0, null::numeric, c.amount, 0, jsonb_build_object('coordination', c.items)
  from coord c
  where v_rules.coordination_document = 'own' and c.form <> 'summary' and c.amount > 0;
end;
$$;

create or replace function get_billing_export(
  target_company_id uuid,
  p_month date,
  p_scope text default 'company',
  p_studio_id uuid default null,
  p_trainer_id uuid default null
)
returns table (
  row_key text,
  session_id uuid,
  studio_id uuid,
  studio_name text,
  course_date date,
  start_time time,
  end_time time,
  duration_min integer,
  course_type_name text,
  trainer_id uuid,
  trainer_name text,
  trainer_email text,
  trainer_kleinunternehmer boolean,
  category text,
  substituted_trainer_name text,
  is_ad_hoc boolean,
  notes text,
  employment_type text,
  rate_model text,
  rate_amount numeric,
  fee numeric,
  participant_count integer,
  provision numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_full_admin boolean;
  v_from date;
  v_to date;
  v_studio_ids uuid[];
  v_trainer_id uuid;
  v_rules company_billing_rules;
begin
  if v_uid is null or target_company_id is null then
    raise exception 'not_authorized';
  end if;

  if p_month is null then
    raise exception 'invalid_month';
  end if;

  v_from := date_trunc('month', p_month)::date;
  v_to := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;

  if p_scope = 'company' then
    v_is_full_admin := can_read_company_billing(target_company_id);

    if not (v_is_full_admin or is_company_coordinator(target_company_id)) then
      raise exception 'not_authorized';
    end if;

    if not v_is_full_admin and p_studio_id is not null and not is_studio_coordinator(p_studio_id) then
      raise exception 'not_authorized';
    end if;

    select coalesce(array_agg(s.id), '{}')
    into v_studio_ids
    from studios s
    where s.company_id = target_company_id
      and (p_studio_id is null or s.id = p_studio_id)
      and (v_is_full_admin or is_studio_coordinator(s.id));

    v_trainer_id := p_trainer_id;
  elsif p_scope = 'mine' then
    -- Trainer:innen sehen ausschließlich eigene Kurse, egal welcher Filter übergeben wird.
    if p_trainer_id is not null and p_trainer_id <> v_uid then
      raise exception 'not_authorized';
    end if;

    if not exists (
      select 1 from contracts c
      where c.trainer_id = v_uid
        and c.company_id = target_company_id
        and c.status in ('active', 'ended')
    ) then
      raise exception 'not_authorized';
    end if;

    select coalesce(array_agg(s.id), '{}')
    into v_studio_ids
    from studios s
    where s.company_id = target_company_id
      and (p_studio_id is null or s.id = p_studio_id);

    v_trainer_id := v_uid;
  else
    raise exception 'invalid_scope';
  end if;

  v_rules := billing_rules_for(target_company_id);

  return query
    select r.*,
           cs.participant_count,
           case
             when r.category in ('given', 'substitution') and r.rate_model is not null
                  and (billing_contract_on(target_company_id, r.trainer_id, r.course_date)).id is not null
               then billing_provision_amount(v_rules, r.studio_id, r.course_type_name, r.course_date, r.start_time, r.duration_min, cs.participant_count)
             else 0::numeric
           end
    from billing_export_rows(target_company_id, v_from, v_to, v_studio_ids, v_trainer_id) r
    left join course_sessions cs on cs.id = r.session_id;
end;
$$;

create or replace function get_payroll(target_company_id uuid, p_month date)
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
             when (billing_contract_on(target_company_id, r.trainer_id, r.course_date)).id is not null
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

create or replace function guard_contract_billing_options()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if (tg_op = 'INSERT' and (new.supplier_number is not null
                            or new.credit_note_form <> 'list' or new.credit_note_label is not null))
     or (tg_op = 'UPDATE' and (new.supplier_number is distinct from old.supplier_number
                               or new.credit_note_form is distinct from old.credit_note_form
                               or new.credit_note_label is distinct from old.credit_note_label)) then
    if not (is_platform_admin() or is_company_admin(new.company_id)) then
      raise exception 'not_authorized';
    end if;
  end if;
  return new;
end;
$$;

drop function if exists get_contract_billing_options(uuid);
create function get_contract_billing_options(target_company_id uuid)
returns table (
  contract_id uuid,
  trainer_id uuid,
  supplier_number text,
  credit_note_form text,
  credit_note_label text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select c.id, c.trainer_id, c.supplier_number, c.credit_note_form, c.credit_note_label
    from contracts c
    where c.company_id = target_company_id;
end;
$$;

drop function if exists set_contract_billing_options(uuid, text, boolean, text, text);
create function set_contract_billing_options(
  target_contract_id uuid,
  p_supplier_number text,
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
      -- Die Gutschrift-Form gibt es nur bei Freiberufler:innen.
      credit_note_form = case when v_type = 'freelancer' then coalesce(p_credit_note_form, 'list') else 'list' end,
      credit_note_label = case when v_type = 'freelancer' then nullif(trim(p_credit_note_label), '') else null end
  where id = target_contract_id;
end;
$$;

revoke all on function
  get_contract_billing_options(uuid),
  set_contract_billing_options(uuid, text, text, text)
from public, anon;

grant execute on function
  get_contract_billing_options(uuid),
  set_contract_billing_options(uuid, text, text, text)
to authenticated, service_role;

alter table contracts drop column provision_enabled;

notify pgrst, 'reload schema';
