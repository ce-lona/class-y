-- Nummernkreise als Vorlagen mit Platzhaltern, Ausstellungsdatum je Firma, class-y-Rechnungsnummern
-- als Vorlage und Freigrenze-Standard auf der Plattform (Entscheidung jd, 01.12.2026,
-- Prototypen design/prototypes/nummernkreise-v2.html, ausstellungsdatum.html, plattform-rechnungen.html).
--
-- Platzhalter: {YYYY} {YY} {MM} {FK} (Firmenkürzel = companies.studio_code) {NR:4} (fortlaufend,
-- Stellen optional) {ABRNR} (Abrechnungsnummer der Person). Nur Storno/Korrektur: {NUMMER}
-- (Originalnummer), {N} / {N:2} (1., 2. … Storno bzw. Korrektur), {V} (Version 2, 3 …).
--
-- Standard neue Firmen: G-{YYYY}-{MM}-{NR:4}, GK-…, TN-…, Storno {NUMMER}-S{N}, Korrektur {NUMMER}-{N:2},
-- Ausstellungsdatum 1. des Folgemonats. Firmen im Altsystem-Schema (monthly) behalten ihre Nummern:
-- G-{FK}-{YYYY}-{MM}-{ABRNR}, -K, B-…, Storno {NUMMER}-S, Korrektur {NUMMER}-{V}.
-- class-y-Rechnungen: CY-{FK}-{YYYY}-{MM}, Storno {NUMMER}-S{N}, Korrektur {NUMMER}-{N:2}.

-- ─────────────────────────────────────────────────────────────────
-- 1. Vorlagen rendern und prüfen
-- ─────────────────────────────────────────────────────────────────
create or replace function number_template_render(
  p_tpl text, p_month date, p_fk text, p_nr integer, p_abrnr text, p_nummer text, p_n integer
)
returns text language plpgsql immutable set search_path = public as $$
declare
  v text := p_tpl;
  m text[];
  v_val text;
begin
  v := replace(v, '{YYYY}', to_char(p_month, 'YYYY'));
  v := replace(v, '{YY}', to_char(p_month, 'YY'));
  v := replace(v, '{MM}', to_char(p_month, 'MM'));
  v := replace(v, '{FK}', coalesce(p_fk, ''));
  v := replace(v, '{ABRNR}', coalesce(p_abrnr, ''));
  v := replace(v, '{NUMMER}', coalesce(p_nummer, ''));
  v := replace(v, '{V}', coalesce((p_n + 1)::text, ''));
  loop
    m := regexp_match(v, '\{NR(?::([1-9]))?\}');
    exit when m is null;
    v_val := coalesce(p_nr, 0)::text;
    v := regexp_replace(v, '\{NR(?::[1-9])?\}', lpad(v_val, greatest(coalesce(m[1]::integer, 1), length(v_val)), '0'));
  end loop;
  loop
    m := regexp_match(v, '\{N(?::([1-9]))?\}');
    exit when m is null;
    v_val := coalesce(p_n, 1)::text;
    v := regexp_replace(v, '\{N(?::[1-9])?\}', lpad(v_val, greatest(coalesce(m[1]::integer, 1), length(v_val)), '0'));
  end loop;
  return v;
end;
$$;

-- Liefert einen Problemcode oder null. p_role: 'base' (Gutschrift, Koordination, Nachweis),
-- 'follow' (Storno, Korrektur), 'platform' (class-y-Rechnung).
create or replace function number_template_problem(p_tpl text, p_role text)
returns text language plpgsql immutable set search_path = public as $$
declare
  v text := btrim(coalesce(p_tpl, ''));
  v_rest text;
begin
  if v = '' then return 'empty'; end if;
  if length(v) > 60 then return 'too_long'; end if;
  v_rest := regexp_replace(v, '\{(YYYY|YY|MM|FK|ABRNR|NUMMER|V|NR(:[1-9])?|N(:[1-9])?)\}', '', 'g');
  if v_rest ~ '[{}]' then return 'unknown_placeholder'; end if;
  if v_rest !~ '^[A-Za-z0-9/_.-]*$' then return 'invalid_characters'; end if;

  if p_role = 'follow' then
    if v !~ '\{NUMMER\}' then return 'follow_needs_number'; end if;
    if v ~ '\{(NR|ABRNR|FK)' then return 'follow_only_number'; end if;
    return null;
  end if;

  if v ~ '\{(NUMMER|V|N(:[1-9])?)\}' then return 'follow_placeholder'; end if;
  if v !~ '\{YY' then return 'needs_year'; end if;

  if p_role = 'platform' then
    if v ~ '\{(NR|ABRNR)' then return 'platform_no_counter'; end if;
    if v !~ '\{FK\}' then return 'platform_needs_code'; end if;
    if v !~ '\{MM\}' then return 'platform_needs_month'; end if;
    return null;
  end if;

  if v !~ '\{(NR|ABRNR)' then return 'needs_counter'; end if;
  if v ~ '\{ABRNR\}' and v !~ '\{MM\}' then return 'abrnr_needs_month'; end if;
  return null;
