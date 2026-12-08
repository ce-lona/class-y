-- Gutschrift-Prüffrist: 1 bis 30 Tage für alle Firmen (Wunsch jd 08.12.2026).
-- Entfernt den Trigger aus 20261206120000, der neue/geänderte Werte unter 7 Tagen abgelehnt hat.
-- Der Check `review_days between 1 and 30` und der Standard 10 bleiben. Bestehende Werte
-- (bene System, beneFit: 3 Tage) bleiben unverändert.

drop trigger if exists company_billing_settings_review_days_guard on company_billing_settings;
drop function if exists company_billing_settings_review_days_guard();

comment on column company_billing_settings.review_days is
  'Prüffrist in Tagen (1–30, Standard 10). Danach gibt class-y den Beleg zur Zahlung frei; Korrekturwünsche bleiben möglich.';
