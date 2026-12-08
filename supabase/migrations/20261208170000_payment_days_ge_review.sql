-- Zahlungsziel länger als die Prüffrist (Vorschlag 08.12.2026, Entscheidung jd offen).
--
-- Das PDF verspricht „wird bis zum {Erstellung + payment_days} überwiesen“. In die Überweisung
-- kommt ein Beleg aber erst, wenn die Prüffrist vorbei ist: Fristende ist Erstellung + review_days,
-- freigegeben wird am Tag danach (billing_run_daily: review_due < heute; lib/paymentRun.ts
-- „in Prüfung“ solange review_due >= heute). Damit der Zahltag nie vor der Freigabe liegt, gilt
-- payment_days > review_days, also mindestens Prüffrist + 1 Tag. Obergrenze payment_days bleibt
-- 60 (reicht für Prüffrist 30 → 31).
--
-- Bestandsdaten: Wo das Zahlungsziel nicht länger ist, wird es auf Prüffrist + 1 angehoben
-- (Prod am 08.12.2026: keine Firma betroffen, alle 3 Tage Prüffrist / 14 Tage Zahlungsziel).
-- Standard für neue Firmen und Firmen ohne eigene Zeile: 10 Tage Prüffrist, 14 Tage Zahlungsziel
-- (vorher 10 / 10).

update company_billing_settings set payment_days = review_days + 1 where payment_days <= review_days;

alter table company_billing_settings
  alter column payment_days set default 14,
  drop constraint if exists company_billing_settings_payment_after_review,
  add constraint company_billing_settings_payment_after_review check (payment_days > review_days);

create or replace function billing_settings_for(p_company_id uuid)
returns company_billing_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s from company_billing_settings s where s.company_id = p_company_id),
    row(p_company_id, 'manual', 1, 10, false, 14, 'GS', now(), true, true, true, null, true, 'sequential',
        'G-{YYYY}-{MM}-{NR:4}', 'GK-{YYYY}-{MM}-{NR:4}', 'TN-{YYYY}-{MM}-{NR:4}', '{NUMMER}-S{N}',
        '{NUMMER}-{N:2}', 'first')::company_billing_settings
  );
$$;

revoke all on function billing_settings_for(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