end;
$$;

grant execute on function number_template_render(text, date, text, integer, text, text, integer) to authenticated;
grant execute on function number_template_problem(text, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 2. Einstellungen je Firma
-- ─────────────────────────────────────────────────────────────────
alter table company_billing_settings
  add column number_tpl_credit       text not null default 'G-{YYYY}-{MM}-{NR:4}',
  add column number_tpl_coordination text not null default 'GK-{YYYY}-{MM}-{NR:4}',
  add column number_tpl_statement    text not null default 'TN-{YYYY}-{MM}-{NR:4}',
  add column number_tpl_cancellation text not null default '{NUMMER}-S{N}',
  add column number_tpl_correction   text not null default '{NUMMER}-{N:2}',
  add column issue_date_mode         text not null default 'first'
    check (issue_date_mode in ('last', 'first', 'created'));

-- Altsystem-Firmen: Firmenkürzel aus dem bisherigen Kürzel übernehmen, Nummern bleiben gleich.
update companies c
set studio_code = s.number_prefix
from company_billing_settings s
where s.company_id = c.id and s.number_scheme = 'monthly'
  and (c.studio_code is null or btrim(c.studio_code) = '')
  and not exists (
    select 1 from companies o where o.id <> c.id and upper(btrim(o.studio_code)) = s.number_prefix);

update company_billing_settings s
set number_tpl_credit       = 'G-' || k.code || '-{YYYY}-{MM}-{ABRNR}',
    number_tpl_coordination = 'G-' || k.code || '-{YYYY}-{MM}-{ABRNR}-K',
    number_tpl_statement    = 'B-' || k.code || '-{YYYY}-{MM}-{ABRNR}',
    number_tpl_cancellation = '{NUMMER}-S',
    number_tpl_correction   = '{NUMMER}-{V}'
from (
  select s2.company_id,
         case when upper(btrim(c.studio_code)) = s2.number_prefix then '{FK}' else s2.number_prefix end as code
  from company_billing_settings s2 join companies c on c.id = s2.company_id
) k
where k.company_id = s.company_id and s.number_scheme = 'monthly';

alter table company_billing_settings
  add constraint company_billing_settings_tpl_credit check (number_template_problem(number_tpl_credit, 'base') is null),
  add constraint company_billing_settings_tpl_coordination check (number_template_problem(number_tpl_coordination, 'base') is null),
  add constraint company_billing_settings_tpl_statement check (number_template_problem(number_tpl_statement, 'base') is null),
  add constraint company_billing_settings_tpl_cancellation check (number_template_problem(number_tpl_cancellation, 'follow') is null),
  add constraint company_billing_settings_tpl_correction check (number_template_problem(number_tpl_correction, 'follow') is null),
  add constraint company_billing_settings_tpl_follow_distinct check (number_tpl_cancellation <> number_tpl_correction);

create or replace function billing_settings_for(p_company_id uuid)
returns company_billing_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s from company_billing_settings s where s.company_id = p_company_id),
    row(p_company_id, 'manual', 1, 3, false, 10, 'GS', now(), true, true, true, null, true, 'sequential',
        'G-{YYYY}-{MM}-{NR:4}', 'GK-{YYYY}-{MM}-{NR:4}', 'TN-{YYYY}-{MM}-{NR:4}', '{NUMMER}-S{N}',
        '{NUMMER}-{N:2}', 'first')::company_billing_settings
  );
$$;

revoke all on function billing_settings_for(uuid) from public, anon, authenticated;

