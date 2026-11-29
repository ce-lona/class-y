# class-y — Arbeitsstand

Lebendes Dokument, damit jederzeit ein anderer Agent übernehmen kann. Jede neue Aufgabe hier
eintragen, bevor die Arbeit beginnt, und beim Abschluss abhaken. Nur eigene Abschnitte ändern.

Regeln für alle Agenten:

- Nur in `/Users/jd/Code/class-y` arbeiten (Repo `ce-lona/class-y`). Den Ordner `lumi` nie anfassen.
- Vor jedem Commit/Push `pwd` und `git remote -v` prüfen. Mehrere Agenten arbeiten parallel im
  selben Ordner: nur eigene Dateien/Hunks committen.
- Nach jedem Push den GitHub-Actions-Lauf prüfen und rote Läufe selbst beheben.
- Prod-Migrationen führt Jennifer selbst aus (`supabase db push --linked`).
- UI-Texte nur in `i18n/de.ts`, Antworten an Jennifer auf Deutsch.

## Gutschriften und Belege

- Iteration 1 live in Prod (seit 2026-11-28): Gutschriften, Stornos, Nachweise, täglicher Job 5:05 Berlin.
- E-Mail-Benachrichtigungen zu Gutschriften gepusht (Commit 6ae57f8), Links auf `APP_URL` class-y.de.
- Offen: XRechnung/ZUGFeRD (Iteration 2).

## Kurserfassung: Teilnehmerzahl, Kursspecials, Team Teach, Prüfliste

- [x] Branch `features/courses-tn-specials-review` (von main): Migrationen
  `20261129150000` bis `20261129153000`, pgTAP `course_features.test.sql`.
  - Einstellungen › Kurserfassung (`company_course_settings`): Teilnehmerzahl aus/optional/Pflicht,
    Team Teach an/aus, Prüfliste an/aus mit Uhrzeit-Toleranz und „ungeprüft zurückhalten“.
  - Kursspecials im Kursplan: Slot mit fester Zeit, Kurstyp und Trainer:in optional
    (`course_plan_slots.is_special/title`). Wer einträgt, wählt das Format.
  - Team Teach: Einladung beim Eintragen, Partner:in bestätigt und bekommt einen eigenen Eintrag
    (`team_teach_invites`, `course_sessions.team_teach_of`), keine Vertretung.
  - Prüfliste: Abweichungen vom Kursplan (`review_status`, `review_reasons`) unter Kurse › Zu
    prüfen; abgelehnt = nicht abrechnen, ungeprüft je nach Einstellung zurückhalten.
- [x] pgTAP komplett grün (312 Tests) und E2E `e2e/course-features.spec.ts` grün, beides gegen
  einen frischen, separaten Supabase-Stack. Hinweis: `trainer-courses`, `plans` und `monitoring`
  scheitern auf frisch geseedeter DB, weil die Seed-Verträge auf zwei Studios beschränkt sind
  (unabhängig von diesem Branch); mit beendeten Seed-Verträgen laufen sie grün.
- [ ] PR, danach Jennifer: `supabase db push --linked`.
- Team Teach: beide immer voll nach eigenem Vertrag (Entscheidung Jennifer 2026-11-29, keine
  Option „zur Hälfte“).
- Offen/später: einmalige Kursspecials ohne Neuveröffentlichung, Liste „Vor dem Lauf“ in der
  Abrechnung, offene Specials prominenter in „Meine Kurse“.

## Vertretungen

- [x] Wochen-Pfeile für künftige Vertretungen (Commit 2eda74d) ist auf origin/main, CI grün
  (mitgelaufen in Lauf 46145727498).

## Rollenmodell um Studio-Admin erweitern

- Ziel: Plattform-Admin (mehrere möglich), Company-Admin (ganze Kette), Studio-Admin (intern
  `studio_coordinators`, bisher „Kurskoordinator:in“, studioweit), Trainer:innen über mehrere
  Companies, nur für freigegebene Studios.
- [x] Migration `20261128150000_studio_admin_permissions.sql`: Rechte pro Company in
  `studio_admin_permissions` (Kurstypen / Verträge: darf, mit Bestätigung, darf nicht;
  Abrechnung bei nicht getrennter Abrechnung: darf / darf nicht). Standard: mit Bestätigung,
  mit Bestätigung, darf nicht.
- [x] Verträge company-weit; Studio-Admin-Angebote ggf. `approval_status = pending_approval`,
  Company-Admin bestätigt (`review_contract`) und beschränkt optional (`set_contract_studios`).
  Studio-Beschränkung gilt jetzt auch für Trainer:innen (`trainer_cleared_for_studio`: Studios,
  Pläne, Kurse erfassen, Vertretungen).
- [x] Kurstypen durch Studio-Admins (`studio_admin_save_course_type`, Vorschläge mit
  `pending_change`, Bestätigung `review_course_type`); unbestätigte nicht planbar.
- [x] Mehrere Plattform-Admins (`get/add/remove_platform_admin`, Edge Function
  `invite-platform-admin`, Karte in den Plattform-Einstellungen).
- [x] UI: Rechte-Karte in Einstellungen, Bestätigen/Ablehnen + „Studios“ auf der Trainer-Seite,
  Kurstypen für Studio-Admins, Company-Auswahl (`store/companyStore.ts`, `availableRoles[].key/companyId`).
