# Checkliste: AVVs/DPAs und Datenschutz-To-dos vor dem Launch

> Arbeitsliste, kein Rechtstext. Grundlage: Code-Review des Repos am 25.11.2026, aktualisiert nach dem Hetzner-Umzug am 03.12.2026. Links und Bedingungen bei Abschluss jeweils aktuell prüfen.

## 1. Dienstleister, mit denen du einen AVV/DPA brauchst

Im Code gefunden: Supabase (Datenbank, Auth, Edge Functions), Hetzner Online GmbH (Hosting in Nürnberg/DE, löste Vercel am 02.12.2026 ab), Resend (E-Mail über Supabase-SMTP), Sentry (Fehlerüberwachung, EU-Region) und die Pwned-Passwords-API (Passwortprüfung über serverseitigen Proxy `/api/pwned-range`, sodass der Dienst keine Nutzer-IPs sieht). Kein Tracking, keine Analytics, keine externen Fonts zur Laufzeit (next/font hostet Google Fonts selbst), kein Zahlungsanbieter.

- [ ] **Supabase** – DPA unter supabase.com/legal/dpa. Muss in der Regel aktiv angefordert und unterschrieben werden (im Dashboard unter Organization → Legal Documents bzw. über das verlinkte Formular). Unterschriebenes PDF ablegen. Transfer Impact Assessment (TIA) von Supabase mit herunterladen, falls angeboten.
- [x] **Hetzner Online GmbH** – Hosting der App (`class-y-prod` in Nürnberg, `nbg1`). AVV in der Hetzner Cloud Console abgeschlossen (02.12.2026). *(Vercel wurde am 02./03.12.2026 abgelöst; Domains & Git getrennt.)*
- [ ] **Sentry** – DPA unter sentry.io/legal/dpa. Gilt laut Sentry als Teil der Nutzungsbedingungen; als PDF herunterladen und ablegen. Prüfen, dass die Organisation in der **EU-Region (de.sentry.io)** angelegt ist; die Region lässt sich nachträglich nicht ändern. Datenaufbewahrung im Tarif nachsehen und in der Datenschutzerklärung eintragen. In den Organisationseinstellungen „Prevent Storing of IP Addresses“ und den serverseitigen Data Scrubber aktivieren.
- [ ] **Resend** – DPA unter resend.com/legal/dpa. Ebenfalls herunterladen bzw. unterschreiben und ablegen.
- [ ] **IONOS (HiDrive)** – speichert die verschlüsselten nächtlichen Backups. AVV im IONOS Control Center (Menü „Datenschutz“ bzw. „Vertrag zur Auftragsverarbeitung“) abschließen; deckt dann auch ein IONOS-Postfach ab.
- [ ] **GitHub** – die Backup-Action erzeugt den unverschlüsselten Dump auf dem GitHub-Runner. GitHubs DPA (github.com/customer-terms → Data Protection Agreement) gilt für Kundenkonten automatisch; als PDF ablegen. Darauf achten, dass Dump-Inhalte nie in Logs oder Artifacts landen.
- [ ] **E-Mail-Postfach für Kontakt/Support** (z. B. IONOS, Google Workspace, Microsoft 365) – AVV im jeweiligen Kundenkonto abschließen. Die Domain liegt laut Repo bei IONOS; falls dort auch Postfächer laufen, AVV im IONOS Control Center abschließen.
- [ ] **Buchhaltung/Rechnungen an Kund:innen** (z. B. lexoffice, sevDesk, Steuerberater:in) – sobald gewählt, AVV abschließen und in Datenschutzerklärung ergänzen.

Pwned Passwords (api.pwnedpasswords.com): kein DPA verfügbar, öffentliche API; Anfragen laufen über `/api/pwned-range` auf dem eigenen Server (mit `Add-Padding`), sodass der Dienst nur das 5-Zeichen-Hash-Präfix und keine Nutzer-IPs sieht.

Nicht nötig (keine personenbezogenen Daten der App): IONOS-DNS allein.

## 2. Einstellungen, die zu den Texten passen müssen

