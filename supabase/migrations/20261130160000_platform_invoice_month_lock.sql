-- class-y-Rechnungen: abgerechneten Monat sperren, Nachreichung anfragen, Storno und Neuausstellung.
--
-- 1. Sperre: Solange es für Company und Monat eine gültige Rechnung gibt (kind = 'invoice',
--    status <> 'cancelled'), darf sich die Rechnungsgrundlage nicht mehr ändern. Gesperrt ist
--    bewusst nur, was die Rechnung verändern würde: die Zahl der aktiven Personen je Art
--    (freiberuflich / angestellt). Alles andere bleibt möglich, z. B. Kurszeiten korrigieren,
--    Gutschriften für bereits aktive Trainer:innen ausstellen, stornieren und korrigieren,
--    Prüfungen und Korrekturwünsche zu Belegen. So läuft die Abrechnung der Company mit ihren
--    Trainer:innen weiter, und die class-y-Rechnung bleibt trotzdem richtig.
--    Durchgesetzt per Constraint-Trigger (deferred, also am Ende der Transaktion), damit
--    mehrstufige Abläufe in einer RPC (z. B. Gutschrift stornieren und neu ausstellen) nur am
--    Endstand gemessen werden. Fehlercode: month_invoiced.
--    Nicht geprüft: Löschen einer ganzen Company (DSGVO) – die Rechnung bleibt als Snapshot.
--
-- 2. Nachreichung: Company-Admins fragen zu einer gültigen Rechnung eine Korrektur an (Text).
--    Die Plattform-Admin sieht offene Anfragen in der Monatsübersicht und storniert oder
--    markiert sie als erledigt / abgelehnt. Ein Storno erledigt offene Anfragen automatisch.
--
-- 3. Storno + Neuausstellung in einem Schritt (reissue_platform_invoice), z. B. nach geänderten
--    Preisen. Die Vorschau liefert dafür die bestehende bzw. zuletzt stornierte Rechnung mit,
--    damit die Differenz sichtbar ist.
--
-- 4. Rechnungen erst nach Monatsende (Problem month_not_finished), sonst wären die restlichen
--    Tage des laufenden Monats sofort gesperrt.

-- ─────────────────────────────────────────────────────────────────
-- 1. SPERRE
-- ─────────────────────────────────────────────────────────────────

