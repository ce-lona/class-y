-- Gutschrift-Prüffrist (Variante A „nur Zahlungsfreigabe“): 7 bis 30 Tage, Standard 10.
--
-- Nach Ablauf der Prüffrist gibt class-y den Beleg zur Zahlung frei (Status auto_approved).
-- Schweigen gilt nicht als Zustimmung; Korrekturwünsche bleiben auch danach möglich.
-- Firmen unter 7 Tagen (bene System, beneFit: 3) werden auf 7 angehoben. Bereits ausgestellte
-- Belege behalten ihr review_due.

alter table company_billing_settings drop constraint if exists company_billing_settings_review_days_check;

update company_billing_settings set review_days = 7 where review_days < 7;
update company_billing_settings set review_days = 30 where review_days > 30;

alter table company_billing_settings
  alter column review_days set default 10,
  add constraint company_billing_settings_review_days_check check (review_days between 7 and 30);

-- Firmen ohne eigene Zeile: Standard 10 Tage (vorher 3).
create or replace function billing_settings_for(p_company_id uuid)
returns company_billing_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s from company_billing_settings s where s.company_id = p_company_id),
    row(p_company_id, 'manual', 1, 10, false, 10, 'GS', now(), true, true, true, null, true, 'sequential',
        'G-{YYYY}-{MM}-{NR:4}', 'GK-{YYYY}-{MM}-{NR:4}', 'TN-{YYYY}-{MM}-{NR:4}', '{NUMMER}-S{N}',
        '{NUMMER}-{N:2}', 'first')::company_billing_settings
  );
$$;

revoke all on function billing_settings_for(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
