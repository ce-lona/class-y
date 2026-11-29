-- class-y-Rechnungen an die Companies (Nutzungsgebühr der Plattform).
--
-- Absenderin ist die Plattform-Betreiberin (Kleinunternehmerin nach § 19 UStG, daher ohne
-- Umsatzsteuer). Preise je Company und Monat:
--   Grundgebühr inkl. 1 Studio, je weiteres Studio, je aktive freiberufliche Person,
--   je aktive angestellte Person (Minijob, festangestellt), abzüglich Rabatt (eigene Zeile).
-- Aktive Person = mindestens ein gegebener Kurs (regulär, Vertretung, Team Teach) oder ein
-- ausgestellter Beleg (Gutschrift/Tätigkeitsnachweis) in dieser Company im Monat. Wer im Monat
-- freiberuflich und angestellt tätig war, zählt einmal als freiberuflich.
--
-- Ausstellen, Stornieren und "bezahlt" setzen dürfen nur Plattform-Admins. Lesen dürfen
-- zusätzlich die Company-Admins und die Buchhaltung der jeweiligen Company
-- (siehe can_read_platform_invoices). Es werden keine Mails verschickt.

-- ─────────────────────────────────────────────────────────────────
-- 1. ABSENDERIN (eine Zeile)
-- ─────────────────────────────────────────────────────────────────
create table platform_invoice_issuer (
  id              boolean primary key default true check (id),
  name            text not null default '',
  business_name   text,
  street          text,
  house_number    text,
  postal_code     text,
  city            text,
  country         text not null default 'DE',
  email           text,
  phone           text,
  website         text,
  tax_number      text,
  vat_id          text,
  small_business  boolean not null default true,
  account_holder  text,
  iban            text check (iban is null or is_valid_iban(iban)),
  bic             text,
  bank_name       text,
  number_prefix   text not null default 'CY' check (number_prefix ~ '^[A-Z0-9]{1,8}$'),
  payment_days    integer not null default 14 check (payment_days between 0 and 90),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references profiles(id) on delete set null
);

alter table platform_invoice_issuer enable row level security;

create policy "platform_invoice_issuer: platform_admin liest"
  on platform_invoice_issuer for select using (is_platform_admin());
create policy "platform_invoice_issuer: platform_admin legt an"
  on platform_invoice_issuer for insert with check (is_platform_admin());
create policy "platform_invoice_issuer: platform_admin bearbeitet"
  on platform_invoice_issuer for update using (is_platform_admin()) with check (is_platform_admin());

-- ─────────────────────────────────────────────────────────────────
-- 2. PREISE UND RABATT JE COMPANY
-- ─────────────────────────────────────────────────────────────────
create table company_platform_pricing (
  company_id                uuid primary key references companies(id) on delete cascade,
  base_fee                  numeric(10, 2) not null default 29 check (base_fee >= 0),
  extra_studio_fee          numeric(10, 2) not null default 19 check (extra_studio_fee >= 0),
  freelancer_fee            numeric(10, 2) not null default 4 check (freelancer_fee >= 0),
  employee_fee              numeric(10, 2) not null default 2 check (employee_fee >= 0),
  -- erster abrechenbarer Monat (Monatserster)
  billing_start             date not null default date_trunc('month', current_date)::date
                              check (billing_start = date_trunc('month', billing_start)::date),
  -- Rabatt bis einschließlich discount_until (Monatserster), danach followup_*
  discount_label            text not null default 'Beta-Rabatt',
  discount_percent          numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  discount_until            date check (discount_until is null or discount_until = date_trunc('month', discount_until)::date),
  followup_discount_label   text not null default 'Gründungskunden-Rabatt',
  followup_discount_percent numeric(5, 2) not null default 0 check (followup_discount_percent between 0 and 100),
  updated_at                timestamptz not null default now(),
  updated_by                uuid references profiles(id) on delete set null
);

alter table company_platform_pricing enable row level security;

create policy "company_platform_pricing: platform_admin liest"
  on company_platform_pricing for select using (is_platform_admin());
create policy "company_platform_pricing: platform_admin legt an"
  on company_platform_pricing for insert with check (is_platform_admin());
create policy "company_platform_pricing: platform_admin bearbeitet"
  on company_platform_pricing for update using (is_platform_admin()) with check (is_platform_admin());
create policy "company_platform_pricing: platform_admin löscht"
  on company_platform_pricing for delete using (is_platform_admin());

