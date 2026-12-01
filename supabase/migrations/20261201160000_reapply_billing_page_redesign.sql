-- Reparatur: Auf Prod ist unter der Version 20261130220000 eine frühere Fassung dieser Migration
-- („statement_review“) eingetragen. Die spätere Fassung 20261130220000_billing_page_redesign.sql
-- wurde deshalb nie eingespielt. Auf Prod fehlen damit:
--   - billing_document_snapshot (billing_issue_internal ruft sie auf → Erstellen von Belegen schlägt fehl)
--   - get_billing_draft (PDF-Entwurf auf der Abrechnungsseite)
--   - get_company_platform_invoice_estimate (Nutzungsgebühren, laufender Monat)
--   - billing_run_daily mit Erinnerung auch für Tätigkeitsnachweise
-- Diese Migration legt die Funktionen unverändert aus 20261130220000_billing_page_redesign.sql an
-- (create or replace, auf Datenbanken mit der vollständigen Fassung ändert sich nichts).
-- Alle anderen Teile der Fassung sind auf Prod schon gleich oder durch spätere Migrationen ersetzt.

create or replace function billing_document_snapshot(
  p_company_id uuid, p_month date, p_studio_id uuid, p_trainer_id uuid, p_kind text, p_purpose text,
  p_employment_type text, p_kleinunternehmer boolean, p_lines jsonb, p_fixed_amount numeric,
  p_course_count integer, p_minutes integer, p_extras jsonb
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_settings company_billing_settings := billing_settings_for(p_company_id);
  v_company companies%rowtype;
  v_studio_name text;
  v_profile profiles%rowtype;
  v_details trainer_billing_details%rowtype;
  v_contract contracts%rowtype;
  v_snapshot jsonb;
  r record;
begin
  select * into v_company from companies where id = p_company_id;
  select name into v_studio_name from studios where id = p_studio_id;
  select * into v_profile from profiles where id = p_trainer_id;
  select * into v_details from trainer_billing_details where user_id = p_trainer_id;
  v_contract := billing_month_contract(p_company_id, p_trainer_id, p_kind, v_month);
  select p_employment_type as employment_type, p_kleinunternehmer as kleinunternehmer,
         p_lines as lines, p_fixed_amount as fixed_amount, p_course_count as course_count,
         p_minutes as minutes, p_extras as extras, p_purpose as purpose
  into r;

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

  return v_snapshot;
end;
$$;

revoke all on function
  billing_document_snapshot(uuid, date, uuid, uuid, text, text, text, boolean, jsonb, numeric, integer, integer, jsonb)
from public, anon, authenticated;

create or replace function billing_run_daily(p_today date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_auto integer;
  v_runs integer := 0;
  v_failed integer := 0;
  v_reminders integer;
  r record;
  v_month date := (date_trunc('month', p_today) - interval '1 month')::date;
begin
  update billing_documents
  set status = 'auto_approved'
  where kind in ('credit_note', 'statement') and status = 'open' and review_due < p_today;
  get diagnostics v_auto = row_count;

  insert into billing_notifications (company_id, document_id, recipient_id, kind)
  select d.company_id, d.id, d.trainer_id, 'review_reminder'
  from billing_documents d
  where d.kind in ('credit_note', 'statement')
    and d.status = 'open'
    and d.review_due = p_today
    and (billing_settings_for(d.company_id)).notify_review_reminder
    and billing_notify_recipient_ok(d.trainer_id, 'review_reminder')
  on conflict do nothing;
  get diagnostics v_reminders = row_count;

  for r in
    select s.company_id
    from company_billing_settings s
    where s.mode = 'scheduled'
      and s.run_day = extract(day from p_today)::integer
  loop
    begin
      perform billing_issue_internal(r.company_id, v_month, null, null);
      v_runs := v_runs + 1;
    exception when others then
      -- z. B. fehlende Rechnungsanschrift: die Company sieht den Fehler im Tab.
      v_failed := v_failed + 1;
    end;
  end loop;

  return jsonb_build_object('auto_approved', v_auto, 'runs', v_runs, 'failed', v_failed,
                            'reminders', v_reminders);
end;
$$;

create or replace function get_billing_draft(
  target_company_id uuid, p_month date, p_trainer_id uuid, p_kind text, p_purpose text default 'courses'
)
returns table (kind text, net numeric, vat_rate numeric, vat numeric, gross numeric, snapshot jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  v_cur billing_documents;
  v_rate numeric;
  v_snapshot jsonb;
begin
  if not billing_can_issue(target_company_id, null) then
    raise exception 'not_authorized';
  end if;

  select * into r
  from billing_preview_rows(target_company_id, p_month, null) p
  where p.trainer_id = p_trainer_id and p.kind = p_kind and p.purpose = p_purpose;
  if not found or not r.has_content then
    raise exception 'draft_not_found';
  end if;

  v_rate := case when r.kind = 'credit_note' and not r.kleinunternehmer then 0.19 else 0 end;
  v_snapshot := billing_document_snapshot(
    target_company_id, p_month, null, r.trainer_id, r.kind, r.purpose, r.employment_type,
    r.kleinunternehmer, r.lines, r.fixed_amount, r.course_count, r.minutes, r.extras);
  v_cur := billing_current_document(target_company_id, date_trunc('month', p_month)::date, null,
                                    r.trainer_id, r.kind, r.purpose);
  if v_cur.id is not null and r.kind = 'credit_note' then
    v_snapshot := v_snapshot || jsonb_build_object('replaces', jsonb_build_object(
      'number', v_cur.number, 'issue_date', v_cur.issue_date, 'gross', v_cur.gross));
  end if;

  return query select r.kind, round(r.net, 2), v_rate, round(r.net * v_rate, 2),
                      round(r.net, 2) + round(r.net * v_rate, 2), v_snapshot;
end;
$$;

revoke all on function get_billing_draft(uuid, date, uuid, text, text) from public, anon;
grant execute on function get_billing_draft(uuid, date, uuid, text, text) to authenticated, service_role;

create or replace function get_company_platform_invoice_estimate(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not can_read_company_billing(p_company_id) then
    raise exception 'not_authorized';
  end if;
  return platform_invoice_compute(p_company_id, date_trunc('month', current_date)::date);
end;
$$;

revoke all on function get_company_platform_invoice_estimate(uuid) from public, anon;
grant execute on function get_company_platform_invoice_estimate(uuid) to authenticated, service_role;
