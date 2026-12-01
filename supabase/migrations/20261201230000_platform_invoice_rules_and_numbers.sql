-- class-y-Rechnungen: neue Zählregel + 50-€-Freigrenze, Monats-Nummernkreis mit Kürzel,
-- Beta-Rabatt für Bestandskunden entfernen (Entscheidung jd, 01.12.2026).
--
-- 1. Freiberufliche-Freigrenze (company_platform_pricing.freelancer_min_net, Standard 50,00 €):
--    - Jede aktive Kurs-Gutschrift (purpose = 'courses') ab Freigrenze (Netto vor Abzug) zählt 1×.
--    - Eigene KK-Gutschrift (purpose = 'coordination') zählt nicht doppelt, aber 1× als Fallback,
--      wenn die Person im Monat keine gezählte Kurs-Gutschrift hat und >= Freigrenze liegt.
--    - Vor Belegerstellung (Vorschau aus getrackten Kursen) zählt jede unberechnete freiberufliche
--      Person 1×, wenn ihr Kurshonorar (bzw. Monatspauschale) im Monat >= Freigrenze liegt.
--    - Angestellte / Minijobber zählen unverändert ohne Freigrenze.
--
-- 2. Rechnungsnummern-Schema:
--    - Erstausstellung: {PREFIX}-{YYYY}-{MM}-{KÜRZEL} (Leistungsmonat, z. B. CY-2027-01-BFCN)
--    - Stornorechnung:  {PREFIX}-{YYYY}-{MM}-{KÜRZEL}-S1 (-S2, …)
--    - Neuausstellung:  {PREFIX}-{YYYY}-{MM}-{KÜRZEL}-01 (-02, …)
--    - companies.studio_code wird eindeutig (Unique-Index) und beim Ausstellen Pflicht
--      (Problemcode recipient_code_missing).
--
-- 3. Beta-Rabatt entfernen & Rabatt-Fenster korrigieren:
--    - bene System und beneFit MS1: Rabatt auf 0 %.
--    - Rabatte (erster Rabatt und Folgerabatt) greifen erst ab billing_start.

-- ─────────────────────────────────────────────────────────────────
-- 1. Eindeutiges Firmenkürzel & Freigrenze im Pricing
-- ─────────────────────────────────────────────────────────────────
create unique index if not exists companies_studio_code_unique
  on companies (upper(btrim(studio_code)))
  where studio_code is not null and btrim(studio_code) <> '';

alter table company_platform_pricing
  add column if not exists freelancer_min_net numeric(10, 2) not null default 50
    check (freelancer_min_net >= 0);

comment on column company_platform_pricing.freelancer_min_net is
  'Freigrenze (Netto vor Abzug) für Freiberufliche: Gutschriften/Kurse darunter werden nicht berechnet (0 = keine Grenze).';

-- bene System (5f5873e4-…) und beneFit MS1 (23463d1a-…): Beta-Rabatt komplett entfernen.
update company_platform_pricing
set discount_percent = 0,
    discount_until = null,
    discount_base_only = false,
    followup_discount_percent = 0,
    updated_at = now()
where company_id in ('5f5873e4-9e1f-4c15-9cf5-a67c28405872', '23463d1a-4ad1-4e4a-aa3e-777a713f1a9a');

