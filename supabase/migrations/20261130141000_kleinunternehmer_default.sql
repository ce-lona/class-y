-- § 19 UStG (Kleinunternehmer:in) ist bei neuen Personen standardmäßig AN (2026-11-30).
--
-- Die meisten freiberuflichen Trainer:innen sind Kleinunternehmer:innen. Neue Profile entstehen
-- über handle_new_user (insert nur mit id) und bekommen damit den neuen Standard. Bestehende
-- Werte bleiben unverändert; bereits importierte Personen werden je Person aus der
-- gsystem-Trainerliste nachgezogen (Backfill-Skript außerhalb des Repos, kein Pauschalwert).
--
-- Wirkung: Gutschriften für Kleinunternehmer:innen ohne Umsatzsteuer (vat_rate 0, Hinweis
-- § 19 UStG). Die Person sieht den Haken bei der Vertragsannahme und im Profil und kann ihn
-- dort abwählen. Für Minijob/Festanstellung (Tätigkeitsnachweis) ohne Bedeutung.

alter table profiles alter column kleinunternehmer set default true;
