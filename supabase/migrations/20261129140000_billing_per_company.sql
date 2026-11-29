-- Abrechnung nur noch je Company, nicht mehr je Studio.
--
-- Vertragspartner der Trainer:innen ist die Company, also stellt sie die Gutschrift aus. Eine
-- Person bekommt je Monat und Belegart genau einen Beleg über alle Studios; die Kurse stehen
-- chronologisch darauf, das Studio an jeder Zeile. Die Einstellung „Gutschriften je Studio
-- getrennt“ (company_billing_settings.split_by_studio) entfällt.
--
-- Erstellen dürfen Company-/Platform-Admins und Studio-Admins mit dem Recht „Abrechnungen
-- ausstellen“ (studio_admin_permissions.billing = 'allowed'). Belege tragen künftig immer
-- studio_id = null; die Spalte bleibt für ältere Testdaten bestehen.

-- ─────────────────────────────────────────────────────────────────
-- Einstellung entfernen
-- ─────────────────────────────────────────────────────────────────

alter table company_billing_settings drop column split_by_studio;

create or replace function billing_settings_for(p_company_id uuid)
returns company_billing_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s from company_billing_settings s where s.company_id = p_company_id),
    row(p_company_id, 'manual', 1, 3, false, 10, 'GS', now(), true, true, true)::company_billing_settings
  );
$$;

drop function if exists get_company_billing_settings(uuid);
create function get_company_billing_settings(target_company_id uuid)
returns table (
  company_id uuid,
  mode text,
  run_day smallint,
  review_days smallint,
  employee_statements boolean,
  payment_days smallint,
  number_prefix text,
  notify_document_ready boolean,
  notify_review_reminder boolean,
  notify_correction_request boolean,
  billing_address_complete boolean,
  can_edit boolean
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := is_platform_admin() or is_company_admin(target_company_id);
begin
  if not (v_admin or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select s.company_id, s.mode, s.run_day, s.review_days,
           s.employee_statements, s.payment_days, s.number_prefix,
           s.notify_document_ready, s.notify_review_reminder, s.notify_correction_request,
           billing_address_complete(target_company_id), v_admin
    from billing_settings_for(target_company_id) s;
end;
$$;

revoke all on function get_company_billing_settings(uuid) from public, anon;
grant execute on function get_company_billing_settings(uuid) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────
-- Wer darf erstellen? Immer für die ganze Company (p_studio_id muss null sein).
-- ─────────────────────────────────────────────────────────────────

create or replace function billing_can_issue(p_company_id uuid, p_studio_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_studio_id is null
    and (
      is_platform_admin()
      or is_company_admin(p_company_id)
      or (is_company_coordinator(p_company_id)
          and studio_admin_permission(p_company_id, 'billing') = 'allowed')
    );
$$;

-- ─────────────────────────────────────────────────────────────────
-- Täglicher Job: automatische Erstellung einmal je Company
-- ─────────────────────────────────────────────────────────────────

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
  where kind = 'credit_note' and status = 'open' and review_due < p_today;
  get diagnostics v_auto = row_count;

  insert into billing_notifications (company_id, document_id, recipient_id, kind)
  select d.company_id, d.id, d.trainer_id, 'review_reminder'
  from billing_documents d
  where d.kind = 'credit_note'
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