-- ─────────────────────────────────────────────────────────────────
-- 2. Zählregel für aktive Freiberufliche (Gutschriften >= Freigrenze) & Angestellte
-- ─────────────────────────────────────────────────────────────────
create or replace function platform_invoice_active_people(p_company_id uuid, p_month date)
returns table (freelancers integer, employees integer)
language sql stable security definer set search_path = public as $$
  with bounds as (
    select date_trunc('month', p_month)::date as v_from,
           (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date as v_to,
           coalesce(
             (select freelancer_min_net from company_platform_pricing where company_id = p_company_id),
             50::numeric
           ) as v_min_net
  ),
  active_docs as (
    select d.id,
           d.trainer_id,
           d.kind,
           coalesce(d.purpose, 'courses') as purpose,
           d.net + coalesce((d.snapshot->'extras'->'deduction'->>'amount')::numeric, 0) as pre_net
    from billing_documents d, bounds b
    where d.company_id = p_company_id
      and d.month = b.v_from
      and d.kind in ('credit_note', 'statement')
      and d.status not in ('cancelled', 'superseded')
  ),
  course_rows as (
    select r.trainer_id,
           case when coalesce(r.employment_type, 'freelancer') = 'freelancer'
                then 'freelancer' else 'employee' end as person_kind,
           r.rate_model,
           r.rate_amount,
           coalesce(r.fee, 0) as fee
    from bounds b,
         billing_export_rows(
           p_company_id, b.v_from, b.v_to,
           (select coalesce(array_agg(id), '{}') from studios where company_id = p_company_id),
           null) r
    where r.category in ('given', 'substitution')
  ),
  -- Wer im Monat freiberuflich aktiv war (auch unterhalb der Freigrenze), zählt nicht als angestellt.
  any_freelancer as (
    select trainer_id from active_docs where kind = 'credit_note'
    union
    select trainer_id from course_rows where person_kind = 'freelancer'
  ),
  -- Jede aktive Kurs-Gutschrift ab Freigrenze zählt 1×.
  counted_course_cn as (
    select d.trainer_id, count(*)::integer as cnt
    from active_docs d, bounds b
    where d.kind = 'credit_note'
      and d.purpose = 'courses'
      and d.pre_net >= b.v_min_net
    group by d.trainer_id
  ),
  -- Eigene KK-Gutschrift zählt nur 1× als Fallback, wenn keine gezählte Kurs-Gutschrift existiert.
  counted_coord_cn as (
    select distinct d.trainer_id
    from active_docs d, bounds b
    where d.kind = 'credit_note'
      and d.purpose = 'coordination'
      and d.pre_net >= b.v_min_net
      and not exists (select 1 from counted_course_cn c where c.trainer_id = d.trainer_id)
  ),
  -- Vorschau vor Belegerstellung: Freiberufliche mit getrackten Kursen ohne Gutschrift im Monat.
  counted_unbilled_freelancers as (
    select c.trainer_id
    from course_rows c, bounds b
    where c.person_kind = 'freelancer'
      and not exists (
        select 1 from active_docs d
        where d.trainer_id = c.trainer_id and d.kind = 'credit_note'
      )
    group by c.trainer_id, b.v_min_net
    having sum(c.fee) + coalesce(max(case when c.rate_model = 'fixed' then c.rate_amount else 0 end), 0) >= b.v_min_net
  ),
  -- Angestellte (ohne Freigrenze), die nicht zugleich freiberuflich aktiv waren.
  employee_people as (
    select trainer_id
    from (
      select trainer_id from course_rows where person_kind = 'employee'
      union
      select trainer_id from active_docs where kind = 'statement'
    ) e
    where not exists (select 1 from any_freelancer f where f.trainer_id = e.trainer_id)
  )
  select
    (
      coalesce((select sum(cnt) from counted_course_cn), 0)
      + coalesce((select count(*) from counted_coord_cn), 0)
      + coalesce((select count(*) from counted_unbilled_freelancers), 0)
    )::integer as freelancers,
    (select count(*) from employee_people)::integer as employees;
$$;

revoke all on function platform_invoice_active_people(uuid, date) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 3. Berechnung & Company-Preisanzeige (Rabatt erst ab billing_start, freelancer_min_net)
-- ─────────────────────────────────────────────────────────────────
create or replace function platform_invoice_compute(p_company_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_pricing company_platform_pricing;
  v_studios integer;
  v_freelancers integer;
  v_employees integer;
  v_statements integer := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(12, 2);
  v_discount_label text;
  v_discount_percent numeric(5, 2) := 0;
  v_discount_base_only boolean := false;
  v_discount numeric(12, 2) := 0;
  v_net numeric(12, 2);
begin
  select * into v_pricing from company_platform_pricing where company_id = p_company_id;
  if not found then
    v_pricing.base_fee := 22;
    v_pricing.extra_studio_fee := 19;
    v_pricing.freelancer_fee := 2.50;
    v_pricing.employee_fee := 1.25;
    v_pricing.freelancer_min_net := 50;
    v_pricing.discount_percent := 0;
    v_pricing.followup_discount_percent := 0;
    v_pricing.discount_base_only := false;
  end if;

  select count(*)::integer into v_studios
  from studios where company_id = p_company_id and created_at::date <= v_month_end;

  select a.freelancers, a.employees into v_freelancers, v_employees
  from platform_invoice_active_people(p_company_id, v_month) a;

  v_lines := v_lines || jsonb_build_object(
    'key', 'base', 'quantity', 1, 'unit_price', v_pricing.base_fee, 'amount', v_pricing.base_fee);
  if v_studios > 1 and v_pricing.extra_studio_fee > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'extra_studios', 'quantity', v_studios - 1, 'unit_price', v_pricing.extra_studio_fee,
      'amount', round((v_studios - 1) * v_pricing.extra_studio_fee, 2));
  end if;
  if v_freelancers > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'freelancers', 'quantity', v_freelancers, 'unit_price', v_pricing.freelancer_fee,
      'amount', round(v_freelancers * v_pricing.freelancer_fee, 2));
  end if;
  -- Angestellte mit eigenem Beleg (Tätigkeitsnachweis) kosten wie eine Gutschrift.
  v_statements := least(platform_invoice_statement_people(p_company_id, v_month), v_employees);
  if v_employees - v_statements > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'employees', 'quantity', v_employees - v_statements, 'unit_price', v_pricing.employee_fee,
      'amount', round((v_employees - v_statements) * v_pricing.employee_fee, 2));
  end if;
  if v_statements > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'employees_statement', 'quantity', v_statements, 'unit_price', v_pricing.freelancer_fee,
      'amount', round(v_statements * v_pricing.freelancer_fee, 2));
  end if;

  select coalesce(sum((l->>'amount')::numeric), 0) into v_subtotal from jsonb_array_elements(v_lines) l;

  if v_pricing.company_id is not null and v_month >= v_pricing.billing_start then
    if v_pricing.discount_percent > 0
       and (v_pricing.discount_until is null or v_month <= v_pricing.discount_until) then
      v_discount_label := v_pricing.discount_label;
      v_discount_percent := v_pricing.discount_percent;
      v_discount_base_only := v_pricing.discount_base_only;
    elsif v_pricing.followup_discount_percent > 0 then
      v_discount_label := v_pricing.followup_discount_label;
      v_discount_percent := v_pricing.followup_discount_percent;
    end if;
  end if;

  if v_discount_percent > 0 then
    v_discount := round(
      case when v_discount_base_only then v_pricing.base_fee else v_subtotal end * v_discount_percent / 100, 2);
    v_lines := v_lines || jsonb_build_object(
      'key', 'discount', 'label', v_discount_label, 'percent', v_discount_percent,
      'base_only', v_discount_base_only,
      'quantity', 1, 'unit_price', -v_discount, 'amount', -v_discount);
  end if;

  v_net := v_subtotal - v_discount;

  return jsonb_build_object(
    'company_id', p_company_id,
    'period_month', v_month,
    'period_from', v_month,
    'period_to', v_month_end,
    'pricing_configured', v_pricing.company_id is not null,
    'billing_start', v_pricing.billing_start,
    'counts', jsonb_build_object(
      'studios', v_studios, 'freelancers', v_freelancers, 'employees', v_employees,
      'employees_statement', v_statements),
    'lines', v_lines,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'net', v_net,
    'vat', 0,
    'total', v_net
  );
