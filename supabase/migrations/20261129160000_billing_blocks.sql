-- Abrechnungs-Bausteine (Redesign Phase 4, Prototyp „Neue Bausteine“).
--
-- Überblick
--   * company_billing_rules (eine Zeile je Company, nur Company-/Platform-Admins):
--       - Abzugszeile auf Freelancer-Gutschriften (Bezeichnung, 0–4 €, Mindestsumme netto vor
--         Abzug). Einschalten nur mit Bestätigung „im Freelancer-Vertrag vereinbart“; wer und
--         wann bestätigt hat, setzt ein Trigger. Abzug vor USt, einmal je Gutschrift, ein Storno
--         nimmt ihn über die Kopie des Belegs mit.
--       - Rundung: 45 bis 59 Minuten = volle Stunde (Vergütung je Stunde und Lohnliste).
--       - Provision nach Teilnehmerzahl: Betrag je angefangene Kursstunde, wenn die
--         Teilnehmerzahl die Schwelle des Zeitfensters des Kursstarts erreicht
--         (Mo–Fr 07–12, 12–18, 18–21, 21–23 Uhr; Sa/So ganztags; Fenster start <= t < ende,
--         Start außerhalb aller Fenster = keine Provision). Gilt nur für Verträge mit
--         contracts.provision_enabled („je Kurs + Provision“).
--       - Kurskoordinations-Pauschale an/aus und Belegform für Freiberufler:innen
--         (eigene Gutschrift „Kurskoordination“ oder Zeile auf der Kurs-Gutschrift).
--       - Auftraggeber-Konto für die SEPA-Überweisungsdatei.
--   * studio_coordination_fees: je Studio Person + Monatsbetrag.
--   * contracts: personnel_number (Lohnliste), provision_enabled, credit_note_form
--     ('list' = mit Kursliste, 'summary' = eine Summenzeile mit freier Bezeichnung).
--   * billing_documents: purpose ('courses' | 'coordination'), paid_at/paid_by
--     („Als bezahlt markieren“ nach der Überweisung, Trainer:innen sehen den Status).
--   * Berechnung (billing_compute / billing_preview_rows / billing_issue_internal) neu: Provision,
--     Koordination, Abzug und Summenzeile stehen in snapshot.extras. Ohne eingeschaltete Bausteine
--     bleiben Kurszeilen, Beträge und extras unverändert, bestehende Belege gelten also weiter
--     als „unverändert“.
--   * RPCs für Überweisung (get_payment_documents, mark_billing_documents_paid) und Lohnliste
--     (get_payroll), nur Company-/Platform-Admins.

-- ─────────────────────────────────────────────────────────────────
-- SCHEMA
-- ─────────────────────────────────────────────────────────────────

create table company_billing_rules (
  company_id             uuid primary key references companies(id) on delete cascade,
  deduction_enabled      boolean not null default false,
  deduction_label        text not null default 'Verwaltungspauschale'
    check (length(trim(deduction_label)) between 1 and 60),
  deduction_amount       numeric(5, 2) not null default 0
    check (deduction_amount between 0 and 4),
  deduction_min_net      numeric(10, 2) not null default 50
    check (deduction_min_net between 0 and 100000),
  deduction_confirmed    boolean not null default false,
  deduction_confirmed_at timestamptz,
  deduction_confirmed_by uuid references profiles(id) on delete set null,
  round_45               boolean not null default false,
  provision_enabled      boolean not null default false,
  provision_amount       numeric(6, 2) not null default 5
    check (provision_amount between 0 and 1000),
  provision_wd_07_12     smallint not null default 25 check (provision_wd_07_12 between 1 and 999),
  provision_wd_12_18     smallint not null default 35 check (provision_wd_12_18 between 1 and 999),
  provision_wd_18_21     smallint not null default 35 check (provision_wd_18_21 between 1 and 999),
  provision_wd_21_23     smallint not null default 35 check (provision_wd_21_23 between 1 and 999),
  provision_weekend      smallint not null default 35 check (provision_weekend between 1 and 999),
  coordination_enabled   boolean not null default false,
  coordination_document  text not null default 'own'
    check (coordination_document in ('own', 'line')),
  payer_name             text check (payer_name is null or length(payer_name) <= 70),
  payer_iban             text,
  payer_bic              text,
  updated_at             timestamptz not null default now(),
  updated_by             uuid references profiles(id) on delete set null,

  constraint company_billing_rules_deduction_confirmed
    check (not deduction_enabled or deduction_confirmed)
);

alter table company_billing_rules enable row level security;

create policy "company_billing_rules: admins lesen"
  on company_billing_rules for select
  using (is_platform_admin() or is_company_admin(company_id));

create policy "company_billing_rules: admins anlegen"
  on company_billing_rules for insert
  with check (is_platform_admin() or is_company_admin(company_id));

create policy "company_billing_rules: admins bearbeiten"
  on company_billing_rules for update
  using (is_platform_admin() or is_company_admin(company_id))
  with check (is_platform_admin() or is_company_admin(company_id));

-- Zeitstempel, Bestätigung (wer/wann) und Konto-Normalisierung; nie vom Client gesetzt.
create or replace function touch_company_billing_rules()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();

  if new.deduction_confirmed then
    if tg_op = 'INSERT' or not old.deduction_confirmed then
      new.deduction_confirmed_at := now();
      new.deduction_confirmed_by := auth.uid();
    else
      new.deduction_confirmed_at := old.deduction_confirmed_at;
      new.deduction_confirmed_by := old.deduction_confirmed_by;
    end if;
  else
    new.deduction_confirmed_at := null;
    new.deduction_confirmed_by := null;
  end if;

  new.deduction_label := trim(new.deduction_label);
  new.payer_name := nullif(trim(new.payer_name), '');
  new.payer_iban := nullif(upper(replace(trim(coalesce(new.payer_iban, '')), ' ', '')), '');
  new.payer_bic := nullif(upper(replace(trim(coalesce(new.payer_bic, '')), ' ', '')), '');

  if new.payer_iban is not null and not is_valid_iban(new.payer_iban) then
    raise exception 'invalid_iban';
  end if;
  if new.payer_bic is not null and new.payer_bic !~ '^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$' then
    raise exception 'invalid_bic';
  end if;
  return new;
