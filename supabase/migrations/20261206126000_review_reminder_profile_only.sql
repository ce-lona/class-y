-- „Erinnerung am letzten Prüftag“ ist keine Firmen-Einstellung mehr (wie die Beleg-Mail seit
-- 20261206121000).
--
-- Ob eine Trainer:in am letzten Prüftag erinnert wird, steht nur noch in ihrem Profil
-- (profiles.mail_review_reminder, Standard an). Der Firmen-Schalter
-- company_billing_settings.notify_review_reminder bleibt als Spalte stehen (Ops-Skripte lesen und
-- schreiben ihn), wirkt aber nicht mehr. billing_run_daily ist sonst unverändert gegenüber
-- 20261201160000_reapply_billing_page_redesign.sql.
--
-- Achtung beim Einspielen: Firmen, deren Schalter aus ist (Ops-Pause aus
-- scripts/ops/gutschriften-spaeter-einladen), bekommen danach für jeden offenen Beleg am letzten
-- Prüftag wieder eine Erinnerung an alle Personen mit Profilwert an.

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

comment on column company_billing_settings.notify_review_reminder is
  'Ohne Wirkung seit 20261206126000: Die Erinnerung am letzten Prüftag stellt jede Person im Profil ein (profiles.mail_review_reminder).';
