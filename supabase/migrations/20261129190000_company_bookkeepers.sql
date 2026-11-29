-- Rolle „Buchhaltung“ (bookkeeper): company-weit, nur lesen und herunterladen.
--
--   * company_bookkeepers: wer für welche Company Buchhaltung ist. Schreiben nur über RPCs
--     (add_company_bookkeeper / remove_company_bookkeeper), nur durch Company-/Plattform-Admins.
--   * is_company_bookkeeper(company) und can_read_company_billing(company)
--     (= Plattform-Admin, Company-Admin oder Buchhaltung) für Lesepfade der Abrechnung.
--   * Lesende RPCs der Abrechnung lassen die Buchhaltung zu: Belegliste mit Beträgen, Beleg für
--     den PDF-Download, Monats-Export der ganzen Company. Dafür gibt billing_document_access die
--     neue Stufe 'read' zurück (Beträge ja, aber kein Erledigen von Kommentaren – das prüft
--     resolve_billing_comment weiter über 'full'/'status').
--   * Keine Rechte auf Verträge, Vergütung, Einstellungen, Kurspläne, Team oder auf das
--     Ausstellen/Freigeben/Kommentieren von Belegen: alle schreibenden Funktionen bleiben
--     unverändert und prüfen weiter is_company_admin / Koordination.
--   * Team-Übersicht und Rollen-Kontext kennen die Rolle 'bookkeeper'.

-- ─────────────────────────────────────────────────────────────────
-- 1. TABELLE
-- ─────────────────────────────────────────────────────────────────