- [x] pgTAP: `studio_admin_permissions.test.sql` (39 Tests), alle Testdateien grün (lokal).
- [ ] Commit/Push + CI, dann Jennifer: `supabase db push --linked` und
  `supabase functions deploy invite-platform-admin`.
- Offen/später: Vertragsänderungen durch Studio-Admins „mit Bestätigung“ (aktuell nur Angebote;
  Beenden nur mit Recht „darf“), E-Mail an Company-Admin bei neuen Bestätigungsanfragen.

## Navigation und Einstellungen aufräumen

- [x] Hell/Dunkel/System aus der Kopfleiste in die Einstellungen jeder Rolle
  (Admin: Reiter „Darstellung“, Plattform: unten in den Einstellungen, Trainer: `/courses/settings`).
- [x] Profil nur noch über den Avatar oben rechts, kein eigener Tab mehr.
- [x] Umschalter Admin/Plattform/Trainer entfernt (Entscheidung Jennifer 2026-11-28):
  Plattform-Admins haben eine einzige Ansicht (Companies-Tab + Company-Tabs + Einstellungen mit
  Reiter „Plattform“, `/platform-settings` leitet dorthin um) und eine Company-Auswahl über alle
  Companies (`useMyCompanies` mischt für Plattform-Admins alle Companies dazu, eigene zuerst).
  Company-/Studio-Admins sehen die Auswahl nur bei mehreren Companies. Admin und Trainer
  gleichzeitig wird nicht unterstützt (Trainer-Tabs nur ohne Admin-Rolle). Avatar öffnet direkt
  das Profil.
- [ ] Team-Tab statt „Trainer:innen“ für Admins: alle Personen (Admins, Studio-Admins,
  Trainer:innen), anlegen (mit Vor- und Nachname), filtern, Standard-Sortierung nach Rolle und
  innerhalb nach „zuletzt aktualisiert“. Vertragsbestätigung aus der Trainer-Seite muss erhalten
  bleiben. Startet nach dem Rollen-Umbau.

## Redesign Phase 1 (Branch `redesign/phase-1`, Worktree `../class-y-redesign`)

Plan: `design/prototype/PLAN.md`, Referenz: `design/prototype/index.html`. Nur UI, keine neue Migration
(die Team-Migration `20261128160000_company_team.sql` stammt aus dem übernommenen Team-Tab-WIP).

- [x] Team-Tab aus dem Arbeitsbaum übernommen (Commit „Team tab (WIP …)“), `t.team` ergänzt.
- [x] Theme-Tokens (hell `#F5F4F1`/Karten weiß/Sidebar `#FBFAF8`, ein Dark-Modus in warmem Anthrazit)
  plus Nachschärfung: gedämpfter Text `#6B675F`, Warning `#9A6203`, Success `#3D7A1F`, 8 Kurstyp-Tokens,
  `--input` mit 3:1 (Doku in `design/corporate-design/README.md`).
- [x] App-Shell `components/app-shell/`: Sidebar 248/64 px (localStorage, < 900 px eingeklappt), Avatar-Menü
  (Profil, Hell/Dunkel/System, Abmelden), Kopfleiste `components/nav.tsx` entfernt.
- [x] Company-Wechsler gestaffelt (1 / 2–5 mit Tasten / 6–19 Suche+Angepinnt+Zuletzt+Strg K / ab 20 für
  Plattform-Admins Plattform-Übersicht als Start + Kontextleiste). Pins/Zuletzt in `store/companyStore.ts`.
- [x] Globaler Studio-Filter (`store/studioFilterStore.ts`, `hooks/useStudioFilter.ts`) für Übersicht, Kurse,
  Kurspläne, Team/Trainer:innen, Abrechnung (je Studio).
- [x] Bereiche: Übersicht `/overview` (neu, Startseite), Kurse `/monitoring` (Status-Chips, Zeitraum-Steuerung
  `components/period-control.tsx` + `lib/period.ts`, Kurse | Pro Trainer:in), Kurspläne, Team, Abrechnung;
  Plattform: Übersicht `/companies`, `/platform-admins`, `/support`.
- [x] Einstellungen mit Unternavigation (`?section=company|studios|courseTypes|permissions|billing|privacy`);
  `/studios`, `/privacy`, `?tab=…`, `/platform-settings`, `/courses/settings` leiten um.
- [x] Team als Tabelle mit Rollen-Chips und Seitenpanel (`components/team-member-panel.tsx`).
- [x] Trainer:in: Sidebar mit „Kurs eintragen“, Meine Kurse mit Zeitraum (unbegrenzt zurück), mobil Bottom-Bar
  (Woche, Plan, Plus, Abrechnung, Profil).
- [x] Rundgang-Ziele, Handbuch-Texte, E2E-Tests angepasst. `playwright.config.ts` kennt `E2E_PORT`.
- [x] Nachtrag: „Kurs eintragen“ als Drawer/Bottom-Sheet (`components/log-course-sheet.tsx`, `/courses/log`
  bleibt Fallback), Meine Kurse mit Liste/Woche und Company-Chips, „Person hinzufügen“ in einem Schritt.
- Offen: Plattform-Übersicht-Spalten (offene Freigaben, überfällig, letzte Aktivität) kommen mit RPC in Phase 2;
  Verlauf (Phase 3).
