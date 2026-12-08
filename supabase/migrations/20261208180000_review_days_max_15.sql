-- Gutschrift-Prüffrist 1 bis 15 Tage (Entscheidung jd 08.12.2026), Standard bleibt 10.
-- Werte über 15 werden auf 15 gesetzt (Prod am 08.12.2026: keine Firma betroffen, alle 3 Tage).
-- Das Zahlungsziel bleibt länger als die Prüffrist (20261208170000); Kürzen der Prüffrist verletzt
-- das nie. Bereits ausgestellte Belege behalten ihr review_due.

update company_billing_settings set review_days = 15 where review_days > 15;

alter table company_billing_settings
  drop constraint if exists company_billing_settings_review_days_check,
  add constraint company_billing_settings_review_days_check check (review_days between 1 and 15);

comment on column company_billing_settings.review_days is
  'Prüffrist in Tagen (1–15, Standard 10). Danach gibt class-y den Beleg zur Zahlung frei; Korrekturwünsche bleiben möglich. Zahlungsziel muss länger sein (payment_days > review_days).';
