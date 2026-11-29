-- Provision nach Teilnehmerzahl auch für Minijob und Festanstellung (wie gsystem
-- benefit_muenster get_provision): contracts.provision_enabled wirkt unabhängig von der
-- Beschäftigungsart.
--   * Tätigkeitsnachweis: Provision je Kurs in den Zeilen, als eigene Position in
--     snapshot.extras.provision und im Betrag (net/gross). Ohne Provision bleibt alles wie bisher,
--     bestehende Nachweise gelten weiter als „unverändert“.
--   * Lohnliste (get_payroll) rechnete die Provision schon für Angestellte; bei Festgehalt steht sie
--     als eigener Betrag in der Zeile „Provision Teilnehmer:innen“.
--   * Monats-Export (get_billing_export): neue Spalten participant_count und provision je Kurs.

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
                  and coalesce((billing_contract_on(p_company_id, a.trainer_id, a.course_date)).provision_enabled, false)
               then billing_provision_amount(v_rules, a.course_date, a.start_time, a.duration_min, cs.participant_count)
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
           billing_month_contract(p_company_id, f.trainer_id, 'credit_note', v_from) as fc,
           billing_month_contract(p_company_id, f.trainer_id, 'statement', v_from) as ec
    from studio_coordination_fees f
    join studios st on st.id = f.studio_id
    where v_rules.coordination_enabled and p_studio_id is null and f.company_id = p_company_id
  ),
  -- Angestellte bekommen die Pauschale über die Lohnliste, nicht über einen Beleg.
  coord as (
    select c.trainer_id,
           jsonb_agg(jsonb_build_object('studio_id', c.studio_id, 'studio', c.studio_name, 'amount', c.amount)
                     order by c.studio_name, c.studio_id) as items,
           sum(c.amount) as amount,
           max(coalesce((c.fc).credit_note_form, 'list')) as form
    from coord_src c
    where (c.fc).id is not null or (c.ec).id is null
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
           'summary', case when f.form = 'summary' then jsonb_build_object(
               'label', coalesce(nullif(trim(f.label), ''), 'Kurskoordination'), 'amount', f.pre_net) end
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
  where v_rules.coordination_document = 'own' and c.form <> 'summary';
end;
$$;

revoke all on function billing_compute(uuid, date, uuid) from public, anon, authenticated;

drop function if exists get_billing_export(uuid, date, text, uuid, uuid);
create function get_billing_export(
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
                  and coalesce((billing_contract_on(target_company_id, r.trainer_id, r.course_date)).provision_enabled, false)
               then billing_provision_amount(v_rules, r.course_date, r.start_time, r.duration_min, cs.participant_count)
             else 0::numeric
           end
    from billing_export_rows(target_company_id, v_from, v_to, v_studio_ids, v_trainer_id) r
    left join course_sessions cs on cs.id = r.session_id;
end;
$$;

revoke all on function get_billing_export(uuid, date, text, uuid, uuid) from public, anon;
grant execute on function get_billing_export(uuid, date, text, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