end;
$$;

revoke all on function platform_invoice_compute(uuid, date) from public, anon, authenticated;

create or replace function get_company_platform_pricing(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pricing company_platform_pricing;
  v_month date := date_trunc('month', current_date)::date;
  v_active boolean;
  v_first boolean;
begin
  if not can_read_company_billing(p_company_id) then
    raise exception 'not_authorized';
  end if;

  select * into v_pricing from company_platform_pricing where company_id = p_company_id;
  if not found then
    return jsonb_build_object(
      'configured', false, 'base_fee', 22, 'extra_studio_fee', 19, 'freelancer_fee', 2.50,
      'employee_fee', 1.25, 'freelancer_min_net', 50, 'discount_percent', 0, 'discount_label', null,
      'discount_until', null, 'discount_base_only', false, 'followup_discount_percent', 0, 'billing_start', null);
  end if;

  v_active := v_month >= v_pricing.billing_start;
  v_first := v_active
    and v_pricing.discount_percent > 0
    and (v_pricing.discount_until is null or v_month <= v_pricing.discount_until);

  return jsonb_build_object(
    'configured', true,
    'base_fee', v_pricing.base_fee,
    'extra_studio_fee', v_pricing.extra_studio_fee,
    'freelancer_fee', v_pricing.freelancer_fee,
    'employee_fee', v_pricing.employee_fee,
    'freelancer_min_net', v_pricing.freelancer_min_net,
    'billing_start', v_pricing.billing_start,
    'discount_percent', case when v_first then v_pricing.discount_percent
                             when v_active then v_pricing.followup_discount_percent
                             else 0 end,
    'discount_label', case when v_first then v_pricing.discount_label
                           when v_active and v_pricing.followup_discount_percent > 0 then v_pricing.followup_discount_label end,
    'discount_until', case when v_first then v_pricing.discount_until end,
    'discount_base_only', v_first and v_pricing.discount_base_only,
    'followup_discount_percent', case when v_first then v_pricing.followup_discount_percent else 0 end
  );
end;
$$;

revoke all on function get_company_platform_pricing(uuid) from public, anon;
grant execute on function get_company_platform_pricing(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 4. Rechnungsnummern: {PREFIX}-{YYYY}-{MM}-{KÜRZEL} (-S1 Storno, -01 Korrektur)
-- ─────────────────────────────────────────────────────────────────
create or replace function next_platform_invoice_number_for(
  p_company_id uuid,
  p_period_month date,
  p_kind text,
  p_studio_code text default null,
  p_fallback_base text default null
)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_period_month)::date;
  v_prefix text;
  v_code text;
  v_base text;
  v_existing integer;
  v_seq integer;
  v_candidate text;
begin
  select number_prefix into v_prefix from platform_invoice_issuer where id;
  v_prefix := coalesce(nullif(upper(btrim(v_prefix)), ''), 'CY');

  v_code := coalesce(
    nullif(upper(btrim(p_studio_code)), ''),
    (select nullif(upper(btrim(studio_code)), '') from companies where id = p_company_id)
  );

  if v_code is not null then
    v_base := v_prefix || '-' || to_char(v_month, 'YYYY-MM') || '-' || v_code;
  elsif p_kind = 'cancellation' and nullif(btrim(p_fallback_base), '') is not null then
    v_base := btrim(p_fallback_base);
  else
    raise exception 'recipient_code_missing';
  end if;

  if p_kind = 'cancellation' then
    select count(*)::integer into v_existing
    from platform_invoices
    where kind = 'cancellation'
      and (
        (p_company_id is not null and company_id = p_company_id and period_month = v_month)
        or number like v_base || '-S%'
      );
    v_seq := v_existing + 1;
    loop
      v_candidate := v_base || '-S' || v_seq::text;
      exit when not exists (select 1 from platform_invoices where number = v_candidate);
      v_seq := v_seq + 1;
    end loop;
    return v_candidate;
  end if;

  select count(*)::integer into v_existing
  from platform_invoices
  where kind = 'invoice'
    and company_id = p_company_id
    and period_month = v_month;

  if v_existing = 0 and not exists (select 1 from platform_invoices where number = v_base) then
    return v_base;
  end if;

  v_seq := greatest(v_existing, 1);
  loop
    v_candidate := v_base || '-' || lpad(v_seq::text, 2, '0');
    exit when not exists (select 1 from platform_invoices where number = v_candidate);
    v_seq := v_seq + 1;
  end loop;
  return v_candidate;
end;
$$;

revoke all on function next_platform_invoice_number_for(uuid, date, text, text, text)
  from public, anon, authenticated;

-- Vorschau prüft jetzt zusätzlich das Firmenkürzel (recipient_code_missing).
create or replace function get_platform_invoice_preview(p_company_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_result jsonb;
  v_problems text[] := '{}';
  v_issuer platform_invoice_issuer;
  v_company companies;
  v_month date := date_trunc('month', p_month)::date;
  v_existing platform_invoices;
  v_previous platform_invoices;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;

  select * into v_company from companies where id = p_company_id;
  if not found then
    raise exception 'company_not_found';
  end if;

  v_result := platform_invoice_compute(p_company_id, v_month);

  select * into v_issuer from platform_invoice_issuer where id;
  if not found or btrim(v_issuer.name) = '' or v_issuer.street is null or v_issuer.postal_code is null
     or v_issuer.city is null or (v_issuer.tax_number is null and v_issuer.vat_id is null) then
    v_problems := array_append(v_problems, 'issuer_incomplete');
  end if;
  if v_company.street is null or v_company.postal_code is null or v_company.city is null then
    v_problems := array_append(v_problems, 'recipient_address_incomplete');
  end if;
  if v_company.studio_code is null or btrim(v_company.studio_code) = '' then
    v_problems := array_append(v_problems, 'recipient_code_missing');
  end if;
  if not (v_result->>'pricing_configured')::boolean then
    v_problems := array_append(v_problems, 'pricing_missing');
  elsif v_month < (v_result->>'billing_start')::date then
    v_problems := array_append(v_problems, 'before_billing_start');
  end if;
  if v_month > date_trunc('month', current_date)::date then
    v_problems := array_append(v_problems, 'month_in_future');
  elsif v_month = date_trunc('month', current_date)::date then
    v_problems := array_append(v_problems, 'month_not_finished');
  end if;

  select * into v_existing from platform_invoices
  where company_id = p_company_id and period_month = v_month and kind = 'invoice' and status <> 'cancelled';
  if found then
    v_problems := array_append(v_problems, 'already_issued');
  end if;

  select * into v_previous from platform_invoices
  where company_id = p_company_id and period_month = v_month and kind = 'invoice' and status = 'cancelled'
  order by cancelled_at desc nulls last, created_at desc
  limit 1;

  return v_result || jsonb_build_object(
    'problems', to_jsonb(v_problems),
    'existing_invoice_id', v_existing.id,
    'existing_invoice_number', v_existing.number,
    'existing_invoice', case when v_existing.id is null then null else jsonb_build_object(
      'id', v_existing.id, 'number', v_existing.number, 'issue_date', v_existing.issue_date,
      'status', v_existing.status, 'total', v_existing.total,
      'counts', v_existing.snapshot->'counts', 'lines', v_existing.snapshot->'lines') end,
    'previous_invoice', case when v_previous.id is null then null else jsonb_build_object(
      'id', v_previous.id, 'number', v_previous.number, 'issue_date', v_previous.issue_date,
      'status', v_previous.status, 'total', v_previous.total,
      'counts', v_previous.snapshot->'counts', 'lines', v_previous.snapshot->'lines') end);
end;
$$;

revoke all on function get_platform_invoice_preview(uuid, date) from public, anon;
grant execute on function get_platform_invoice_preview(uuid, date) to authenticated;

create or replace function issue_platform_invoice(p_company_id uuid, p_month date, p_issue_date date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_issue_date date := coalesce(p_issue_date, current_date);
  v_preview jsonb;
  v_problem text;
  v_issuer jsonb;
  v_number text;
  v_id uuid;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;

  -- Gleichzeitiges Ausstellen für dieselbe Company verhindern.
  perform pg_advisory_xact_lock(hashtext('platform_invoice:' || p_company_id::text));

  v_preview := get_platform_invoice_preview(p_company_id, v_month);
  v_problem := v_preview->'problems'->>0;
  if v_problem is not null then
    raise exception '%', v_problem;
  end if;

  v_issuer := platform_invoice_issuer_snapshot();
  v_number := next_platform_invoice_number_for(p_company_id, v_month, 'invoice');

  insert into platform_invoices (
    company_id, kind, number, period_month, issue_date, due_date, status, net, total, snapshot, created_by)
  values (
    p_company_id, 'invoice', v_number, v_month, v_issue_date,
    v_issue_date + (v_issuer->>'payment_days')::integer, 'issued',
    (v_preview->>'net')::numeric, (v_preview->>'total')::numeric,
    jsonb_build_object(
      'issuer', v_issuer,
      'recipient', platform_invoice_recipient(p_company_id),
      'period_from', v_preview->'period_from',
      'period_to', v_preview->'period_to',
      'counts', v_preview->'counts',
      'lines', v_preview->'lines',
      'subtotal', v_preview->'subtotal',
      'discount', v_preview->'discount',
      'net', v_preview->'net',
      'vat', 0,
      'total', v_preview->'total'),
    auth.uid())
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function issue_platform_invoice(uuid, date, date) from public, anon;
grant execute on function issue_platform_invoice(uuid, date, date) to authenticated;

create or replace function cancel_platform_invoice(p_invoice_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inv platform_invoices;
  v_number text;
  v_id uuid;
  v_snapshot jsonb;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;

  select * into v_inv from platform_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'invoice_not_found';
  end if;
  if v_inv.kind <> 'invoice' or v_inv.status = 'cancelled' then
    raise exception 'invoice_not_cancellable';
  end if;

  perform pg_advisory_xact_lock(hashtext('platform_invoice:' || coalesce(v_inv.company_id::text, v_inv.id::text)));

  v_number := next_platform_invoice_number_for(
    v_inv.company_id,
    v_inv.period_month,
    'cancellation',
    v_inv.snapshot->'recipient'->>'studio_code',
    v_inv.number
  );

  select jsonb_set(
           jsonb_set(
             jsonb_set(
               jsonb_set(v_inv.snapshot, '{lines}',
                 coalesce((select jsonb_agg(l || jsonb_build_object(
                             'unit_price', -(l->>'unit_price')::numeric,
                             'amount', -(l->>'amount')::numeric))
                           from jsonb_array_elements(v_inv.snapshot->'lines') l), '[]'::jsonb)),
               '{net}', to_jsonb(-v_inv.net)),
             '{total}', to_jsonb(-v_inv.total)),
           '{cancels_number}', to_jsonb(v_inv.number))
    into v_snapshot;
  v_snapshot := v_snapshot || jsonb_build_object(
    'subtotal', -(v_inv.snapshot->>'subtotal')::numeric,
    'discount', -(v_inv.snapshot->>'discount')::numeric,
    'cancels_issue_date', v_inv.issue_date,
    'issuer', coalesce(platform_invoice_issuer_snapshot(), v_inv.snapshot->'issuer'));

  insert into platform_invoices (
    company_id, kind, number, period_month, issue_date, due_date, status, cancels_id, net, total,
    snapshot, created_by)
  values (
    v_inv.company_id, 'cancellation', v_number, v_inv.period_month, current_date, current_date,
    'issued', v_inv.id, -v_inv.net, -v_inv.total, v_snapshot, auth.uid())
  returning id into v_id;

  update platform_invoices set status = 'cancelled', cancelled_at = now() where id = v_inv.id;

  update platform_invoice_correction_requests
  set status = 'done', resolved_at = now(), resolved_by = auth.uid()
  where invoice_id = v_inv.id and status = 'open';

  return v_id;
end;
$$;

revoke all on function cancel_platform_invoice(uuid) from public, anon;
grant execute on function cancel_platform_invoice(uuid) to authenticated;

notify pgrst, 'reload schema';