-- Zähler für {NR} je Firma und Bereich (Vorlage mit eingesetztem Jahr/Monat).
create table if not exists billing_number_counters (
  company_id  uuid not null references companies(id) on delete cascade,
  scope       text not null,
  last_number integer not null default 0,
  primary key (company_id, scope)
);
alter table billing_number_counters enable row level security;

-- ─────────────────────────────────────────────────────────────────
-- 3. Nummer und Ausstellungsdatum beim Anlegen eines Belegs
-- ─────────────────────────────────────────────────────────────────
create or replace function billing_documents_number_scheme()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_s company_billing_settings := billing_settings_for(new.company_id);
  v_fk text;
  v_abr text;
  v_tpl text;
  v_start uuid;
  v_root text;
  v_chain uuid[];
  v_n integer;
  v_nr integer;
  v_scope text;
  v_candidate text;
  v_i integer := 1;
begin
  -- Nur selbst erzeugte Belege; explizit gesetzte Nummern bleiben unverändert.
  if new.kind not in ('credit_note', 'cancellation', 'statement') or new.number is not null then
    return new;
  end if;

  new.issue_date := case v_s.issue_date_mode
    when 'last' then (new.month + interval '1 month' - interval '1 day')::date
    when 'first' then (new.month + interval '1 month')::date
    else current_date
  end;

  select nullif(upper(btrim(studio_code)), '') into v_fk from companies where id = new.company_id;

  -- Kette bis zum Originalbeleg (Storno: Kette des stornierten Belegs; Korrektur: Vorgänger).
  v_start := case when new.kind = 'cancellation' then new.cancels_id else new.replaces_id end;
  if v_start is not null then
    with recursive up as (
      select d.id, d.replaces_id, d.number, 0 as depth from billing_documents d where d.id = v_start
      union all
      select p.id, p.replaces_id, p.number, up.depth + 1 from billing_documents p join up on p.id = up.replaces_id
    )
    select array_agg(id), (array_agg(number order by depth desc))[1] into v_chain, v_root from up;
  end if;

  if v_root is not null then
    if new.kind = 'cancellation' then
      v_tpl := v_s.number_tpl_cancellation;
      select count(*)::integer + 1 into v_n
      from billing_documents where kind = 'cancellation' and cancels_id = any(v_chain);
    else
      v_tpl := v_s.number_tpl_correction;
      v_n := cardinality(v_chain);
    end if;
    loop
      v_candidate := number_template_render(v_tpl, new.month, v_fk, null, null, v_root, v_n);
      if v_i > 1 then v_candidate := v_candidate || '-' || v_i; end if;
      exit when not exists (
        select 1 from billing_documents d where d.company_id = new.company_id and d.number = v_candidate);
      if v_tpl ~ '\{(N(:[1-9])?|V)\}' then v_n := v_n + 1; else v_i := v_i + 1; end if;
    end loop;
  else
    v_tpl := case
      when new.kind = 'statement' then v_s.number_tpl_statement
      when new.purpose = 'coordination' then v_s.number_tpl_coordination
      else v_s.number_tpl_credit
    end;
    if v_tpl ~ '\{ABRNR\}' then
      v_abr := nullif(btrim((billing_month_contract(
        new.company_id, new.trainer_id,
        case when new.kind = 'statement' then 'statement' else 'credit_note' end,
        new.month)).supplier_number), '');
      v_abr := coalesce(v_abr, upper(left(new.trainer_id::text, 6)));
    end if;
    if v_tpl ~ '\{NR' then
      v_scope := number_template_render(
        regexp_replace(v_tpl, '\{NR(:[1-9])?\}', '#', 'g'), new.month, v_fk, null, v_abr, null, null);
    end if;
    loop
      if v_scope is not null then
        insert into billing_number_counters as c (company_id, scope, last_number)
        values (new.company_id, v_scope, 1)
        on conflict (company_id, scope) do update set last_number = c.last_number + 1
        returning last_number into v_nr;
      end if;
      v_candidate := number_template_render(v_tpl, new.month, v_fk, v_nr, v_abr, null, null);
      if v_scope is null and v_i > 1 then v_candidate := v_candidate || '-' || v_i; end if;
      exit when not exists (
        select 1 from billing_documents d where d.company_id = new.company_id and d.number = v_candidate);
      v_i := v_i + 1;
    end loop;
  end if;
  new.number := v_candidate;

  -- Die neue Gutschrift nennt Nummer und Datum der Storno-Gutschrift, die direkt davor entstanden ist.
  if new.kind = 'credit_note' and new.replaces_id is not null and new.snapshot ? 'replaces' then
    select d.number into v_candidate
    from billing_documents d
    where d.cancels_id = new.replaces_id and d.kind = 'cancellation'
    order by d.created_at desc limit 1;
    new.snapshot := jsonb_set(new.snapshot, '{replaces,cancellation_number}',
      coalesce(to_jsonb(v_candidate), new.snapshot -> 'replaces' -> 'cancellation_number'), true);
  end if;
  return new;