end;
$$;

create trigger company_billing_rules_touch
  before insert or update on company_billing_rules
  for each row execute function touch_company_billing_rules();

create table studio_coordination_fees (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  studio_id  uuid not null references studios(id) on delete cascade,
  trainer_id uuid not null references profiles(id) on delete cascade,
  amount     numeric(10, 2) not null check (amount > 0 and amount <= 100000),
  created_at timestamptz not null default now(),
  unique (studio_id, trainer_id)
);

create index studio_coordination_fees_company_idx on studio_coordination_fees (company_id);

alter table studio_coordination_fees enable row level security;

create policy "studio_coordination_fees: admins lesen"
  on studio_coordination_fees for select
  using (is_platform_admin() or is_company_admin(company_id));

create policy "studio_coordination_fees: admins anlegen"
  on studio_coordination_fees for insert
  with check (is_platform_admin() or is_company_admin(company_id));

create policy "studio_coordination_fees: admins bearbeiten"
  on studio_coordination_fees for update
  using (is_platform_admin() or is_company_admin(company_id))
  with check (is_platform_admin() or is_company_admin(company_id));

create policy "studio_coordination_fees: admins löschen"
  on studio_coordination_fees for delete
  using (is_platform_admin() or is_company_admin(company_id));

-- Studio muss zur Company gehören.
create or replace function check_studio_coordination_fee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from studios where id = new.studio_id and company_id = new.company_id) then
    raise exception 'studio_not_in_company';
  end if;
  return new;
end;
$$;

create trigger studio_coordination_fees_check
  before insert or update on studio_coordination_fees
  for each row execute function check_studio_coordination_fee();

alter table contracts
  add column personnel_number text
    check (personnel_number is null or length(personnel_number) between 1 and 30),
  add column provision_enabled boolean not null default false,
  add column credit_note_form text not null default 'list'
    check (credit_note_form in ('list', 'summary')),
  add column credit_note_label text
    check (credit_note_label is null or length(trim(credit_note_label)) between 1 and 60);

alter table billing_documents
  add column purpose text not null default 'courses'
    check (purpose in ('courses', 'coordination')),
  add column paid_at timestamptz,
  add column paid_by uuid references profiles(id) on delete set null;

-- Belege bleiben unveränderlich; neu: auch purpose. paid_at/paid_by und status dürfen wechseln.
create or replace function guard_billing_documents()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    -- Kaskade aus dem Löschen der Company (Offboarding nach Export) ist erlaubt.
    if exists (select 1 from companies where id = old.company_id) then
      raise exception 'billing_document_immutable';
    end if;
    return old;
  end if;

  if new.company_id is distinct from old.company_id
     or new.studio_id is distinct from old.studio_id
     or new.trainer_id is distinct from old.trainer_id
     or new.month is distinct from old.month
     or new.kind is distinct from old.kind
     or new.purpose is distinct from old.purpose
     or new.number is distinct from old.number
     or new.version is distinct from old.version
     or new.issue_date is distinct from old.issue_date
     or new.review_due is distinct from old.review_due
     or new.cancels_id is distinct from old.cancels_id
     or new.replaces_id is distinct from old.replaces_id
     or new.net is distinct from old.net
     or new.vat_rate is distinct from old.vat_rate
     or new.vat is distinct from old.vat
     or new.gross is distinct from old.gross
     or new.snapshot is distinct from old.snapshot
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'billing_document_immutable';
  end if;

  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end;
$$;

-- Schreibsperre für „Als Company-Admin ansehen“ (Migration 20261129120000).
create trigger read_only_view_company_billing_rules
  before insert or update or delete on company_billing_rules
  for each row execute function guard_read_only_view();
create trigger read_only_view_studio_coordination_fees
  before insert or update or delete on studio_coordination_fees
  for each row execute function guard_read_only_view();

grant select, insert, update on company_billing_rules to authenticated;
grant select, insert, update, delete on studio_coordination_fees to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- HILFSFUNKTIONEN
-- ─────────────────────────────────────────────────────────────────

-- Regeln einer Company inkl. Standardwerten (für Berechnung und RPCs).
create or replace function billing_rules_for(p_company_id uuid)
returns company_billing_rules language plpgsql stable security definer set search_path = public as $$
declare
  v company_billing_rules;
begin
  select * into v from company_billing_rules r where r.company_id = p_company_id;
  if not found then
    v.company_id := p_company_id;
    v.deduction_enabled := false;
    v.deduction_label := 'Verwaltungspauschale';
    v.deduction_amount := 0;
    v.deduction_min_net := 50;
    v.deduction_confirmed := false;
    v.round_45 := false;
    v.provision_enabled := false;
    v.provision_amount := 5;
    v.provision_wd_07_12 := 25;
    v.provision_wd_12_18 := 35;
    v.provision_wd_18_21 := 35;
    v.provision_wd_21_23 := 35;
    v.provision_weekend := 35;
    v.coordination_enabled := false;
    v.coordination_document := 'own';
  end if;
  return v;
end;
$$;