- [x] Hetzner-VM: Standort **Nürnberg (`nbg1`, DE)**, Caddy-Access-Logs mit 7-Tage-Rotation ohne Cookies/Auth-Header (umgestellt 02.12.2026).
- [x] Resend: Domain class-y.de sendet aus **eu-west-1 (Irland)** (geprüft 25.11.2026).
- [ ] Supabase: Region eu-west-1 ist laut Projekt-Setup gesetzt, im Dashboard bestätigen.
- [ ] Backups: Die nächtliche GitHub Action muss einmal erfolgreich gelaufen sein, bevor die AVV-Anlage 2 so unterschrieben wird (Supabase läuft im Free-Tarif ohne eigene Backups).
- [x] Supabase: Passwort-Mindestlänge im gehosteten Dashboard auf **8** erhöht (02.12.2026).
- [ ] 2FA für alle Admin-Zugänge (Hetzner und IONOS erledigt; Supabase, Resend, GitHub prüfen).
- [x] DPF: Sentry, Resend (und GitHub) zertifiziert; Supabase nicht, dort gelten Standardvertragsklauseln. Vertragspartner ist Supabase Pte. Ltd. (Singapur). Eingetragen am 25.11.2026.
- [x] Log-Aufbewahrung: Hetzner/Caddy 7 Tage, Supabase Free 1 Tag (Pro 7 Tage), Sentry 90 Tage. Bei Tarifwechsel Datenschutzerklärung prüfen.

## 3. Dokumente, die du selbst führen musst

- [ ] **Verzeichnis von Verarbeitungstätigkeiten** als Verantwortliche (Art. 30 Abs. 1 DSGVO): Website, Konten, Kund:innenverwaltung, E-Mail.
- [ ] **Verzeichnis als Auftragsverarbeiterin** (Art. 30 Abs. 2 DSGVO): je Kund:in Name, Kategorien der Verarbeitung, Unterauftragsverarbeiter, Drittlandtransfers, TOM-Verweis.
- [ ] Unterschriebene AVVs mit jedem Kunden (Vorlage `avv-vorlage.md`).
- [ ] Prozess für Datenschutzverletzungen: wer meldet wem innerhalb von 48 h (an Kund:innen) bzw. 72 h (an die Behörde, wenn du selbst verantwortlich bist).
- [ ] Prozess für Auskunft und Löschung: Die App hat noch keine Konto-Löschung und keinen Datenexport. Bis es die gibt, Anfragen per E-Mail manuell über das Supabase-Dashboard bearbeiten und das dokumentieren.

## 4. Offene Rechtsfragen für die anwaltliche Prüfung

1. **Rollenverteilung bei Trainer:innen-Konten:** Ein Konto kann mit mehreren Unternehmen verbunden sein, die Stammdaten pflegen die Trainer:innen selbst. Ist class-y dafür eigene Verantwortliche, Auftragsverarbeiterin der jeweiligen Unternehmen oder liegt gemeinsame Verantwortlichkeit vor?
2. **Nutzungsbedingungen für eingeladene Nutzer:innen:** Trainer:innen schließen keinen Vertrag mit class-y. Braucht es eigene kurze Nutzungsbedingungen, die beim ersten Login bestätigt werden?
3. **AGPL-3.0-Lizenz** des Repos im Verhältnis zum kommerziellen SaaS-Angebot (AGPL verpflichtet zur Herausgabe des Quellcodes an Nutzer:innen eines Netzwerkdienstes).
4. **Haftungshöchstgrenze und SLA-Werte** in den AGB.
5. **Rechtsform und Impressum:** Einzelunternehmen oder GmbH/UG, ab wann Handelsregister.

## 5. Plan für den Produktivbetrieb (umgesetzt 02.12.2026)

- [x] **Hosting:** Vercel abgelöst durch eigene Hetzner-Cloud-VM `class-y-prod` (`nbg1`, Setup in `deploy/`).
- [x] **Hetzner-AVV** in der Hetzner Cloud Console abgeschlossen (02.12.2026).
- [x] **Datenbank:** Supabase Free beibehalten (kommerziell erlaubt; Backups laufen über die eigene HiDrive-Sicherung). Auf Supabase Pro (25 $/Monat) erst wechseln, wenn die Datenbank Richtung 500 MB wächst oder Point-in-Time-Recovery gebraucht wird.
- [x] **Texte angepasst:** In `datenschutz.md` und `avv-vorlage.md` Vercel durch Hetzner Online GmbH (Deutschland) ersetzt, 7-Tage-Log-Frist und TOM (Server-Updates, Firewall, SSH) ergänzt.
- [ ] Altes Vercel-Projekt endgültig löschen (Domains & Git-Verbindung am 03.12.2026 getrennt).