-- ─────────────────────────────────────────────────────────────────
-- 3. RECHNUNGEN
-- ─────────────────────────────────────────────────────────────────
create table platform_invoice_counters (
  year        integer primary key,
  last_number integer not null default 0
);

alter table platform_invoice_counters enable row level security;
-- keine Policies: nur über security-definer-Funktionen

create table platform_invoices (
  id            uuid primary key default gen_random_uuid(),
  -- set null: Rechnungen bleiben 10 Jahre erhalten, auch wenn die Company gelöscht wird.
  -- Empfängerdaten stehen im Snapshot.
  company_id    uuid references companies(id) on delete set null,
  kind          text not null default 'invoice' check (kind in ('invoice', 'cancellation')),
  number        text not null unique,
  period_month  date not null check (period_month = date_trunc('month', period_month)::date),
  issue_date    date not null default current_date,
  due_date      date not null,
  status        text not null default 'issued' check (status in ('issued', 'paid', 'cancelled')),
  cancels_id    uuid references platform_invoices(id),
  net           numeric(12, 2) not null,
  total         numeric(12, 2) not null,
  snapshot      jsonb not null,
  paid_on       date,
  cancelled_at  timestamptz,
  created_by    uuid references profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint platform_invoices_cancellation_ref check ((kind = 'cancellation') = (cancels_id is not null))
);

create index platform_invoices_company_idx on platform_invoices (company_id, period_month desc);
-- Je Company und Monat höchstens eine gültige Rechnung.
create unique index platform_invoices_one_per_month
  on platform_invoices (company_id, period_month)
  where kind = 'invoice' and status <> 'cancelled';

-- ─────────────────────────────────────────────────────────────────
-- 4. LESERECHT (eine Stelle für Plattform-Admin, Company-Admin und Buchhaltung)
-- ─────────────────────────────────────────────────────────────────
-- Plattform-Admin, Company-Admin oder Buchhaltung (can_read_company_billing, Migration 20261129190000).
create or replace function can_read_platform_invoices(p_company_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select can_read_company_billing(p_company_id);
$$;

revoke all on function can_read_platform_invoices(uuid) from public, anon;
grant execute on function can_read_platform_invoices(uuid) to authenticated;

alter table platform_invoices enable row level security;

create policy "platform_invoices: lesen"
  on platform_invoices for select
  using (is_platform_admin() or (company_id is not null and can_read_platform_invoices(company_id)));
-- Schreiben ausschließlich über die RPCs unten.

-- ─────────────────────────────────────────────────────────────────
-- 5. BERECHNUNG
-- ─────────────────────────────────────────────────────────────────

-- Aktive Personen je Art im Monat (intern).
create or replace function platform_invoice_active_people(p_company_id uuid, p_month date)
returns table (freelancers integer, employees integer)
language sql stable security definer set search_path = public as $$
  with bounds as (
    select date_trunc('month', p_month)::date as v_from,
           (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date as v_to
  ),
  rows as (
    select r.trainer_id,
           case when coalesce(r.employment_type, 'freelancer') = 'freelancer'
                then 'freelancer' else 'employee' end as person_kind
    from bounds b,
         billing_export_rows(
           p_company_id, b.v_from, b.v_to,
           (select coalesce(array_agg(id), '{}') from studios where company_id = p_company_id),
           null) r
    where r.category in ('given', 'substitution')
    union all
    select d.trainer_id,
           case when d.kind = 'statement' then 'employee' else 'freelancer' end
    from billing_documents d, bounds b
    where d.company_id = p_company_id
      and d.month = b.v_from
      and d.kind in ('credit_note', 'statement')
      and d.status not in ('cancelled', 'superseded')
  ),
  people as (
    select trainer_id, bool_or(person_kind = 'freelancer') as is_freelancer
    from rows group by trainer_id
  )
  select (count(*) filter (where is_freelancer))::integer,
         (count(*) filter (where not is_freelancer))::integer
  from people;
$$;

-- Rechnungsinhalt für Company und Monat als JSON (intern).
create or replace function platform_invoice_compute(p_company_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_pricing company_platform_pricing;
  v_studios integer;
  v_freelancers integer;
  v_employees integer;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(12, 2);
  v_discount_label text;
  v_discount_percent numeric(5, 2) := 0;
  v_discount numeric(12, 2) := 0;
  v_net numeric(12, 2);
begin
  select * into v_pricing from company_platform_pricing where company_id = p_company_id;
  if not found then
    v_pricing.base_fee := 29;
    v_pricing.extra_studio_fee := 19;
    v_pricing.freelancer_fee := 4;
    v_pricing.employee_fee := 2;
    v_pricing.discount_percent := 0;
    v_pricing.followup_discount_percent := 0;
  end if;

  select count(*)::integer into v_studios
  from studios where company_id = p_company_id and created_at::date <= v_month_end;

  select a.freelancers, a.employees into v_freelancers, v_employees
  from platform_invoice_active_people(p_company_id, v_month) a;

  v_lines := v_lines || jsonb_build_object(
    'key', 'base', 'quantity', 1, 'unit_price', v_pricing.base_fee, 'amount', v_pricing.base_fee);
  if v_studios > 1 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'extra_studios', 'quantity', v_studios - 1, 'unit_price', v_pricing.extra_studio_fee,
      'amount', round((v_studios - 1) * v_pricing.extra_studio_fee, 2));
  end if;
  if v_freelancers > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'freelancers', 'quantity', v_freelancers, 'unit_price', v_pricing.freelancer_fee,
      'amount', round(v_freelancers * v_pricing.freelancer_fee, 2));
  end if;
  if v_employees > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'employees', 'quantity', v_employees, 'unit_price', v_pricing.employee_fee,
      'amount', round(v_employees * v_pricing.employee_fee, 2));
  end if;

  select coalesce(sum((l->>'amount')::numeric), 0) into v_subtotal from jsonb_array_elements(v_lines) l;

  if v_pricing.discount_percent > 0
     and (v_pricing.discount_until is null or v_month <= v_pricing.discount_until) then
    v_discount_label := v_pricing.discount_label;
    v_discount_percent := v_pricing.discount_percent;
  elsif v_pricing.followup_discount_percent > 0 then
    v_discount_label := v_pricing.followup_discount_label;
    v_discount_percent := v_pricing.followup_discount_percent;
  end if;

  if v_discount_percent > 0 then
    v_discount := round(v_subtotal * v_discount_percent / 100, 2);
    v_lines := v_lines || jsonb_build_object(
      'key', 'discount', 'label', v_discount_label, 'percent', v_discount_percent,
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
      'studios', v_studios, 'freelancers', v_freelancers, 'employees', v_employees),
    'lines', v_lines,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'net', v_net,
    'vat', 0,
    'total', v_net
  );