-- Stunden für Vergütung je Stunde und Lohnliste. Mit Rundung zählen 45 bis 59 Minuten
-- (des letzten angefangenen Stundenblocks) als volle Stunde, sonst anteilig.
create or replace function billing_hours(p_minutes integer, p_round boolean)
returns numeric language sql immutable set search_path = public as $$
  select case
    when p_minutes is null or p_minutes <= 0 then 0::numeric
    when p_round and p_minutes % 60 >= 45 then ceil(p_minutes / 60.0)
    else p_minutes / 60.0
  end;
$$;

-- Schwelle (Teilnehmer:innen) für einen Kursstart; null = Start außerhalb aller Fenster.
create or replace function billing_provision_threshold(
  p_rules company_billing_rules, p_date date, p_start time
)
returns integer language sql immutable set search_path = public as $$
  select case
    when extract(isodow from p_date) >= 6 then p_rules.provision_weekend::integer
    when p_start >= time '07:00' and p_start < time '12:00' then p_rules.provision_wd_07_12::integer
    when p_start >= time '12:00' and p_start < time '18:00' then p_rules.provision_wd_12_18::integer
    when p_start >= time '18:00' and p_start < time '21:00' then p_rules.provision_wd_18_21::integer
    when p_start >= time '21:00' and p_start < time '23:00' then p_rules.provision_wd_21_23::integer
    else null
  end;
$$;

-- Provision eines Kurses: Betrag je angefangene Stunde, wenn die Schwelle erreicht ist.
create or replace function billing_provision_amount(
  p_rules company_billing_rules, p_date date, p_start time, p_minutes integer, p_participants integer
)
returns numeric language sql immutable set search_path = public as $$
  select case
    when not p_rules.provision_enabled or p_participants is null or coalesce(p_minutes, 0) <= 0 then 0::numeric
    when p_participants >= billing_provision_threshold(p_rules, p_date, p_start)
      then ceil(p_minutes / 60.0) * p_rules.provision_amount
    else 0::numeric
  end;
$$;

-- Vertrag einer Person an einem Tag (gleiche Auswahl wie billing_export_rows).
create or replace function billing_contract_on(p_company_id uuid, p_trainer_id uuid, p_date date)
returns contracts language sql stable security definer set search_path = public as $$
  select c.*
  from contracts c
  where c.trainer_id = p_trainer_id
    and c.company_id = p_company_id
    and c.status in ('active', 'ended')
    and c.valid_from <= p_date
    and (c.valid_to is null or c.valid_to >= p_date)
  order by (c.status = 'active') desc, c.valid_from desc, c.created_at desc
  limit 1;
$$;

