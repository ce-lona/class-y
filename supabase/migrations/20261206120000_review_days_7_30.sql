-- Gutschrift-Prüffrist (Variante A „nur Zahlungsfreigabe“): 7 bis 30 Tage, Standard 10.
--
-- Nach Ablauf der Prüffrist gibt class-y den Beleg zur Zahlung frei (Status auto_approved).
-- Schweigen gilt nicht als Zustimmung; Korrekturwünsche bleiben auch danach möglich.
-- Bestehende Firmen behalten ihren Wert (bene System, beneFit: 3 Tage), auch unter 7 – Wunsch jd
-- 05.12.2026. Neue Werte müssen 7 bis 30 Tage sein: Die Prüfung erlaubt 1–30, damit Bestandswerte
-- gültig bleiben; der Trigger unten verlangt 7–30, sobald der Wert neu gesetzt oder geändert wird.
-- Bereits ausgestellte Belege behalten ihr review_due.

alter table company_billing_settings drop constraint if exists company_billing_settings_review_days_check;

update company_billing_settings set review_days = 30 where review_days > 30;

alter table company_billing_settings
  alter column review_days set default 10,
  add constraint company_billing_settings_review_days_check check (review_days between 1 and 30);

-- Neue oder geänderte Prüffrist: mindestens 7 Tage. Bestandswert unter 7 darf stehen bleiben,
-- auch wenn die App beim Speichern anderer Einstellungen alle Felder mitschickt (upsert: das
-- Insert-Prüfen überspringt Firmen, die schon eine Zeile haben; das Update prüft nur Änderungen).
create or replace function company_billing_settings_review_days_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.review_days < 7 then
    if tg_op = 'INSERT' then
      if not exists (select 1 from company_billing_settings s where s.company_id = new.company_id) then
        raise exception 'review_days_too_short' using errcode = '23514';
      end if;
    elsif new.review_days is distinct from old.review_days then
      raise exception 'review_days_too_short' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function company_billing_settings_review_days_guard() from public, anon, authenticated;

drop trigger if exists company_billing_settings_review_days_guard on company_billing_settings;
create trigger company_billing_settings_review_days_guard
  before insert or update of review_days on company_billing_settings
  for each row execute function company_billing_settings_review_days_guard();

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