end;
$$;

revoke all on function billing_documents_number_scheme() from public, anon, authenticated;

drop trigger if exists billing_documents_number_scheme on billing_documents;
create trigger billing_documents_number_scheme
  before insert on billing_documents
  for each row execute function billing_documents_number_scheme();

-- Ausstellen ohne Vorab-Nummer: Nummer und Datum kommen aus dem Trigger.
create or replace function billing_issue_internal(
  p_company_id uuid, p_month date, p_studio_id uuid, p_actor uuid, p_kind text default null,
  p_change text default null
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
    if r.change = 'unchanged' or (p_kind is not null and r.kind <> p_kind)
       or (p_change is not null and r.change <> p_change) then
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
    -- enthält alle Zeilen inkl. Abzug, Provision und Pauschale; der Absender ist der aktuelle.
    v_storno_number := null;
    if v_cur.id is not null and r.kind = 'credit_note' then
      v_storno_number := null;
      update billing_documents set status = 'cancelled' where id = v_cur.id;
      insert into billing_documents (
        company_id, studio_id, trainer_id, month, kind, purpose, number, status, cancels_id,
        net, vat_rate, vat, gross, snapshot, created_by
      ) values (
        p_company_id, p_studio_id, r.trainer_id, v_month, 'cancellation', v_cur.purpose, v_storno_number,
        'issued', v_cur.id, -v_cur.net, v_cur.vat_rate, -v_cur.vat, -v_cur.gross,
        v_cur.snapshot || jsonb_build_object(
          'issuer', billing_issuer_snapshot(p_company_id),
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

    v_snapshot := billing_document_snapshot(
      p_company_id, v_month, p_studio_id, r.trainer_id, r.kind, r.purpose, r.employment_type,
      r.kleinunternehmer, r.lines, r.fixed_amount, r.course_count, r.minutes, r.extras);

    if r.kind = 'credit_note' then
      v_number := null;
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
        company_id, studio_id, trainer_id, month, kind, purpose, version, status, review_due,
        replaces_id, net, vat_rate, vat, gross, snapshot, created_by
      ) values (
        p_company_id, p_studio_id, r.trainer_id, v_month, 'statement', r.purpose,
        coalesce(v_cur.version + 1, 1), 'open', current_date + v_settings.review_days, v_cur.id,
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

revoke all on function billing_issue_internal(uuid, date, uuid, uuid, text, text) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 4. class-y-Rechnungen: Vorlagen, Rechnungsdatum, Freigrenze-Standard
-- ─────────────────────────────────────────────────────────────────
alter table platform_invoice_issuer
  add column number_template       text not null default 'CY-{FK}-{YYYY}-{MM}'
    check (number_template_problem(number_template, 'platform') is null),
  add column cancellation_template text not null default '{NUMMER}-S{N}'
    check (number_template_problem(cancellation_template, 'follow') is null),
  add column correction_template   text not null default '{NUMMER}-{N:2}'
    check (number_template_problem(correction_template, 'follow') is null),
  add column issue_date_mode       text not null default 'first'
    check (issue_date_mode in ('last', 'first', 'created')),
  add column freelancer_min_net    numeric(10, 2) not null default 50 check (freelancer_min_net >= 0),
  add constraint platform_invoice_issuer_follow_distinct check (cancellation_template <> correction_template);

-- Freigrenze je Firma: leer = Plattform-Standard.
alter table company_platform_pricing alter column freelancer_min_net drop not null;
alter table company_platform_pricing alter column freelancer_min_net drop default;
update company_platform_pricing set freelancer_min_net = null where freelancer_min_net = 50;
comment on column company_platform_pricing.freelancer_min_net is
  'Eigene Freigrenze (Netto vor Abzug) für Freiberufliche; null = Standard aus platform_invoice_issuer, 0 = keine Grenze.';

create or replace function platform_invoice_issue_date(p_month date)
returns date language sql stable security definer set search_path = public as $$
  select case coalesce((select issue_date_mode from platform_invoice_issuer where id), 'first')
    when 'last' then (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date
    when 'first' then (date_trunc('month', p_month) + interval '1 month')::date
    else current_date
  end;
$$;

revoke all on function platform_invoice_issue_date(date) from public, anon, authenticated;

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
  v_iss platform_invoice_issuer;
  v_code text;
  v_root text;
  v_existing integer;
  v_tpl text;
  v_n integer;
  v_i integer := 1;
  v_candidate text;
begin
  select * into v_iss from platform_invoice_issuer where id;
  v_code := coalesce(
    nullif(upper(btrim(p_studio_code)), ''),
    (select nullif(upper(btrim(studio_code)), '') from companies where id = p_company_id)
  );

  -- Originalnummer: erste Rechnung der Firma im Leistungsmonat.
  select number into v_root from platform_invoices
  where kind = 'invoice' and company_id = p_company_id and period_month = v_month
  order by created_at, number limit 1;

  if p_kind = 'cancellation' then
    v_root := coalesce(v_root, nullif(btrim(p_fallback_base), ''));
    if v_root is null then
      raise exception 'recipient_code_missing';
    end if;
    select count(*)::integer + 1 into v_n from platform_invoices
    where kind = 'cancellation' and company_id = p_company_id and period_month = v_month;
    v_tpl := coalesce(v_iss.cancellation_template, '{NUMMER}-S{N}');
  else
    if v_code is null then
      raise exception 'recipient_code_missing';
    end if;
    select count(*)::integer into v_existing from platform_invoices
    where kind = 'invoice' and company_id = p_company_id and period_month = v_month;
    if v_existing = 0 then
      v_candidate := number_template_render(
        coalesce(v_iss.number_template, 'CY-{FK}-{YYYY}-{MM}'), v_month, v_code, null, null, null, null);
      if not exists (select 1 from platform_invoices where number = v_candidate) then
        return v_candidate;
      end if;
      v_root := v_candidate;
      v_existing := 1;
    end if;
    v_n := v_existing;
    v_tpl := coalesce(v_iss.correction_template, '{NUMMER}-{N:2}');
  end if;

  loop
    v_candidate := number_template_render(v_tpl, v_month, v_code, null, null, v_root, v_n);
    if v_i > 1 then v_candidate := v_candidate || '-' || v_i; end if;
    exit when not exists (select 1 from platform_invoices where number = v_candidate);
    if v_tpl ~ '\{(N(:[1-9])?|V)\}' then v_n := v_n + 1; else v_i := v_i + 1; end if;
  end loop;
  return v_candidate;
end;
$$;

revoke all on function next_platform_invoice_number_for(uuid, date, text, text, text)
  from public, anon, authenticated;

-- Rechnungsdatum nach Einstellung; Storno folgt derselben Regel.
create or replace function issue_platform_invoice(p_company_id uuid, p_month date, p_issue_date date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_issue_date date := coalesce(p_issue_date, platform_invoice_issue_date(p_month));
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
    v_inv.company_id, 'cancellation', v_number, v_inv.period_month,
    platform_invoice_issue_date(v_inv.period_month), platform_invoice_issue_date(v_inv.period_month),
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


-- ─────────────────────────────────────────────────────────────────
-- 5. Freigrenze: Firmenwert oder Plattform-Standard
-- ─────────────────────────────────────────────────────────────────
create or replace function platform_invoice_active_people(p_company_id uuid, p_month date)
returns table (freelancers integer, employees integer)
language sql stable security definer set search_path = public as $$
  with bounds as (
    select date_trunc('month', p_month)::date as v_from,
           (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date as v_to,
           coalesce(
             (select freelancer_min_net from company_platform_pricing where company_id = p_company_id),
             (select i.freelancer_min_net from platform_invoice_issuer i where i.id),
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
      'employee_fee', 1.25, 'freelancer_min_net', coalesce((select i.freelancer_min_net from platform_invoice_issuer i where i.id), 50), 'discount_percent', 0, 'discount_label', null,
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
    'freelancer_min_net', coalesce(v_pricing.freelancer_min_net, (select i.freelancer_min_net from platform_invoice_issuer i where i.id), 50),
    'freelancer_min_net_custom', v_pricing.freelancer_min_net is not null,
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

notify pgrst, 'reload schema';