-- Vertrag einer Person für einen Monat und eine Belegart (gleiche Auswahl wie
-- billing_skip_reasons): credit_note = Freiberufler:in, statement = angestellt.
create or replace function billing_month_contract(
  p_company_id uuid, p_trainer_id uuid, p_kind text, p_month date
)
returns contracts language sql stable security definer set search_path = public as $$
  select c.*
  from contracts c
  where c.trainer_id = p_trainer_id
    and c.company_id = p_company_id
    and c.status in ('active', 'ended')
    and ((p_kind = 'credit_note' and c.employment_type = 'freelancer')
         or (p_kind = 'statement' and c.employment_type <> 'freelancer'))
    and c.valid_from <= (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date
    and (c.valid_to is null or c.valid_to >= date_trunc('month', p_month)::date)
  order by c.valid_from desc, c.created_at desc
  limit 1;
$$;

revoke all on function
  touch_company_billing_rules(),
  check_studio_coordination_fee(),
  billing_rules_for(uuid),
  billing_hours(integer, boolean),
  billing_provision_threshold(company_billing_rules, date, time),
  billing_provision_amount(company_billing_rules, date, time, integer, integer),
  billing_contract_on(uuid, uuid, date),
  billing_month_contract(uuid, uuid, text, date)
from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- KURSZEILEN: Rundung bei Vergütung je Stunde
-- ─────────────────────────────────────────────────────────────────

create or replace function billing_export_rows(
  target_company_id uuid,
  p_from date,
  p_to date,
  p_studio_ids uuid[],
  p_trainer_id uuid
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
  fee numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with allowed_studios as (
    select s.id, s.name
    from studios s
    where s.company_id = target_company_id
      and s.id = any(p_studio_ids)
  ),
  logged as (
    select
      'session:' || cs.id::text as row_key,
      cs.id as session_id,
      cs.studio_id,
      s.name as studio_name,
      cs.date as course_date,
      cs.start_time,
      cs.end_time,
      coalesce(ct.name, 'Ad-hoc') as course_type_name,
      cs.trainer_id,
      case
        when sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id then
          coalesce(nullif(trim(sp.full_name), ''), split_part(su.email::text, '@', 1))
        else null
      end as substituted_trainer_name,
      case
        when cs.status = 'cancelled' then 'cancelled'
        -- Prüfliste: abgelehnte Abweichungen werden nie, ungeprüfte je nach Einstellung
        -- (noch) nicht abgerechnet.
        when cs.review_status = 'rejected' then 'rejected'
        when cs.review_status = 'pending'
          and (course_settings_for(target_company_id)).review_hold_unreviewed then 'review_pending'
        when cs.status = 'completed'
          and (cs.is_substitution or (sl.trainer_id is not null and sl.trainer_id <> cs.trainer_id))
          then 'substitution'
        when cs.status = 'completed' then 'given'
        else 'not_logged'
      end as category,
      (cs.course_plan_slot_id is null) as is_ad_hoc,
      cs.notes
    from course_sessions cs
    join allowed_studios s on s.id = cs.studio_id
    left join course_plan_slots sl on sl.id = cs.course_plan_slot_id
    left join course_types ct on ct.id = coalesce(cs.course_type_id, sl.course_type_id)
    left join auth.users su on su.id = sl.trainer_id
    left join profiles sp on sp.id = sl.trainer_id
    where cs.date between p_from and p_to
      and (p_trainer_id is null or cs.trainer_id = p_trainer_id)
      -- vorab erfasste, noch nicht stattgefundene Kurse gehören nicht in die Abrechnung
      and (cs.status <> 'planned' or cs.date < current_date)
  ),
  unlogged_past as (
    select
      'slot:' || sl.id::text || ':' || d::text as row_key,
      null::uuid as session_id,
      s.id as studio_id,
      s.name as studio_name,
      d as course_date,
      sl.start_time,
      sl.end_time,
      ct.name as course_type_name,
      eff.trainer_id,
      case
        when accepted_sa.id is not null then
          coalesce(nullif(trim(op.full_name), ''), split_part(ou.email::text, '@', 1))
        else null
      end as substituted_trainer_name,
      'not_logged'::text as category,
      false as is_ad_hoc,
      accepted_sa.notes
    from generate_series(p_from, least(p_to, current_date - 1), interval '1 day') as gs(day_ts)
    cross join lateral (select gs.day_ts::date as d) day_row
    join allowed_studios s on true
    join lateral (
      select cp.id
      from course_plans cp
      where cp.studio_id = s.id
        and cp.valid_from <= d
        and (cp.valid_to is null or cp.valid_to >= d)
      order by (cp.status = 'active') desc, cp.valid_from desc, cp.created_at desc
      limit 1
    ) active_cp on true
    join course_plan_slots sl
      on sl.course_plan_id = active_cp.id
      and sl.weekday = extract(isodow from d)::smallint
    left join substitute_assignments accepted_sa
      on accepted_sa.course_plan_slot_id = sl.id
      and accepted_sa.date = d
      and accepted_sa.status = 'accepted'
    cross join lateral (
      select coalesce(accepted_sa.substitute_trainer_id, sl.trainer_id) as trainer_id
    ) eff
    join course_types ct on ct.id = sl.course_type_id
    left join auth.users ou on ou.id = sl.trainer_id
    left join profiles op on op.id = sl.trainer_id
    where (p_trainer_id is null or eff.trainer_id = p_trainer_id)
      and not exists (
        select 1
        from course_sessions cs
        where cs.course_plan_slot_id = sl.id
          and cs.date = d
      )
  ),
  combined as (
    select * from logged
    union all
    select * from unlogged_past
  )
  select
    c.row_key,
    c.session_id,
    c.studio_id,
    c.studio_name,
    c.course_date,
    c.start_time,
    c.end_time,
    greatest(0, (extract(epoch from (c.end_time - c.start_time)) / 60)::integer) as duration_min,
    c.course_type_name,
    c.trainer_id,
    coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)) as trainer_name,
    u.email::text as trainer_email,
    coalesce(p.kleinunternehmer, false) as trainer_kleinunternehmer,
    c.category,
    c.substituted_trainer_name,
    c.is_ad_hoc,
    c.notes,
    r.employment_type,
    r.rate_model,
    r.rate_amount,
    case
      when c.category not in ('given', 'substitution') or r.rate_model is null then null
      when r.rate_model = 'per_course' then round(r.rate_amount, 2)
      -- Rundung (Company-Schalter): 45 bis 59 Minuten zählen als volle Stunde.
      when r.rate_model = 'hourly' and cfg.round_45 then
        round(r.rate_amount * billing_hours(
          greatest(0, (extract(epoch from (c.end_time - c.start_time)) / 60)::integer), true), 2)
      when r.rate_model = 'hourly' then
        round(r.rate_amount * extract(epoch from (c.end_time - c.start_time)) / 3600.0, 2)
      when r.rate_model = 'per_minute' then
        round(r.rate_amount * extract(epoch from (c.end_time - c.start_time)) / 60.0, 2)
      else null -- fixed: Monatspauschale, nicht je Kurs
    end as fee
  from combined c
  join auth.users u on u.id = c.trainer_id
  left join profiles p on p.id = c.trainer_id
  cross join (select (billing_rules_for(target_company_id)).round_45 as round_45) cfg
  left join lateral (
    select ct.employment_type, ct.rate_model, ct.rate_amount
    from contracts ct
    where ct.trainer_id = c.trainer_id
      and ct.company_id = target_company_id
      and ct.status in ('active', 'ended')
      and ct.valid_from <= c.course_date
      and (ct.valid_to is null or ct.valid_to >= c.course_date)
    order by (ct.status = 'active') desc, ct.valid_from desc, ct.created_at desc
    limit 1
  ) r on true
  order by trainer_name asc, c.studio_name asc, c.course_date asc, c.start_time asc;
$$;

revoke all on function billing_export_rows(uuid, date, date, uuid[], uuid) from public, anon, authenticated;


-- ─────────────────────────────────────────────────────────────────
-- VERTRAGSOPTIONEN (Personalnummer, Provision, Gutschrift-Form): nur Company-Admins
-- ─────────────────────────────────────────────────────────────────