create table company_bookkeepers (
  user_id    uuid not null references profiles(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references profiles(id) on delete set null,
  primary key (user_id, company_id)
);

create index company_bookkeepers_company_idx on company_bookkeepers (company_id);

alter table company_bookkeepers enable row level security;

create policy "company_bookkeepers: admins und person selbst lesen"
  on company_bookkeepers for select
  using (user_id = auth.uid() or is_platform_admin() or is_company_admin(company_id));

-- Schreiben nur über die RPCs unten (security definer).
grant select on company_bookkeepers to authenticated;
revoke insert, update, delete on company_bookkeepers from authenticated, anon;

-- Schreibsperre während „Als Company-Admin ansehen“ (siehe platform_view_as).
create trigger read_only_view_company_bookkeepers
  before insert or update or delete on company_bookkeepers
  for each row execute function guard_read_only_view();

-- ─────────────────────────────────────────────────────────────────
-- 2. HILFSFUNKTIONEN
-- ─────────────────────────────────────────────────────────────────

create or replace function is_company_bookkeeper(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from company_bookkeepers
    where user_id = auth.uid() and company_id = p_company_id
  );
$$;

-- Darf die Abrechnung der Company lesen (Belege mit Beträgen, Export der ganzen Company)?
-- Koordination ist hier bewusst nicht enthalten: sie sieht studio-bezogen (eigene Prüfungen).
create or replace function can_read_company_billing(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select is_platform_admin() or is_company_admin(p_company_id) or is_company_bookkeeper(p_company_id);
$$;

-- ─────────────────────────────────────────────────────────────────
-- 3. VERWALTUNG (nur Company-/Plattform-Admins)
-- ─────────────────────────────────────────────────────────────────

create or replace function add_company_bookkeeper(target_company_id uuid, target_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_inserted int;
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  select id into v_user_id from auth.users where lower(email) = lower(trim(target_email));
  if v_user_id is null then
    raise exception 'user_not_found';
  end if;

  insert into company_bookkeepers (user_id, company_id, created_by)
  values (v_user_id, target_company_id, auth.uid())
  on conflict (user_id, company_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    perform audit_write(target_company_id, 'team', 'insert',
      audit_person_label(v_user_id) || ' als Buchhaltung hinzugefügt', v_user_id);
  end if;
  return v_user_id;
end;
$$;

create or replace function remove_company_bookkeeper(target_company_id uuid, target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  delete from company_bookkeepers
  where company_id = target_company_id and user_id = target_user_id;

  if found then
    perform audit_write(target_company_id, 'team', 'delete',
      audit_person_label(target_user_id) || ' als Buchhaltung entfernt', target_user_id);
  end if;
end;
$$;

-- confirmed = Konto bestätigt (Einladungslink eingelöst bzw. schon vorher registriert).
create or replace function get_company_bookkeepers(target_company_id uuid)
returns table (
  user_id uuid,
  email text,
  full_name text,
  created_at timestamptz,
  confirmed boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select b.user_id, u.email::text, p.full_name, b.created_at,
           (u.email_confirmed_at is not null)
    from company_bookkeepers b
    join auth.users u on u.id = b.user_id
    left join profiles p on p.id = b.user_id
    where b.company_id = target_company_id
    order by coalesce(nullif(trim(p.full_name), ''), u.email::text);
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 4. LESEPFADE DER ABRECHNUNG
-- ─────────────────────────────────────────────────────────────────

-- Neueste Definition aus 20261128150000_studio_admin_permissions.sql, ergänzt um die Stufe
-- 'read' für die Buchhaltung. Sie kommt nach allen bisherigen Stufen, damit Admins,
-- Koordination und Belegempfänger:innen ihre bisherigen Rechte behalten.
create or replace function billing_document_access(p_document_id uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_doc billing_documents%rowtype;
begin
  select * into v_doc from billing_documents where id = p_document_id;
  if not found then
    return 'none';
  end if;
  if is_platform_admin() or is_company_admin(v_doc.company_id) then
    return 'full';
  end if;
  if v_doc.trainer_id = auth.uid() then
    return 'owner';
  end if;
  if v_doc.studio_id is not null and is_studio_coordinator(v_doc.studio_id) then
    return 'full';
  end if;
  if v_doc.studio_id is null
     and is_company_coordinator(v_doc.company_id)
     and studio_admin_permission(v_doc.company_id, 'billing') = 'allowed' then
    return 'full';
  end if;
  if is_company_bookkeeper(v_doc.company_id) then
    return 'read';
  end if;
  if v_doc.studio_id is null and exists (
    select 1 from jsonb_array_elements(v_doc.snapshot -> 'lines') l
    where is_studio_coordinator((l ->> 'studio_id')::uuid)
  ) then
    return 'status';
  end if;
  return 'none';
end;
$$;

-- Aus 20261129160000_billing_blocks.sql (purpose, paid_at); Buchhaltung darf lesen und sieht
-- Beträge ('read').
create or replace function get_billing_documents(target_company_id uuid, p_month date)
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
  if not (can_read_company_billing(target_company_id)
          or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select d.id, d.studio_id, s.name, d.trainer_id, d.snapshot -> 'recipient' ->> 'name',
           d.kind, d.purpose, d.number, d.version, d.issue_date, d.status, d.review_due,
           case when a.lvl in ('full', 'read') then d.net end,
           case when a.lvl in ('full', 'read') then d.vat end,
           case when a.lvl in ('full', 'read') then d.gross end,
           jsonb_array_length(d.snapshot -> 'lines'),
           (select count(*)::integer from billing_comments c
            where c.document_id = d.id and c.resolved_at is null),
           a.lvl in ('full', 'read'),
           d.paid_at
    from billing_documents d
    left join studios s on s.id = d.studio_id
    cross join lateral (select billing_document_access(d.id) as lvl) a
    where d.company_id = target_company_id
      and d.month = date_trunc('month', p_month)::date
      and a.lvl in ('full', 'status', 'read')
    order by d.snapshot -> 'recipient' ->> 'name', d.created_at;
end;
$$;

-- Aus 20261126120000_credit_notes.sql; Beleg für den PDF-Download auch für die Buchhaltung.
create or replace function get_billing_document(target_document_id uuid)
returns table (
  id uuid,
  kind text,
  number text,
  version integer,
  issue_date date,
  status text,
  review_due date,
  net numeric,
  vat_rate numeric,
  vat numeric,
  gross numeric,
  snapshot jsonb
)
language plpgsql stable security definer set search_path = public as $$
begin
  if billing_document_access(target_document_id) not in ('full', 'owner', 'read') then
    raise exception 'not_authorized';
  end if;

  return query
    select d.id, d.kind, d.number, d.version, d.issue_date, d.status, d.review_due,
           d.net, d.vat_rate, d.vat, d.gross, d.snapshot
    from billing_documents d where d.id = target_document_id;
end;
$$;

-- Aus 20261125210000_billing_export.sql; Buchhaltung exportiert company-weit wie Admins.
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
  fee numeric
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

  return query
    select *
    from billing_export_rows(target_company_id, v_from, v_to, v_studio_ids, v_trainer_id);
end;
$$;

-- Aus 20261129160000_billing_blocks.sql: zentrale Leseprüfung für Überweisungsposten
-- (get_payment_documents → SEPA-Datei/CSV) und Lohnliste (get_payroll). Jetzt inkl. Buchhaltung.
-- „Als bezahlt markieren“ (mark_billing_documents_paid) prüft weiter nur Company-/Plattform-Admins.
create or replace function billing_can_read_payments(p_company_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select can_read_company_billing(p_company_id);
$$;

revoke all on function billing_can_read_payments(uuid) from public, anon, authenticated;

-- Für Überweisungsdatei und Lohnliste: Auftraggeberkonto und Rundungsregel. company_billing_rules
-- selbst bleibt nur für Admins lesbar (enthält Vergütungsregeln wie Provision und Abzug).
create or replace function get_billing_payment_settings(target_company_id uuid)
returns table (payer_name text, payer_iban text, payer_bic text, round_45 boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_rules company_billing_rules := billing_rules_for(target_company_id);
begin
  if not billing_can_read_payments(target_company_id) then
    raise exception 'not_authorized';
  end if;
  return query select v_rules.payer_name, v_rules.payer_iban, v_rules.payer_bic, v_rules.round_45;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 5. ROLLEN-KONTEXT UND TEAM
-- ─────────────────────────────────────────────────────────────────

-- Aus 20261125200000_studio_coordinators_and_contract_studios.sql; zusätzlich Companies, in
-- denen die Person (nur) Buchhaltung ist. Admin vor Koordination vor Buchhaltung.
create or replace function get_my_managed_companies()
returns table (
  id uuid,
  name text,
  street text,
  house_number text,
  postal_code text,
  city text,
  country text,
  created_at timestamptz,
  role text,
  studio_ids uuid[]
)
language sql
stable
security definer
set search_path = public
as $$
  with admin_companies as (
    select
      c.id, c.name, c.street, c.house_number, c.postal_code, c.city, c.country, c.created_at,
      'company_admin'::text as role,
      null::uuid[] as studio_ids
    from company_admins ca
    join companies c on c.id = ca.company_id
    where ca.user_id = auth.uid()
  ),
  coord_companies as (
    select
      c.id, c.name, c.street, c.house_number, c.postal_code, c.city, c.country, c.created_at,
      'coordinator'::text as role,
      array_agg(distinct s.id order by s.id) as studio_ids
    from studio_coordinators sc
    join studios s on s.id = sc.studio_id
    join companies c on c.id = s.company_id
    where sc.user_id = auth.uid()
      and not exists (
        select 1 from admin_companies ac where ac.id = c.id
      )
    group by c.id, c.name, c.street, c.house_number, c.postal_code, c.city, c.country, c.created_at
  ),
  bookkeeper_companies as (
    select
      c.id, c.name, c.street, c.house_number, c.postal_code, c.city, c.country, c.created_at,
      'bookkeeper'::text as role,
      null::uuid[] as studio_ids
    from company_bookkeepers b
    join companies c on c.id = b.company_id
    where b.user_id = auth.uid()
      and not exists (select 1 from admin_companies ac where ac.id = c.id)
      and not exists (select 1 from coord_companies cc where cc.id = c.id)
  )
  select * from admin_companies
  union all
  select * from coord_companies
  union all
  select * from bookkeeper_companies
  order by name asc;
$$;

-- Aus 20261128160000_company_team.sql; zusätzlich Rolle 'bookkeeper'.
create or replace function get_company_team(target_company_id uuid)
returns table (
  user_id uuid,
  email text,
  full_name text,
  role text,
  studio_ids uuid[],
  contract_status text,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select
      ca.user_id,
      u.email::text,
      p.full_name,
      'company_admin'::text,
      null::uuid[],
      null::text,
      greatest(ca.created_at, p.master_data_updated_at)
    from company_admins ca
    join auth.users u on u.id = ca.user_id
    left join profiles p on p.id = ca.user_id
    where ca.company_id = target_company_id

    union all

    select
      sc.user_id,
      u.email::text,
      p.full_name,
      'coordinator'::text,
      array_agg(sc.studio_id order by sc.studio_id),
      null::text,
      greatest(max(sc.created_at), max(p.master_data_updated_at))
    from studio_coordinators sc
    join studios s on s.id = sc.studio_id and s.company_id = target_company_id
    join auth.users u on u.id = sc.user_id
    left join profiles p on p.id = sc.user_id
    group by sc.user_id, u.email, p.full_name

    union all

    select
      b.user_id,
      u.email::text,
      p.full_name,
      'bookkeeper'::text,
      null::uuid[],
      null::text,
      greatest(b.created_at, p.master_data_updated_at)
    from company_bookkeepers b
    join auth.users u on u.id = b.user_id
    left join profiles p on p.id = b.user_id
    where b.company_id = target_company_id

    union all

    select
      lc.trainer_id,
      u.email::text,
      p.full_name,
      'trainer'::text,
      (select array_agg(cs.studio_id order by cs.studio_id)
         from contract_studios cs where cs.contract_id = lc.id),
      lc.status,
      greatest(lc.created_at, lc.accepted_at, lc.confirmed_at, p.master_data_updated_at)
    from (
      select distinct on (c.trainer_id) c.*
      from contracts c
      where c.company_id = target_company_id
      order by c.trainer_id, c.created_at desc
    ) lc
    join auth.users u on u.id = lc.trainer_id
    left join profiles p on p.id = lc.trainer_id;
end;
$$;

-- Aus 20261128160000_company_team.sql; Buchhaltung zählt als Mitglied der Company.
create or replace function set_team_member_name(
  target_company_id uuid,
  target_email text,
  p_full_name text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_name text := nullif(trim(p_full_name), '');
  v_updated int;
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;
  if v_name is null then
    return false;
  end if;

  select id into v_user_id from auth.users where lower(email) = lower(target_email);
  if v_user_id is null then
    raise exception 'user_not_found';
  end if;

  if not (
    exists (select 1 from company_admins where user_id = v_user_id and company_id = target_company_id)
    or exists (
      select 1 from studio_coordinators sc join studios s on s.id = sc.studio_id
      where sc.user_id = v_user_id and s.company_id = target_company_id
    )
    or exists (select 1 from company_bookkeepers where user_id = v_user_id and company_id = target_company_id)
    or exists (select 1 from contracts where trainer_id = v_user_id and company_id = target_company_id)
  ) then
    raise exception 'not_a_member';
  end if;

  update profiles set full_name = left(v_name, 200)
  where id = v_user_id and (full_name is null or trim(full_name) = '');
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 6. HILFE & SUPPORT: Rolle 'bookkeeper' (Rundgang, Kontaktformular)
-- ─────────────────────────────────────────────────────────────────

alter table support_messages drop constraint if exists support_messages_role_check;
alter table support_messages add constraint support_messages_role_check
  check (role in ('admin', 'coordinator', 'bookkeeper', 'trainer', 'platform'));

-- Aus 20261126090000_support_and_onboarding.sql; zusätzlich 'bookkeeper'.
create or replace function mark_onboarding_seen(p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;
  if p_role not in ('admin', 'coordinator', 'bookkeeper', 'trainer', 'platform') then
    raise exception 'invalid_role';
  end if;
  update profiles
  set onboarding_seen = array(select distinct unnest(onboarding_seen || p_role))
  where id = auth.uid();
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 7. RECHTE
-- ─────────────────────────────────────────────────────────────────

revoke all on function
  is_company_bookkeeper(uuid),
  can_read_company_billing(uuid),
  add_company_bookkeeper(uuid, text),
  remove_company_bookkeeper(uuid, uuid),
  get_company_bookkeepers(uuid),
  get_billing_payment_settings(uuid)
from public, anon;

grant execute on function
  is_company_bookkeeper(uuid),
  can_read_company_billing(uuid),
  add_company_bookkeeper(uuid, text),
  remove_company_bookkeeper(uuid, uuid),
  get_company_bookkeepers(uuid),
  get_billing_payment_settings(uuid)
to authenticated;

notify pgrst, 'reload schema';