-- Prüft, ob die aktiven Personen eines abgerechneten Monats noch zur Rechnung passen.
-- Je Company, Monat und Anweisung nur einmal (mehrere geänderte Zeilen, gleicher Endstand).
create or replace function platform_invoice_lock_check(p_company_id uuid, p_month date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_inv platform_invoices;
  v_key text;
  v_done text;
  v_freelancers integer;
  v_employees integer;
begin
  if p_company_id is null or p_month is null then
    return;
  end if;

  select * into v_inv from platform_invoices
  where company_id = p_company_id
    and period_month = date_trunc('month', p_month)::date
    and kind = 'invoice' and status <> 'cancelled';
  if not found then
    return;
  end if;
  -- Company wird gerade gelöscht (DSGVO): nichts zu schützen.
  if not exists (select 1 from companies where id = p_company_id) then
    return;
  end if;

  v_key := p_company_id::text || ':' || v_inv.period_month::text || '@' || statement_timestamp()::text;
  v_done := coalesce(current_setting('class_y.invoice_lock_checked', true), '');
  if position(v_key in v_done) > 0 then
    return;
  end if;
  perform set_config('class_y.invoice_lock_checked', right(v_done || '|' || v_key, 4000), true);

  select a.freelancers, a.employees into v_freelancers, v_employees
  from platform_invoice_active_people(p_company_id, v_inv.period_month) a;

  if v_freelancers is distinct from coalesce((v_inv.snapshot->'counts'->>'freelancers')::integer, 0)
     or v_employees is distinct from coalesce((v_inv.snapshot->'counts'->>'employees')::integer, 0) then
    raise exception 'month_invoiced'
      using detail = v_inv.number,
            hint = 'Der Monat ist abgerechnet. Änderungen an aktiven Personen nur nach Storno der class-y-Rechnung.';
  end if;
end;
$$;

-- Kurse: relevant sind Datum, Studio, Trainer:in, Status und Prüfstatus.
create or replace function platform_invoice_lock_course_sessions()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and new.date is not distinct from old.date
     and new.studio_id is not distinct from old.studio_id
     and new.trainer_id is not distinct from old.trainer_id
     and new.status is not distinct from old.status
     and new.review_status is not distinct from old.review_status then
    return null;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform platform_invoice_lock_check((select company_id from studios where id = old.studio_id), old.date);
  end if;
  if tg_op in ('UPDATE', 'INSERT') then
    perform platform_invoice_lock_check((select company_id from studios where id = new.studio_id), new.date);
  end if;
  return null;
end;
$$;

-- Belege: Gutschriften und Tätigkeitsnachweise zählen als aktiv (Stornobelege nicht).
create or replace function platform_invoice_lock_billing_documents()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.kind is not distinct from old.kind
     and new.trainer_id is not distinct from old.trainer_id
     and new.month is not distinct from old.month
     and new.company_id is not distinct from old.company_id then
    return null;
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.kind in ('credit_note', 'statement') then
    perform platform_invoice_lock_check(old.company_id, old.month);
  end if;
  if tg_op in ('UPDATE', 'INSERT') and new.kind in ('credit_note', 'statement') then
    perform platform_invoice_lock_check(new.company_id, new.month);
  end if;
  return null;
end;
$$;

-- Verträge: bestimmen, ob eine aktive Person freiberuflich oder angestellt zählt.
-- Geprüft werden alle abgerechneten Monate, die die alte oder neue Laufzeit berühren.
create or replace function platform_invoice_lock_contracts()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  if tg_op = 'UPDATE'
     and new.employment_type is not distinct from old.employment_type
     and new.status is not distinct from old.status
     and new.valid_from is not distinct from old.valid_from
     and new.valid_to is not distinct from old.valid_to
     and new.trainer_id is not distinct from old.trainer_id
     and new.company_id is not distinct from old.company_id then
    return null;
  end if;

  for r in
    select distinct i.company_id, i.period_month
    from platform_invoices i
    join (
      select old.company_id as company_id, old.valid_from as v_from, old.valid_to as v_to, old.status as status
      where tg_op in ('UPDATE', 'DELETE')
      union all
      select new.company_id, new.valid_from, new.valid_to, new.status
      where tg_op in ('UPDATE', 'INSERT')
    ) c on c.company_id = i.company_id
    where i.kind = 'invoice' and i.status <> 'cancelled'
      and c.status in ('active', 'ended')
      and i.period_month <= coalesce(c.v_to, 'infinity'::date)
      and (i.period_month + interval '1 month' - interval '1 day')::date >= c.v_from
  loop
    perform platform_invoice_lock_check(r.company_id, r.period_month);
  end loop;
  return null;
end;
$$;

revoke all on function
  platform_invoice_lock_check(uuid, date),
  platform_invoice_lock_course_sessions(),
  platform_invoice_lock_billing_documents(),
  platform_invoice_lock_contracts()
from public, anon, authenticated;

drop trigger if exists course_sessions_platform_invoice_lock on course_sessions;
create constraint trigger course_sessions_platform_invoice_lock
  after insert or update or delete on course_sessions
  deferrable initially deferred
  for each row execute function platform_invoice_lock_course_sessions();

drop trigger if exists billing_documents_platform_invoice_lock on billing_documents;
create constraint trigger billing_documents_platform_invoice_lock
  after insert or update or delete on billing_documents
  deferrable initially deferred
  for each row execute function platform_invoice_lock_billing_documents();

drop trigger if exists contracts_platform_invoice_lock on contracts;
create constraint trigger contracts_platform_invoice_lock
  after insert or update or delete on contracts
  deferrable initially deferred
  for each row execute function platform_invoice_lock_contracts();

-- ─────────────────────────────────────────────────────────────────
-- 2. NACHREICHUNG ANFRAGEN
-- ─────────────────────────────────────────────────────────────────
create table platform_invoice_correction_requests (
  id           uuid primary key default gen_random_uuid(),
  invoice_id   uuid not null references platform_invoices(id) on delete cascade,
  company_id   uuid references companies(id) on delete cascade,
  message      text not null check (char_length(btrim(message)) between 1 and 2000),
  status       text not null default 'open' check (status in ('open', 'done', 'declined')),
  response     text check (response is null or char_length(response) <= 2000),
  created_by   uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  resolved_by  uuid references profiles(id) on delete set null
);

create index platform_invoice_correction_requests_invoice_idx
  on platform_invoice_correction_requests (invoice_id);
-- Je Rechnung höchstens eine offene Anfrage.
create unique index platform_invoice_correction_requests_one_open
  on platform_invoice_correction_requests (invoice_id) where status = 'open';

alter table platform_invoice_correction_requests enable row level security;

create policy "platform_invoice_correction_requests: lesen"
  on platform_invoice_correction_requests for select
  using (is_platform_admin() or (company_id is not null and can_read_platform_invoices(company_id)));
-- Schreiben ausschließlich über die RPCs unten.

create or replace function request_platform_invoice_correction(p_invoice_id uuid, p_message text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inv platform_invoices;
  v_id uuid;
begin
  select * into v_inv from platform_invoices where id = p_invoice_id;
  if not found or v_inv.company_id is null then
    raise exception 'invoice_not_found';
  end if;
  if not is_company_admin(v_inv.company_id) then
    raise exception 'not_authorized';
  end if;
  if v_inv.kind <> 'invoice' or v_inv.status = 'cancelled' then
    raise exception 'invoice_not_cancellable';
  end if;
  if p_message is null or btrim(p_message) = '' then
    raise exception 'message_required';
  end if;
  if exists (select 1 from platform_invoice_correction_requests where invoice_id = p_invoice_id and status = 'open') then
    raise exception 'request_already_open';
  end if;

  insert into platform_invoice_correction_requests (invoice_id, company_id, message, created_by)
  values (p_invoice_id, v_inv.company_id, btrim(p_message), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- Plattform-Admin: Anfrage ohne Storno abschließen (erledigt oder abgelehnt, optional mit Antwort).
create or replace function resolve_platform_invoice_correction(p_request_id uuid, p_status text, p_response text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  if p_status not in ('done', 'declined') then
    raise exception 'invalid_status';
  end if;
  update platform_invoice_correction_requests
  set status = p_status,
      response = nullif(btrim(coalesce(p_response, '')), ''),
      resolved_at = now(),
      resolved_by = auth.uid()
  where id = p_request_id and status = 'open';
  if not found then
    raise exception 'request_not_found';
  end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 3. STORNO (erledigt offene Anfragen) UND NEUAUSSTELLUNG
-- ─────────────────────────────────────────────────────────────────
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

  update platform_invoice_correction_requests
  set status = 'done', resolved_at = now(), resolved_by = auth.uid()
  where invoice_id = v_inv.id and status = 'open';

  return v_id;
end;
$$;

-- Storno und sofortige Neuausstellung mit aktuellen Daten und Preisen (eine Transaktion:
-- scheitert das Ausstellen, bleibt auch das Original bestehen). Gibt die neue Rechnung zurück.
create or replace function reissue_platform_invoice(p_invoice_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inv platform_invoices;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  select * into v_inv from platform_invoices where id = p_invoice_id;
  if not found then
    raise exception 'invoice_not_found';
  end if;
  perform cancel_platform_invoice(p_invoice_id);
  return issue_platform_invoice(v_inv.company_id, v_inv.period_month);
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 4. VORSCHAU MIT BESTEHENDER / STORNIERTER RECHNUNG, ERST NACH MONATSENDE
-- ─────────────────────────────────────────────────────────────────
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

-- Übersicht: zusätzlich offene Nachreichungs-Anfragen je Company und Monat.
drop function if exists get_platform_invoice_overview(date);
create function get_platform_invoice_overview(p_month date)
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
  invoice_total numeric,
  open_requests integer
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
         i.id, i.number, i.status, i.total,
         (select count(*)::integer from platform_invoice_correction_requests r
          where r.invoice_id = i.id and r.status = 'open')
  from companies c
  cross join lateral (select platform_invoice_compute(c.id, v_month) as p) pc
  left join platform_invoices i
    on i.company_id = c.id and i.period_month = v_month and i.kind = 'invoice' and i.status <> 'cancelled'
  where c.deletion_scheduled_for is null or c.deletion_scheduled_for > current_date
  order by c.name;
end;
$$;

revoke all on function
  get_platform_invoice_overview(date),
  request_platform_invoice_correction(uuid, text),
  resolve_platform_invoice_correction(uuid, text, text),
  reissue_platform_invoice(uuid)
from public, anon;

grant execute on function
  get_platform_invoice_overview(date),
  request_platform_invoice_correction(uuid, text),
  resolve_platform_invoice_correction(uuid, text, text),
  reissue_platform_invoice(uuid)
to authenticated;

notify pgrst, 'reload schema';