create or replace function guard_contract_billing_options()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if (tg_op = 'INSERT' and (new.personnel_number is not null or new.provision_enabled
                            or new.credit_note_form <> 'list' or new.credit_note_label is not null))
     or (tg_op = 'UPDATE' and (new.personnel_number is distinct from old.personnel_number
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

create trigger contracts_guard_billing_options
  before insert or update on contracts
  for each row execute function guard_contract_billing_options();

create or replace function get_contract_billing_options(target_company_id uuid)
returns table (
  contract_id uuid,
  trainer_id uuid,
  personnel_number text,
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
    select c.id, c.trainer_id, c.personnel_number, c.provision_enabled, c.credit_note_form,
           c.credit_note_label
    from contracts c
    where c.company_id = target_company_id;
end;
$$;

create or replace function set_contract_billing_options(
  target_contract_id uuid,
  p_personnel_number text,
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
  if length(trim(coalesce(p_personnel_number, ''))) > 30 then
    raise exception 'personnel_number_too_long';
  end if;

  update contracts
  set personnel_number = nullif(trim(p_personnel_number), ''),
      provision_enabled = coalesce(p_provision_enabled, false),
      -- Die Gutschrift-Form gibt es nur bei Freiberufler:innen.
      credit_note_form = case when v_type = 'freelancer' then coalesce(p_credit_note_form, 'list') else 'list' end,
      credit_note_label = case when v_type = 'freelancer' then nullif(trim(p_credit_note_label), '') else null end
  where id = target_contract_id;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- BERECHNUNG
-- ─────────────────────────────────────────────────────────────────

drop function if exists get_billing_preview(uuid, date, uuid);
drop function if exists billing_preview_rows(uuid, date, uuid);
drop function if exists billing_compute(uuid, date, uuid);
drop function if exists billing_current_document(uuid, date, uuid, uuid, text);

-- Aktueller Stand je Person, Belegart und Zweck für einen Monat.
--   kind:    credit_note (Freiberufler:innen) | statement (Minijob/Festangestellte)
--   purpose: courses | coordination (eigene Gutschrift „Kurskoordination“)
--   extras:  provision / coordination / deduction / summary (leer = keine Bausteine)
create function billing_compute(p_company_id uuid, p_month date, p_studio_id uuid)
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
             when a.doc_kind = 'credit_note' and a.rate_model is not null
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
         s.course_count, s.minutes, s.fixed_amount, s.fees + coalesce(s.fixed_amount, 0),
         s.missing_rate, '{}'::jsonb
  from course_agg s
  where s.doc_kind = 'statement'
  union all
  select c.trainer_id, 'credit_note'::text, 'coordination'::text, 'freelancer'::text, '[]'::jsonb,
         0, 0, null::numeric, c.amount, 0, jsonb_build_object('coordination', c.items)
  from coord c
  where v_rules.coordination_document = 'own' and c.form <> 'summary';
end;
$$;

-- Aktueller (nicht stornierter/ersetzter) Beleg je Person/Monat/Studio/Art/Zweck.
create function billing_current_document(
  p_company_id uuid, p_month date, p_studio_id uuid, p_trainer_id uuid, p_kind text, p_purpose text
)
returns billing_documents language sql stable security definer set search_path = public as $$
  select d.*
  from billing_documents d
  where d.company_id = p_company_id
    and d.month = date_trunc('month', p_month)::date
    and d.studio_id is not distinct from p_studio_id
    and d.trainer_id = p_trainer_id
    and d.kind = p_kind
    and d.purpose = p_purpose
    and d.status not in ('cancelled', 'superseded')
  order by d.created_at desc
  limit 1;
$$;

-- Vorschau: was beim nächsten Klick passiert (neu / unverändert / geändert / übersprungen).
create function billing_preview_rows(p_company_id uuid, p_month date, p_studio_id uuid)
returns table (
  trainer_id uuid,
  trainer_name text,
  kind text,
  purpose text,
  employment_type text,
  kleinunternehmer boolean,
  course_count integer,
  minutes integer,
  net numeric,
  vat numeric,
  gross numeric,
  current_document_id uuid,
  current_number text,
  current_status text,
  current_gross numeric,
  change text,
  changed_lines integer,
  skip_reasons text[],
  lines jsonb,
  fixed_amount numeric,
  extras jsonb,
  has_content boolean
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_settings company_billing_settings := billing_settings_for(p_company_id);
begin
  return query
  with computed as (
    select c.*,
           coalesce(p.kleinunternehmer, false) as ku,
           coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)) as name
    from billing_compute(p_company_id, p_month, p_studio_id) c
    join auth.users u on u.id = c.trainer_id
    left join profiles p on p.id = c.trainer_id
    where c.kind = 'credit_note' or v_settings.employee_statements
  ),
  -- Personen mit bestehendem Beleg, deren Kurse/Pauschalen inzwischen ganz weggefallen sind.
  vanished as (
    select distinct d.trainer_id, d.kind, d.purpose
    from billing_documents d
    where d.company_id = p_company_id
      and d.month = date_trunc('month', p_month)::date
      and d.studio_id is not distinct from p_studio_id
      and d.kind in ('credit_note', 'statement')
      and d.status not in ('cancelled', 'superseded')
      and not exists (
        select 1 from computed c
        where c.trainer_id = d.trainer_id and c.kind = d.kind and c.purpose = d.purpose)
  ),
  merged as (
    select c.trainer_id, c.name, c.kind, c.purpose, c.employment_type, c.ku, c.course_count,
           c.minutes, c.net, c.lines, c.fixed_amount, c.missing_rate, c.extras,
           (c.course_count > 0 or c.extras ? 'coordination') as has_content
    from computed c
    union all
    select v.trainer_id,
           coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)),
           v.kind, v.purpose, null, coalesce(p.kleinunternehmer, false), 0, 0, 0::numeric,
           '[]'::jsonb, null::numeric, 0, '{}'::jsonb, false
    from vanished v
    join auth.users u on u.id = v.trainer_id
    left join profiles p on p.id = v.trainer_id
  )
  select
    m.trainer_id,
    m.name,
    m.kind,
    m.purpose,
    m.employment_type,
    m.ku,
    m.course_count,
    m.minutes,
    round(m.net, 2),
    case when m.kind = 'credit_note' and not m.ku then round(m.net * 0.19, 2) else 0 end,
    round(m.net, 2) + case when m.kind = 'credit_note' and not m.ku then round(m.net * 0.19, 2) else 0 end,
    cur.id,
    cur.number,
    cur.status,
    cur.gross,
    case
      when cur.id is null then 'new'
      when (cur.snapshot -> 'lines') = m.lines
           and cur.net = round(m.net, 2)
           and coalesce(cur.snapshot -> 'extras', '{}'::jsonb) = m.extras
           and (m.kind <> 'credit_note' or (cur.vat_rate > 0) = (not m.ku))
        then 'unchanged'
      else 'changed'
    end,
    case when cur.id is null then 0 else (
      select count(*)::integer from (
        (select x from jsonb_array_elements(m.lines) x
         except select y from jsonb_array_elements(cur.snapshot -> 'lines') y)
        union all
        (select y from jsonb_array_elements(cur.snapshot -> 'lines') y
         except select x from jsonb_array_elements(m.lines) x)
      ) diff
    ) end,
    case when not m.has_content then '{}'::text[]
         else billing_skip_reasons(p_company_id, m.trainer_id, m.kind, p_month, m.missing_rate) end,
    m.lines,
    m.fixed_amount,
    m.extras,
    m.has_content
  from merged m
  left join lateral billing_current_document(p_company_id, p_month, p_studio_id, m.trainer_id, m.kind, m.purpose) cur
    on true
  order by m.name, m.kind, m.purpose;
end;
$$;

-- Erstellt alle fälligen Belege. Ohne Rechteprüfung (intern; Aufrufer prüft).
create or replace function billing_issue_internal(
  p_company_id uuid, p_month date, p_studio_id uuid, p_actor uuid
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_settings company_billing_settings := billing_settings_for(p_company_id);
  v_company companies%rowtype;
  v_studio_name text;
  r record;
  v_cur billing_documents;
  v_profile profiles%rowtype;
  v_details trainer_billing_details%rowtype;
  v_contract contracts%rowtype;
  v_vat_rate numeric;
  v_vat numeric;
  v_number text;
  v_storno_number text;
  v_snapshot jsonb;
  v_created integer := 0;
  v_cancelled integer := 0;
  v_statements integer := 0;
  v_skipped integer := 0;
  v_new_id uuid;
begin
  if v_month >= date_trunc('month', current_date)::date then
    raise exception 'month_not_finished';
  end if;

  if not billing_address_complete(p_company_id) then
    raise exception 'company_billing_address_missing';
  end if;

  select * into v_company from companies where id = p_company_id;
  select name into v_studio_name from studios where id = p_studio_id;

  for r in select * from billing_preview_rows(p_company_id, v_month, p_studio_id) loop
    if r.change = 'unchanged' then
      continue;
    end if;
    if cardinality(r.skip_reasons) > 0 then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_cur := billing_current_document(p_company_id, v_month, p_studio_id, r.trainer_id, r.kind, r.purpose);

    select * into v_profile from profiles where id = r.trainer_id;
    select * into v_details from trainer_billing_details where user_id = r.trainer_id;
    v_contract := billing_month_contract(p_company_id, r.trainer_id, r.kind, v_month);

    -- Bestehende Gutschrift stornieren (auch wenn die Person keine Kurse mehr hat). Die Kopie
    -- enthält alle Zeilen inkl. Abzug, Provision und Pauschale.
    v_storno_number := null;
    if v_cur.id is not null and r.kind = 'credit_note' then
      v_storno_number := next_credit_note_number(p_company_id, current_date);
      update billing_documents set status = 'cancelled' where id = v_cur.id;
      insert into billing_documents (
        company_id, studio_id, trainer_id, month, kind, purpose, number, status, cancels_id,
        net, vat_rate, vat, gross, snapshot, created_by
      ) values (
        p_company_id, p_studio_id, r.trainer_id, v_month, 'cancellation', v_cur.purpose, v_storno_number,
        'issued', v_cur.id, -v_cur.net, v_cur.vat_rate, -v_cur.vat, -v_cur.gross,
        v_cur.snapshot || jsonb_build_object(
          'cancels', jsonb_build_object('number', v_cur.number, 'issue_date', v_cur.issue_date),
          'correction_request', (
            select bc.body from billing_comments bc
            where bc.document_id = v_cur.id and bc.kind = 'correction_request'
            order by bc.created_at desc limit 1)
        ),
        p_actor
      );
      v_cancelled := v_cancelled + 1;
    elsif v_cur.id is not null and r.kind = 'statement' then
      update billing_documents set status = 'superseded' where id = v_cur.id;
    end if;

    -- Keine Kurse/Pauschalen mehr → nur Storno, kein neuer Beleg.
    if not r.has_content then
      continue;
    end if;

    v_vat_rate := case when r.kind = 'credit_note' and not r.kleinunternehmer then 0.19 else 0 end;
    v_vat := round(r.net * v_vat_rate, 2);

    v_snapshot := jsonb_build_object(
      'issuer', jsonb_build_object(
        'name', v_company.name, 'street', v_company.street, 'house_number', v_company.house_number,
        'postal_code', v_company.postal_code, 'city', v_company.city, 'country', v_company.country),
      'recipient', jsonb_build_object(
        'name', v_profile.full_name, 'street', v_profile.street,
        'house_number', v_profile.house_number, 'postal_code', v_profile.postal_code,
        'city', v_profile.city, 'country', v_profile.country,
        'tax_number', v_details.tax_number, 'vat_id', v_details.vat_id, 'iban', v_details.iban,
        'kleinunternehmer', r.kleinunternehmer),
      'studio_name', v_studio_name,
      'employment_type', coalesce(r.employment_type, v_contract.employment_type),
      'rate_model', v_contract.rate_model,
      'rate_amount', v_contract.rate_amount,
      'consent_at', v_contract.credit_note_consent_at,
      'period_from', v_month,
      'period_to', (v_month + interval '1 month' - interval '1 day')::date,
      'payment_due', current_date + v_settings.payment_days,
      'payment_days', v_settings.payment_days,
      'lines', r.lines,
      'fixed_amount', r.fixed_amount,
      'course_count', r.course_count,
      'minutes', r.minutes
    );
    if r.extras <> '{}'::jsonb then
      v_snapshot := v_snapshot || jsonb_build_object('extras', r.extras);
    end if;
    if r.purpose <> 'courses' then
      v_snapshot := v_snapshot || jsonb_build_object('purpose', r.purpose);
    end if;

    if r.kind = 'credit_note' then
      v_number := next_credit_note_number(p_company_id, current_date);
      if v_cur.id is not null then
        v_snapshot := v_snapshot || jsonb_build_object('replaces', jsonb_build_object(
          'number', v_cur.number, 'issue_date', v_cur.issue_date, 'gross', v_cur.gross,
          'cancellation_number', v_storno_number, 'cancellation_date', current_date));
      end if;
      insert into billing_documents (
        company_id, studio_id, trainer_id, month, kind, purpose, number, status, review_due,
        replaces_id, net, vat_rate, vat, gross, snapshot, created_by
      ) values (
        p_company_id, p_studio_id, r.trainer_id, v_month, 'credit_note', r.purpose, v_number, 'open',
        current_date + v_settings.review_days, v_cur.id,
        round(r.net, 2), v_vat_rate, v_vat, round(r.net, 2) + v_vat, v_snapshot, p_actor
      ) returning id into v_new_id;
      v_created := v_created + 1;
    else
      insert into billing_documents (
        company_id, studio_id, trainer_id, month, kind, purpose, version, status, replaces_id,
        net, vat_rate, vat, gross, snapshot, created_by
      ) values (
        p_company_id, p_studio_id, r.trainer_id, v_month, 'statement', r.purpose,
        coalesce(v_cur.version + 1, 1), 'issued', v_cur.id,
        round(r.net, 2), 0, 0, round(r.net, 2), v_snapshot, p_actor
      );
      v_statements := v_statements + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'created', v_created, 'cancelled', v_cancelled,
    'statements', v_statements, 'skipped', v_skipped);
end;
$$;

create function get_billing_preview(
  target_company_id uuid, p_month date, p_studio_id uuid default null
)
returns table (
  trainer_id uuid,
  trainer_name text,
  kind text,
  purpose text,
  employment_type text,
  kleinunternehmer boolean,
  course_count integer,
  minutes integer,
  net numeric,
  vat numeric,
  gross numeric,
  current_document_id uuid,
  current_number text,
  current_status text,
  current_gross numeric,
  change text,
  changed_lines integer,
  skip_reasons text[],
  extras jsonb
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not billing_can_issue(target_company_id, p_studio_id) then
    raise exception 'not_authorized';
  end if;

  return query
    select p.trainer_id, p.trainer_name, p.kind, p.purpose, p.employment_type, p.kleinunternehmer,
           p.course_count, p.minutes, p.net, p.vat, p.gross, p.current_document_id,
           p.current_number, p.current_status, p.current_gross, p.change, p.changed_lines,
           p.skip_reasons, p.extras
    from billing_preview_rows(target_company_id, p_month, p_studio_id) p;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- BELEGLISTEN mit Zweck und Bezahlt-Status
-- ─────────────────────────────────────────────────────────────────

drop function if exists get_billing_documents(uuid, date);
create function get_billing_documents(target_company_id uuid, p_month date)
returns table (
  id uuid,
  studio_id uuid,
  studio_name text,
  trainer_id uuid,
  trainer_name text,
  kind text,
  purpose text,
  number text,
  version integer,
  issue_date date,
  status text,
  review_due date,
  net numeric,
  vat numeric,
  gross numeric,
  course_count integer,
  open_comments integer,
  can_view_amounts boolean,
  paid_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)
          or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select d.id, d.studio_id, s.name, d.trainer_id, d.snapshot -> 'recipient' ->> 'name',
           d.kind, d.purpose, d.number, d.version, d.issue_date, d.status, d.review_due,
           case when a.lvl = 'full' then d.net end,
           case when a.lvl = 'full' then d.vat end,
           case when a.lvl = 'full' then d.gross end,
           jsonb_array_length(d.snapshot -> 'lines'),
           (select count(*)::integer from billing_comments c
            where c.document_id = d.id and c.resolved_at is null),
           a.lvl = 'full',
           d.paid_at
    from billing_documents d
    left join studios s on s.id = d.studio_id
    cross join lateral (select billing_document_access(d.id) as lvl) a
    where d.company_id = target_company_id
      and d.month = date_trunc('month', p_month)::date
      and a.lvl in ('full', 'status')
    order by d.snapshot -> 'recipient' ->> 'name', d.created_at;
end;
$$;

drop function if exists get_my_billing_documents();
create function get_my_billing_documents()
returns table (
  id uuid,
  company_id uuid,
  company_name text,
  studio_name text,
  month date,
  kind text,
  purpose text,
  number text,
  version integer,
  issue_date date,
  status text,
  review_due date,
  net numeric,
  gross numeric,
  vat numeric,
  course_count integer,
  replaces_number text,
  last_comment text,
  paid_at timestamptz,
  extras jsonb
)
language sql stable security definer set search_path = public as $$
  select d.id, d.company_id, d.snapshot -> 'issuer' ->> 'name', d.snapshot ->> 'studio_name',
         d.month, d.kind, d.purpose, d.number, d.version, d.issue_date, d.status, d.review_due,
         d.net, d.gross, d.vat, jsonb_array_length(d.snapshot -> 'lines'),
         coalesce(d.snapshot -> 'replaces' ->> 'number', d.snapshot -> 'cancels' ->> 'number'),
         (select c.body from billing_comments c where c.document_id = d.id
          order by c.created_at desc limit 1),
         d.paid_at,
         coalesce(d.snapshot -> 'extras', '{}'::jsonb)
  from billing_documents d
  where d.trainer_id = auth.uid()
  order by d.month desc, d.created_at desc;
$$;

-- ─────────────────────────────────────────────────────────────────
-- ÜBERWEISUNG (nur Company-/Platform-Admins)
-- ─────────────────────────────────────────────────────────────────

-- Wer darf Überweisungsposten und Lohnliste lesen bzw. herunterladen? Eine Stelle, damit
-- sich die Prüfung später leicht erweitern lässt (z. B. Rolle Buchhaltung). Schreibende
-- Aktionen (als bezahlt markieren) prüfen weiterhin nur Company-/Platform-Admins.
create or replace function billing_can_read_payments(p_company_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select is_platform_admin() or is_company_admin(p_company_id);
$$;

revoke all on function billing_can_read_payments(uuid) from public, anon, authenticated;

-- Gutschriften und Stornogutschriften eines Monats. Welche Posten in die Datei kommen
-- (Prüffrist, Korrekturwunsch, Verrechnung von Stornos), entscheidet lib/paymentRun.ts.
create or replace function get_payment_documents(target_company_id uuid, p_month date)
returns table (
  id uuid,
  trainer_id uuid,
  trainer_name text,
  kind text,
  purpose text,
  number text,
  status text,
  issue_date date,
  review_due date,
  gross numeric,
  iban text,
  cancels_id uuid,
  cancels_paid boolean,
  paid_at timestamptz,
  open_corrections integer
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not billing_can_read_payments(target_company_id) then
    raise exception 'not_authorized';
  end if;

  return query
    select d.id, d.trainer_id, d.snapshot -> 'recipient' ->> 'name', d.kind, d.purpose, d.number,
           d.status, d.issue_date, d.review_due, d.gross, d.snapshot -> 'recipient' ->> 'iban',
           d.cancels_id, (o.paid_at is not null), d.paid_at,
           (select count(*)::integer from billing_comments c
            where c.document_id = d.id and c.kind = 'correction_request' and c.resolved_at is null)
    from billing_documents d
    left join billing_documents o on o.id = d.cancels_id
    where d.company_id = target_company_id
      and d.month = date_trunc('month', p_month)::date
      and d.kind in ('credit_note', 'cancellation')
    order by d.snapshot -> 'recipient' ->> 'name', d.created_at;
end;
$$;

-- „Als bezahlt markieren“: Gutschriften (freigegeben oder Prüffrist abgelaufen) und damit
-- verrechnete Stornogutschriften.
create or replace function mark_billing_documents_paid(target_company_id uuid, p_document_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  update billing_documents
  set paid_at = now(), paid_by = auth.uid()
  where company_id = target_company_id
    and id = any(coalesce(p_document_ids, '{}'))
    and paid_at is null
    and (
      kind = 'cancellation'
      or (kind = 'credit_note'
          and (status in ('approved', 'auto_approved')
               or (status = 'open' and review_due < current_date)))
    );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- LOHNLISTE (nur Company-/Platform-Admins)
-- ─────────────────────────────────────────────────────────────────

-- Je Person (Minijob/Festanstellung) und Studio: Kurse, Minuten, Stunden (mit Rundung, falls
-- eingeschaltet), Satz, Betrag. Dazu je Person eine Zeile Provision und je Studio eine Zeile
-- Kurskoordination.
create or replace function get_payroll(target_company_id uuid, p_month date)
returns table (
  trainer_id uuid,
  personnel_number text,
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
               then billing_provision_amount(v_rules, r.course_date, r.start_time, r.duration_min, cs.participant_count)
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
    where v_rules.coordination_enabled
      and f.company_id = target_company_id
      and (k.ec).id is not null
      and (k.fc).id is null
  ),
  all_rows as (
    select * from course_rows
    union all select * from provision_rows
    union all select * from coordination_rows
  )
  select a.trainer_id,
         (billing_month_contract(target_company_id, a.trainer_id, 'statement', v_from)).personnel_number,
         a.trainer_name, a.employment_type, a.row_type, a.studio_id, a.studio_name,
         a.course_count, a.minutes, a.hours, a.rate_model, a.rate, a.amount
  from all_rows a
  order by a.employment_type, a.trainer_name, a.trainer_id,
           case a.row_type when 'courses' then 0 when 'provision' then 1 else 2 end,
           a.studio_name;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- RECHTE
-- ─────────────────────────────────────────────────────────────────

revoke all on function
  guard_contract_billing_options(),
  billing_compute(uuid, date, uuid),
  billing_current_document(uuid, date, uuid, uuid, text, text),
  billing_preview_rows(uuid, date, uuid),
  billing_issue_internal(uuid, date, uuid, uuid)
from public, anon, authenticated;

revoke all on function
  get_contract_billing_options(uuid),
  set_contract_billing_options(uuid, text, boolean, text, text),
  get_billing_preview(uuid, date, uuid),
  get_billing_documents(uuid, date),
  get_my_billing_documents(),
  get_payment_documents(uuid, date),
  mark_billing_documents_paid(uuid, uuid[]),
  get_payroll(uuid, date)
from public, anon;

grant execute on function
  get_contract_billing_options(uuid),
  set_contract_billing_options(uuid, text, boolean, text, text),
  get_billing_preview(uuid, date, uuid),
  get_billing_documents(uuid, date),
  get_my_billing_documents(),
  get_payment_documents(uuid, date),
  mark_billing_documents_paid(uuid, uuid[]),
  get_payroll(uuid, date)
to authenticated, service_role;

notify pgrst, 'reload schema';