end;
$$;

-- Empfänger-/Absender-Snapshot (intern).
create or replace function platform_invoice_recipient(p_company_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', coalesce(c.legal_name, c.name),
    'display_name', c.name,
    'street', c.street, 'house_number', c.house_number,
    'postal_code', c.postal_code, 'city', c.city, 'country', c.country,
    'vat_id', c.vat_id, 'studio_code', c.studio_code, 'invoice_email', c.invoice_email
  )
  from companies c where c.id = p_company_id;
$$;

create or replace function platform_invoice_issuer_snapshot()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', i.name, 'business_name', i.business_name,
    'street', i.street, 'house_number', i.house_number,
    'postal_code', i.postal_code, 'city', i.city, 'country', i.country,
    'email', i.email, 'phone', i.phone, 'website', i.website,
    'tax_number', i.tax_number, 'vat_id', i.vat_id, 'small_business', i.small_business,
    'account_holder', coalesce(i.account_holder, i.name), 'iban', i.iban, 'bic', i.bic,
    'bank_name', i.bank_name, 'payment_days', i.payment_days
  )
  from platform_invoice_issuer i where i.id;
$$;

revoke all on function
  platform_invoice_active_people(uuid, date),
  platform_invoice_compute(uuid, date),
  platform_invoice_recipient(uuid),
  platform_invoice_issuer_snapshot()
from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 6. RPCs FÜR PLATTFORM-ADMINS
-- ─────────────────────────────────────────────────────────────────

-- Vorschau inkl. Hinweisen, was zum Ausstellen noch fehlt.
create or replace function get_platform_invoice_preview(p_company_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_result jsonb;
  v_problems text[] := '{}';
  v_issuer platform_invoice_issuer;
  v_company companies;
  v_month date := date_trunc('month', p_month)::date;
  v_existing platform_invoices;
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
  if not (v_result->>'pricing_configured')::boolean then
    v_problems := array_append(v_problems, 'pricing_missing');
  elsif v_month < (v_result->>'billing_start')::date then
    v_problems := array_append(v_problems, 'before_billing_start');
  end if;
  if v_month > date_trunc('month', current_date)::date then
    v_problems := array_append(v_problems, 'month_in_future');
  end if;

  select * into v_existing from platform_invoices
  where company_id = p_company_id and period_month = v_month and kind = 'invoice' and status <> 'cancelled';
  if found then
    v_problems := array_append(v_problems, 'already_issued');
  end if;

  return v_result || jsonb_build_object(
    'problems', to_jsonb(v_problems),
    'existing_invoice_id', v_existing.id,
    'existing_invoice_number', v_existing.number);
end;
$$;

-- Übersicht aller Companies für einen Monat.
create or replace function get_platform_invoice_overview(p_month date)
returns table (
  company_id uuid,
  company_name text,
  studio_code text,
  pricing_configured boolean,
  preview_total numeric,
  freelancers integer,
  employees integer,
  studios integer,
  invoice_id uuid,
  invoice_number text,
  invoice_status text,
  invoice_total numeric
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;

  return query
  select c.id, c.name, c.studio_code,
         (pc.p->>'pricing_configured')::boolean,
         (pc.p->>'total')::numeric,
         (pc.p->'counts'->>'freelancers')::integer,
         (pc.p->'counts'->>'employees')::integer,
         (pc.p->'counts'->>'studios')::integer,
         i.id, i.number, i.status, i.total
  from companies c
  cross join lateral (select platform_invoice_compute(c.id, v_month) as p) pc
  left join platform_invoices i
    on i.company_id = c.id and i.period_month = v_month and i.kind = 'invoice' and i.status <> 'cancelled'
  where c.deletion_scheduled_for is null or c.deletion_scheduled_for > current_date
  order by c.name;
end;
$$;

create or replace function next_platform_invoice_number(p_date date)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year integer := extract(year from p_date)::integer;
  v_next integer;
  v_prefix text;
begin
  insert into platform_invoice_counters (year, last_number) values (v_year, 1)
  on conflict (year) do update set last_number = platform_invoice_counters.last_number + 1
  returning last_number into v_next;
  select number_prefix into v_prefix from platform_invoice_issuer where id;
  return coalesce(v_prefix, 'CY') || '-' || v_year || '-' || lpad(v_next::text, 4, '0');
end;
$$;

revoke all on function next_platform_invoice_number(date) from public, anon, authenticated;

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
  v_number := next_platform_invoice_number(v_issue_date);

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

-- Storno: Original wird "cancelled", dazu eine Stornorechnung mit eigener Nummer und negativen Beträgen.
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

  v_number := next_platform_invoice_number(current_date);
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
  return v_id;
end;
$$;

-- Zahlungseingang setzen (p_paid_on null = wieder offen).
create or replace function set_platform_invoice_paid(p_invoice_id uuid, p_paid_on date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  update platform_invoices
  set status = case when p_paid_on is null then 'issued' else 'paid' end,
      paid_on = p_paid_on
  where id = p_invoice_id and kind = 'invoice' and status <> 'cancelled';
  if not found then
    raise exception 'invoice_not_found';
  end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 7. LESEN FÜR COMPANY (Company-Admins und Buchhaltung)
-- ─────────────────────────────────────────────────────────────────
create or replace function get_company_platform_invoices(p_company_id uuid)
returns setof platform_invoices
language plpgsql stable security definer set search_path = public as $$
begin
  if not can_read_platform_invoices(p_company_id) then
    raise exception 'not_authorized';
  end if;
  return query
  select * from platform_invoices
  where company_id = p_company_id
  order by period_month desc, issue_date desc, number desc;
end;
$$;

revoke all on function
  get_platform_invoice_preview(uuid, date),
  get_platform_invoice_overview(date),
  issue_platform_invoice(uuid, date, date),
  cancel_platform_invoice(uuid),
  set_platform_invoice_paid(uuid, date),
  get_company_platform_invoices(uuid)
from public, anon;

grant execute on function
  get_platform_invoice_preview(uuid, date),
  get_platform_invoice_overview(date),
  issue_platform_invoice(uuid, date, date),
  cancel_platform_invoice(uuid),
  set_platform_invoice_paid(uuid, date),
  get_company_platform_invoices(uuid)
to authenticated;

notify pgrst, 'reload schema';
