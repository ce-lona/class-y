# class-y — Arbeitsstand

Lebendes Dokument, damit jederzeit ein anderer Agent übernehmen kann. Jede neue Aufgabe hier
eintragen, bevor die Arbeit beginnt, und beim Abschluss abhaken. Nur eigene Abschnitte ändern.

Regeln für alle Agenten:

- Nur in `/Users/jd/Code/class-y` arbeiten (Repo `ce-lona/class-y`). Den Ordner `lumi` nie anfassen.
- Vor jedem Commit/Push `pwd` und `git remote -v` prüfen. Mehrere Agenten arbeiten parallel im
  selben Ordner: nur eigene Dateien/Hunks committen.
- Nach jedem Push den GitHub-Actions-Lauf prüfen und rote Läufe selbst beheben.
- Prod-Migrationen: `supabase db push --linked` nur mit OK von Jennifer.
- UI-Texte nur in `i18n/de.ts`, Antworten an Jennifer auf Deutsch.

## /trainers vereinheitlichen, Abrechnung-Monatsstatus & Prototyp Kursspecial (2026-12-03)

- Ziel: (1) `/trainers` (Kurskoordination) auf `TeamGroups` + `PersonPanel` umstellen und altes `ContractBoard`/`ContractDetailDrawer` entfernen; (2) HTML-Prototyp `design/prototypes/kursspecial-planen.html` für einmalige Specials im „Kurs eintragen“-Drawer; (3) `useBillingMonth` über gebündelte RPC `get_billing_month_states` von bis zu 39 auf 1 Abfrage optimieren.
- [x] (1) `TeamGroups` + `PersonPanel` mit `isFullAdmin`/`canEditEmployment`-Guards; `trainers/page.tsx` vereinheitlicht; `components/contract-board.tsx` & `contract-detail-drawer.tsx` entfernt; E2E-Tests (`helpers.ts`, `contracts`, `credit-notes`, `billing-blocks`, `bookkeeper`, `monitoring`, `plans`, `trainer-courses`) angepasst.
- [x] (2) Prototyp `design/prototypes/kursspecial-planen.html` erstellt und in `design/prototypes/README.md` + `HANDOFF.md` eingetragen (wartet auf jds Feedback).
- [x] (3) Migration `20261203120000_billing_month_states.sql` (`get_billing_month_states`), pgTAP `billing_month_states.test.sql` (8 Tests), `lib/creditNotes.ts` (inkl. `PGRST202`-Fallback bis Prod-Push), `hooks/useCreditNotes.ts`, `hooks/useBillingMonth.ts`, `hooks/useBillingRules.ts`.
- [ ] `npm run typecheck`, `npm run lint`, Push & CI (inkl. pgTAP + E2E) grün.
- [ ] Prod (erst nach OK von Jennifer): Migration `20261203120000_billing_month_states.sql` per `supabase db push --linked` einspielen.

## Auth-Härtung: gmail/googlemail, Passwort im Profil, Reset-Guard & Zugangslink senden (2026-12-03)

- Ziel: Nach dem Fall einer Trainerin (Doppelklick + googlemail/gmail + fehlender Passwort-Weg) vier Schutzmaßnahmen umsetzen: (1) `invite.html` nennt `{{ .Email }}`, automatisches `gmail.com`/`googlemail.com`-Fallback bei Login & Reset; (2) „Passwort ändern“ im Profil + `/auth/error` für bereits Angemeldete; (3) Admin-Knopf „Zugangslink senden“ im Personen-Panel (Edge Function `resend-access-link`); (4) Session-Check auf `/reset-password` inkl. `/login?next=/reset-password`.
- [x] (1) `supabase/templates/invite.html`, `lib/auth.ts`, `app/(auth)/login/page.tsx` (`?next=`).
- [x] (2) „Passwort ändern“ in Profil (Desktop + Handy) und `/auth/error` mit Session-Prüfung.
- [x] (3) Edge Function `resend-access-link` + `lib/team.ts`/`hooks/useTeam.ts` + Button in `components/person-panel.tsx`.
- [x] (4) Session-Check & E-Mail-Anzeige auf `/reset-password`.
- [x] E2E-Tests, `npm run lint`, `npm run typecheck`, `npm run functions:lint`, `npm run functions:check`, Push (`08ceaf5`, `02da9a7`) & CI (`47073440568`) grün; Deploy Production (`470756…`) grün.
- [x] Prod (OK Jennifer): `resend-access-link` auf `mnltniybwofhxfhakwvb` deployt und `invite.html` via `scripts/ops/20261201_auth_mail_vorlagen.sh` eingespielt.

## Trainerin: Einladungslink „abgelaufen“, Reset-Mail kam nicht (2026-12-03)

- Ziel: Einer Trainerin einen funktionierenden Weg zum Passwort geben und klären, warum die Reset-Mail nicht ankam.
- Befund (Prod-Auth-Logs, nur gelesen): Sie hat die Einladung am 02.12. 13:11 angenommen (`/verify` 200, angemeldet). 1 s später kam ein zweiter POST mit demselben Token (Doppelklick) → „One-time token not found“ → sie sah „Link ungültig“, obwohl sie angemeldet war. Passwort nie gesetzt (kein `PUT /user`). Ihre zwei „Passwort vergessen“-Anfragen hat GoTrue ohne `user_recovery_requested` in 13 ms beantwortet = zur eingegebenen Adresse gibt es kein Konto (vermutlich gmail.com statt googlemail.com). Supabase meldet das absichtlich nicht. Kein SMTP-Fehler. Ihre Sitzung lief am 03.12. noch.
- [x] Fix `/auth/confirm`: scheitert das Einlösen, der Browser ist aber schon angemeldet, geht es zum Ziel (`/reset-password`) statt auf „Link ungültig“.
- [x] Fix `/auth/accept`: Formular schickt nur einmal ab (`accept-form.tsx`).
- [x] „Passwort vergessen“: Erfolgsmeldung nennt die eingegebene Adresse, Hinweis Spam/Schreibweise (gmail/googlemail), Knopf „Andere Adresse eingeben“. E2E `auth-confirm.spec.ts` angepasst + Fall „Link zweimal geöffnet“.
- [ ] Trainerin: angemeldet `https://www.class-y.de/reset-password` öffnen oder „Passwort vergessen“ mit genau der Einladungsadresse (Jennifer gibt Bescheid).

## Domain-Umzug class-y.de → Hetzner (2026-12-02)

- [x] DNS bei IONOS: `@` und `www` mit `A 178.105.169.27` und `AAAA 2a01:4f8:1c19:5d10::1`, geprüft gegen alle vier IONOS-Nameserver, 1.1.1.1 und 8.8.8.8. Mail-DNS unverändert (`MX mx00/mx01.ionos.de`, SPF `include:_spf-eu.ionos.com`).
- [x] Caddy auf Hetzner: `class-y.de` antwortet mit `308` auf `https://www.class-y.de{uri}`, `www.class-y.de` liefert die App (`via: 1.1 Caddy`, `/api/health` mit `supabase: ok`). Let's-Encrypt-Zertifikate (YE1) für beide Namen gültig bis 02.03.2027.
- [x] Deploy `46903557126` grün. Er hat das Image `34f6d53` gebaut, weil ihn die grüne CI von `34f6d53` ausgelöst hat; in der Laufliste steht nur der damalige main-Kopf `e067c61`.
- [x] CI `46904008277` für `a0744b2` grün. Der Fix für pgTAP `billing_notifications` Test 17 ist damit bestätigt; die CI von `e067c61` war rot.
- [x] Deploy `46906696260` grün: Image `a0744b2f36f0` läuft auf Hetzner, `/api/health` antwortet ok.
- Gating in `deploy.yml` geprüft: Der Build-Job läuft nur bei `workflow_run.conclusion == 'success'` und `AUTO_DEPLOY_ENABLED == 'true'` und checkt `workflow_run.head_sha` aus. Für `e067c61` wurde also nichts deployt (der Verdacht „Deploy trotz roter CI“ hat sich nicht bestätigt).
- Hinweis: Lokale macOS-DNS-Caches können `www` noch eine Weile auf Vercel (`216.198.79.65`) auflösen. Das verschwindet mit dem Ablauf der TTL.
- [x] 03.12.: `preview.class-y.de`-Block aus `deploy/Caddyfile` entfernt (Freigabe Jennifer). Supabase-Redirect-URLs enthielten `preview` nie (nur localhost, www, apex). Healthchecks in CI/Deploy prüfen `127.0.0.1:3000`, nicht `preview`.
- [x] 03.12. Vercel: keine Production-Logs in 12 h; Domains `class-y.de` + `www` aus dem Vercel-Projekt entfernt, Git-Verbindung getrennt. Das Projekt selbst existiert noch und kann später gelöscht werden.
- [x] 03.12. IONOS: automatische Weiterleitung des class-y.de-Postfachs an Jennifers Gmail (mit Kopie im Postfach) aktiv.
- [ ] DNS-Eintrag `preview` bei IONOS löschen.
- [x] 03.12. Vercel-Reste im Repo aufgeräumt: Fallback `APP_URL` → `https://www.class-y.de` in `invite-trainer`, `send-billing-notifications` und `02_trainer_einladen.mjs`; `output: "standalone"` direkt in `next.config.ts`; `docs/backup-restore.md`, `docs/legal/dpa-checkliste.md` und `deploy/README.md` auf Hetzner aktualisiert.

## Vertragsablage für Firmen: unterschriebene Kundenverträge (2026-12-02)

- Ziel: Unterschriebene Kundenverträge (PDF) in `Einstellungen › Firma` › Card „Dokumente“, Gruppe „Verträge“. Prototyp `design/prototypes/vertragsablage.html`.
- Entscheidungen Jennifer (02.12.): nur Plattform-Admins laden hoch; keine Mail an Firmen-Admins; Kurskoordination sieht keine Verträge; „Entfernen“ = ausblenden (Aufbewahrung), endgültig löschen nur in den ersten 24 h nach Upload (Claude-Empfehlung, Einwand von Jennifer offen).
- [x] Migration `20261202150000_company_contracts.sql`: Tabelle `company_contracts`, privater Bucket `company-contracts` (PDF, 10 MB, Pfad `<company_id>/<uuid>.pdf`), RLS (Firmen-Admins nur nicht ausgeblendete der eigenen Firma), RPCs `register_/update_company_contract`, `set_company_contract_hidden`, `delete_company_contract` (24 h), Protokoll-Einträge (area `contract`). pgTAP `company_contracts.test.sql` (24 Tests).
- [x] UI: `lib/companyContracts.ts`, `hooks/useCompanyContracts.ts`, `components/settings/company-contracts.tsx` (Gruppe, Ansicht-Drawer, Upload-/Bearbeiten-Drawer), `document-rows.tsx` (gemeinsame Zeilen), i18n `t.legal.contracts`. Ohne Migration bleibt die Gruppe für Firmen-Admins leer/unsichtbar.
- [x] Push `11d2774`, CI: company_contracts.test.sql grün (rot war nur billing_notifications Test 17 aus e067c61, anderer Thread).
- [x] Prod: Migration `20261202150000` von Jennifer am 02.12. 15:39 eingespielt (zusammen mit `20261202140000`). Offen: Verträge bene System / beneFit MS1 hochladen, sobald unterschrieben.

## Abrechnung: Mail nach „Jetzt freigeben“ & Firmen-Mailschalter (2026-12-02)

- Ziel: (1) Keine Mail „Neue Gutschrift/Neuer Tätigkeitsnachweis“, wenn der Beleg beim Versand schon freigegeben ist (z. B. per „Jetzt freigeben“). (2) Firmen-Schalter „Neue Belege an Trainer:innen“ und „Erinnerung am letzten Prüftag“ wieder in Einstellungen › Abrechnung › E-Mails (DB-Spalten `notify_document_ready`/`notify_review_reminder` gab es schon).
- **Regel (Jennifer, 02.12.): Keine Mail an Trainer:innen, wenn keine Aktion ansteht.** Die Variante „Neue Gutschrift (freigegeben)“ aus `8f67b82` ist wieder entfernt.
- Geprüfte Mail-Fälle: Neuer Beleg nur, wenn noch offen (Prüfen); Erinnerung nur, wenn noch offen; Storno bekommt keine Mail; korrigierte Gutschrift = neuer offener Beleg → Mail (Prüfen nötig); Korrekturwunsch-Mails an Admins (Aktion für Admins); Entschieden (Jennifer, 02.12.): Mail „Korrekturwunsch abgelehnt“ bleibt.
- [x] (2) Firmen-Schalter in den Einstellungen + E2E (`8f67b82`).
- [x] (1) Migration `20261202140000_billing_mail_after_approve.sql`: `document_ready` wird wie `review_reminder` als `obsolete` verworfen, wenn der Beleg nicht mehr `open` ist; Rückgabe-Spalten wie `20261201200000_trainer_mail_details`. Edge Function `send-billing-notifications` auf Stand vor `8f67b82` zurück. pgTAP: freigegebener Beleg → keine Mail. tsc/eslint/deno check grün.
- [x] Push + CI grün (`e067c61`, Test-Fix `a0744b2`).
- [x] Migration auf Prod 02.12. (Jennifer, `supabase db push`), Function unverändert, kein Deploy nötig (`git diff 8f67b82~1 HEAD -- supabase/functions/send-billing-notifications/` leer).

## Kundenverträge & Anlagen prüfen (2026-12-02)

- Ziel: Finale Verträge in `~/Downloads/` (`Dienstleistungsvertrag_{benesystem,benefit_ms1}` + `AVV_Anlage2_…`, DOCX/PDF vom 02.12. 12:34) auf Widersprüche, Namen, fehlende Anlagen und Abgleich mit App-Stand prüfen. Nur lesen, keine Änderungen an den Verträgen.
- [x] Gelesen + PDF = DOCX geprüft; alte beneFit-Verträge (`*_ebg.pdf`, `Anlage_Vorauszahlungen_benefit_fw.pdf`) per OCR gelesen.
- [x] Korrekturliste an Jennifer: `/mnt/project-files/vertraege-check/vertraege-check-2026-12-02.md` (Projektdateien). Kernpunkte: Altverträge laufen mit anderen GmbHs (beneFit erste Betriebsgesellschaft / Fitness & Wellness, als „Kümmele“) inkl. 25.000-€-Vorauszahlung → eigene Aufhebung nötig; AVV erst ab 01.01.2027 obwohl schon jetzt verarbeitet wird; Anlage 3/TOM nennen Hetzner + 2FA, beides noch offen.
- [x] Jennifer (02.12.): keine Änderungen, alle Punkte sind laut ihr geklärt (Hetzner-Umzug, Passwort 8, Hetzner-AVV inzwischen in HANDOFF erledigt). Abgeschlossen.

## Prototyp: Dokumente-Card „Rechtliches & Verträge“ schöner (2026-12-02)

- Ziel: Die neue Card unter `Einstellungen › Firma` (`components/settings/company-legal-card.tsx`) übersichtlicher
  gestalten: Rechtstexte, (später) unterschriebene Verträge und versionierte Nachträge mit Status, Fassung, Aktionen.
- Vorgehen: erst Prototyp `design/prototypes/dokumente-card.html` (+ Artifact), App-Änderung erst nach Jennifers OK.
- [x] Prototyp `design/prototypes/dokumente-card.html` gebaut (A gruppiert = Vorschlag, B eine Liste, C Blätter, „Heute“ zum Vergleich; Fälle, Rolle, Annahme-Panel), in README + HANDOFF eingetragen.
- [x] Jennifer (02.12.): Variante A, Name „Dokumente“. Sichtbarkeit bleibt nur Firmen- & Plattform-Admins (Tab „Firma“ fehlt für Kurskoordination, RLS `can_read_legal_documents`), annehmen nur Firmen-Admin.
- [x] Umgesetzt: `company-legal-card.tsx` (Hinweis „x Nachtrag zu prüfen“ oben, Gruppen Rechtstexte/Nachträge, bündige Spalten Status + PDF, abgelöste Fassungen eingeklappt), Status „Offen“ → „Zu prüfen“, PDF-Knopf öffnet Rechtstext mit `?print=1` (Druckdialog, `legal-print-button.tsx`). tsc/eslint grün.
- [ ] Gruppe „Verträge“ (unterschriebene PDFs, privater Bucket) kommt erst mit der Vertragsablage ab Januar.
- [x] Gepusht als `d327173`, CI grün, live auf class-y.de (Vercel-Auto-Deploy, geprüft 02.12.).

## Vorschau-/Auge-Icon durch PDF-Dokument-Icon ersetzen (2026-12-02)

- Ziel: Bei allen Dokument-/PDF-Vorschauen (Knopf „Ansehen“ neben „PDF“ bei Gutschriften, Belegen,
  class-y-Rechnungen, Beleg-Vorschau in Einstellungen) lucide `Eye` → `FileText` (wie schon für PDFs im Projekt).
- Ausnahmen (bleiben `Eye`/`EyeOff`): Passwort-anzeigen (`components/ui/password-input.tsx`), „Als Person
  ansehen“ (`components/app-shell/view-as-bar.tsx`), Vertretungen aus-/einblenden (`app/(trainer)/courses/page.tsx`,
  `components/overview/trainer-home-mobile.tsx`), Kursplan „Vorschau & veröffentlichen“ (`components/course-plan-editor.tsx`).
- [x] Icons ersetzt (Gutschriften/Belege 2×, Abrechnungs-Export, class-y-Rechnungen, Beleg-Vorschau Einstellungen, `PreviewFrame`), tsc/eslint grün. E2E selektiert per `data-testid="pdf-preview"`, keine Anpassung nötig.
- [x] Commit `bfa6d28` gepusht.
- [ ] CI grün (war schon seit `06b9b28` rot, siehe nächster Punkt).
- Rote CI (pgTAP `legal_document_versions.test.sql`: „permission denied for function effective_user_id“):
  RLS-Policies in `20261202010000_legal_document_versions.sql` riefen `effective_user_id()` und
  `acts_as_platform_admin()` direkt als `authenticated` auf, beide sind bewusst gesperrt. Fix direkt in der
  Migration (nicht auf Prod, per `supabase migration list --linked` geprüft): neue security-definer-Funktion
  `can_read_legal_documents(uuid)` (nur `authenticated`), beide Lese-Policies nutzen sie. Laut `supabase migration list --linked` (02.12. 13:45) auf Prod eingespielt (durch anderen Thread).
  Danach Test 18 (fremder Admin nimmt fremden Nachtrag an) angepasst: Die Policy versteckt den Nachtrag jetzt korrekt,
  der Test holt die Dokument-ID deshalb vor dem Login (`4e3bb5a` + Folge-Commit).
  pgTAP damit grün (Lauf 46808790432). Letzter roter E2E-Test `help.spec.ts`: Die Bestätigung „… entfernen? Ja“ der
  Support-Empfänger lief in der 3-Spalten-Ansicht unter die neue Karte „Rechtliches & Verträge“. Zeile bricht jetzt um.

## E-Rechnungen nach ZUGFeRD 2.3 / EN 16931 (2026-12-01)

- Ziel: Alle Freelancer-Gutschriften (`credit_note`, TypeCode `389`) und Stornogutschriften (`cancellation`, TypeCode `261`) als valide ZUGFeRD-2.3-/EN-16931-Hybrid-PDFs (**PDF/A-3b** mit eingebetteter `factur-x.xml`) deterministisch aus `billing_documents.snapshot` erzeugen — inkl. aller firmenkonfigurierbaren Abrechnungs-Bausteine (Abzug als `BG-20`, Provision, Kurskoordination, Summenzeile, Nachmeldungen, 45-Min-Rundung, alle Vergütungsmodelle, Kleinunternehmer `E` vs. 19 % `S`).
- Entscheidungen (jd, 01.12.2026):
  - Eigene `class-y`-Rechnungen (`platform_invoices`, `380`/`381`) aktuell nicht nötig (§ 34a UStDV Kleinunternehmerin) → auf die To-Do-Liste in `HANDOFF.md` gesetzt.
  - Abzug/Verwaltungspauschale (`extras.deduction`) als `BG-20` Document-Level Allowance (exakt analog zur bestehenden Netto-Minderung in `billing_compute`).
  - Kein separater XML-Download-Button in der UI; hybrides ZUGFeRD-PDF genügt + dezenter Hinweis.
- [x] Migration `20261202001000_billing_snapshot_einvoice_fields.sql` (`issuer.invoice_email`, `recipient.email` im Snapshot) + pgTAP `billing_snapshot_einvoice.test.sql` (und `billing_issuer_legal_details.test.sql` angepasst).
- [x] PDF/A-3b-Engine (`lib/pdfA3.ts`, `lib/pdfAssets.ts`) mit `pdf-lib`, `@pdf-lib/fontkit`, Liberation Sans (eingebettet, deterministische Subset-Tags) & sRGB-ICC-v2-Profil (`public/pdf/srgb.icc`, CC0), unkomprimiertes XMP (`pdfaid` 3/B + `fx:` EN 16931), `/AF`-Einbettung (`factur-x.xml`, `/AFRelationship /Alternative`, `text/xml`), deterministische Trailer-`/ID` und Zeitstempel.
- [x] ZUGFeRD-2.3-XML-Generator (`lib/zugferdXml.ts`) für EN 16931 (`389`/`261`, positive XML-Beträge bei Storno + `BG-3`, Rollen Seller=Trainer / Buyer=Company, `BG-20` Abzug, alle Abrechnungs-Bausteine inkl. Provision, Kurskoordination, Summenzeile, Nachmeldungen, Monatspauschale, 0-€-Netto, Alt-Snapshots).
- [x] Integration in `lib/creditNotePdf.ts` (Tätigkeitsnachweise/Entwürfe als PDF/A-3b ohne XML), Aufrufer (`components/billing/billing-pdf.ts`) & dezente UI-Hinweise (`PdfViewerDialog`-Badge „E-Rechnung · ZUGFeRD 2.3“, Hinweis bei „E-Mail für Rechnungen“, i18n de/en).
- [x] Automatisierte Validierung (`scripts/validate-zugferd.mjs` / `npm run validate:zugferd`: 12/12 Prüffälle inkl. Determinismus & `pdf.js`-Check grün), CI-Job `zugferd-validation` mit Mustangproject CLI 2.26.0 (PDF/A-3b + EN 16931 Schematron) in `.github/workflows/ci.yml` & Playwright-E2E-Prüfung in `e2e/credit-notes.spec.ts`. `tsc --noEmit` & `eslint` lokal grün.
- [x] Commit `4d0f54b` gepusht & CI #46775411354 ausgewertet: PDF/A-3b (veraPDF) 10/10 konform, pgTAP & `e2e/credit-notes.spec.ts` & Docker Build grün (einziger roter Test war `e2e/help.spec.ts` wegen `company-legal-card` aus Commit `a1e21c5`). Zwei Mustang-Funde behoben (`BR-CO-26` Seller-ID-Fallback für Alt-Snapshots/Kleinunternehmer ohne `supplier_number`/`vat_id`, sowie Leistungsdatum `period_to` in `ApplicableHeaderTradeDelivery` gegen Warnung `PEPPOL-EN16931-R008`) und CI-Check verschärft.
- [x] Zweitprüfung über unabhängigen Online-Validator **portinvoice.com** (Mustang 2.26.0 + Valitool 3.26.7) für alle 5 Kern-Muster (`01` 19 % + Logo, `02` Kleinunternehmer, `03` Abzug + Provision + Koordination, `05` Storno `261`, `10` Alt-Snapshot): **5/5 FULLY_VALID**, 0 Fehler, 0 Warnungen bei allen Belegen mit Firmen-Pflichtangaben.
- [x] Fix-Commit `08fb122` gepusht & Migration `20261202001000_billing_snapshot_einvoice_fields.sql` am 02.12. per `supabase db push --linked` erfolgreich auf Prod eingespielt.

## Rote CI auf main reparieren (2026-12-01)

- Ziel: CI seit `5aa670e` rot (Lauf #147 auf `27a2206`: 7 E2E-Tests rot). Ursache: `studio-admin` „Als Firmen-Admin
  ansehen“ fand den Tooltip am Knopf „Neues Studio“ nicht mehr (Knopf ist in der kompakten Studio-Liste `outline`,
  zählte nicht als gesperrt). Die Ansicht blieb serverseitig aktiv, deshalb liefen danach alle Tests des Plattform-Admins
  im Nur-lesen-Modus und scheiterten an „E-Mail-Adresse der Person“ / „Buchhaltung“ (Folgefehler, kein Dialog-Problem).
  `billing-blocks`: „Gespeichert.“ traf auch „… noch nicht gespeichert“.
- [x] `data-ro-block` am Knopf „Neues Studio“ (CSS + `read-only-hint.tsx`), `studio-admin`/`view-as-person` beenden die
  Ansicht im `finally`, `billing-blocks` prüft „Gespeichert.“ exakt. eslint grün.
- [ ] Push, CI grün.
- [ ] Migration `20261201230000` (Plattform-Rechnungen) auf Prod – Jennifer hat am 01.12. freigegeben (Dry-Run zuerst).

## Einstellungen › Speicherverhalten vereinheitlichen (2026-12-01)

- Ziel: Einheitliches Speicherverhalten in den Company-Admin-Einstellungen (`/settings`): Rechte der Kurskoordination direkt speichern, Verlassen-Warnung für alle Firmendaten-Kacheln & Tab-Wechsel, vorübergehendes Auto-Save-Häkchen.
- [x] `StudioAdminPermissionsCard` speichert Änderungen sofort mit optimistischem Update und `✓`-Feedback (ohne Speichern-Button); `useStudioAdminPermissions` / `useCourseSettings` aktualisieren Query-Cache direkt (`setQueryData`).
- [x] `useUnsavedChangesWarning` fängt zusätzlich `[data-unsaved-guard]` (Einstellungs-Tabs) ab; `CompanyBentoSection` schützt alle 4 Kacheln inkl. Wechsel zwischen Kacheln; Hinweis in `i18n/{de,en}-invoices.ts` allgemein formuliert.
- [x] `useTransientSaveState`: `✓`-Badge in Kurskoordination, Kurserfassung und Abrechnung blendet sich nach 3 s automatisch wieder aus.
- [x] E2E `e2e/settings-save.spec.ts` ergänzt; `typecheck` & `eslint` grün.
- [ ] Commit, Push & CI prüfen.

## Nummernkreise, Ausstellungsdatum, Plattform-Rechnungen: Prototypen (2026-12-01, wartet auf Jennifer)

- Ziel: Firmen können ihre Nummernkreise selbst zusammenstellen/-klicken (Standard `G-{YYYY}-{MM}` + fortlaufende Nummer).
- Anforderungen:
  - Eigene Nummer/Variante für **Kurskoordinatoren**, wenn diese abgerechnet werden.
  - Eigene Nummer/Variante für **Belege für Angestellte**, wenn aktiviert.
  - Bausteine: Jahr, Monat, fortlaufende Nummer, eigene Kürzel sowie eigene Varianten für Koordination/Belege (wenn vorhanden).
  - Live-Prüfung, ob das zusammengestellte Schema gültig bzw. fortlaufend ist.
- [x] Neuer Prototyp `design/prototypes/nummernkreise-v2.html` (01.12.): auf jds Wunsch maximal kompakt: je Belegart ein Textfeld mit Platzhaltern ({YYYY}, {MM}, {KÜRZEL}, {NR:4}, {ABRNR}, {NUMMER} nur Storno), darunter Beispiel aus aktuellem Input bzw. Fehlermeldung.
- [x] Begleitend: `ausstellungsdatum.html` (Einstellungen › Abrechnung) und `plattform-rechnungen.html` (Plattform-Rechnungsnummer, Rechnungsdatum, globale Freigrenze).
- [x] 01.12. abends nach jds Feedback alle drei maximal kompakt: Platzhalter `{YYYY} {YY} {MM} {FK} {NR:4} {ABRNR}`, für Storno/Korrektur `{NUMMER} {N} {N:2} {V}`; Ausstellungsdatum nur Pills (gilt auch für Stornos/Korrekturen); Plattform: Vorlagen-Felder + Kürzel-Doppelt-Prüfung.
- Vorschläge (warten auf jd): neue Firmen `G-{YYYY}-{MM}-{NR:4}`, `GK-…`, `TN-…`, Storno `{NUMMER}-S{N}`, Korrektur `{NUMMER}-{N:2}`; class-y ab 1.1.2027 `CY-{FK}-{YYYY}-{MM}` mit denselben Storno/Korrektur-Regeln (Backend `20261201230000` hat noch `CY-{YYYY}-{MM}-{KÜRZEL}` → bei Umsetzung anpassen); Ausstellungsdatum Standard 1. des Folgemonats.
- [x] 01.12. 21:57 von Jennifer freigegeben („ok umsetzen“).
- [x] Migration `20261201235900_number_templates_issue_date.sql`: Platzhalter-Funktionen `number_template_render`/`number_template_problem`; `company_billing_settings.number_tpl_*` + `issue_date_mode` (Standard neue Firmen s. o., Altsystem-Firmen auf `G-{FK}-…-{ABRNR}`, `{NUMMER}-S`, `{NUMMER}-{V}` umgestellt, `{FK}` = `companies.studio_code`, bei fehlendem Kürzel aus `number_prefix` übernommen); Trigger `billing_documents_number_scheme` vergibt Nummer + Ausstellungsdatum für alle Belege ohne explizite Nummer (Zähler `billing_number_counters`); `billing_issue_internal` übergibt keine Vorab-Nummer mehr. Plattform: `platform_invoice_issuer.number_template/cancellation_template/correction_template/issue_date_mode/freelancer_min_net`, `company_platform_pricing.freelancer_min_net` nullable (null = Standard, 50 € → null), Nummern `CY-{FK}-{YYYY}-{MM}`, Storno/Korrektur an der Originalnummer.
- [x] UI: `components/number-template-editor.tsx` (gemeinsam), `components/settings/number-templates-card.tsx`, Ausstellungsdatum-Pills in `billing-settings-section.tsx` (alte Kürzel/Schema-Zeile entfernt), `components/platform-invoices/invoice-numbers-card.tsx` in Plattform › Einstellungen, Freigrenze je Firma leer = Standard (`pricing-card.tsx`). pgTAP `billing_number_scheme.test.sql` neu, `credit_notes`/`platform_invoices` angepasst; E2E `billing-settings.spec.ts` angepasst. tsc + eslint lokal grün, pgTAP/E2E nur in CI.
- [x] Commit/Push, CI prüfen (`6a21ef2`, pgTAP-Fix `565c0a6`, CI grün).
- [x] Prod: `supabase db push --linked` am 01.12. mit OK von Jennifer ausgeführt (`20261201230000` war bereits auf Prod, `20261201235900` eingespielt). Altsystem-Vorlagen (`G-{FK}-{YYYY}-{MM}-{ABRNR}`, `-K`, `B-…`, `{NUMMER}-S`, `{NUMMER}-{V}`, `issue_date_mode = first`) für bene System (`BFCN`) & beneFit MS1 (`BFMS`), Standard-Vorlagen für TEST sowie Plattform-Vorlagen (`CY-{FK}-{YYYY}-{MM}`, Freigrenze `50,00 €`) in Prod verifiziert.
- [x] Nach Freigabe des Prototyps in Einstellungen › Abrechnung & DB umsetzen.

## Datenkorrektur beneFit Münster 10.11./17.11. (2026-12-01)

- Ziel: Kursmeldungen an die Angaben der Studioleitung angleichen (10.11. 9/10 Uhr Trainerin A, 17.11. 9/10 Uhr Trainerin B 15/6 TN).
- Erledigt in Prod (nur Daten, kein Code): Zwei Meldungen von Trainerin A (14/2 TN) vom 17.11. auf den 10.11. verschoben; die Meldungen von Trainerin B vom 17.11. wieder auf „gegeben“; alle vier Prüfungen bestätigt. Ausgefallene Kurse einer dritten Trainerin am 10.11. unverändert.
- GS-2026-00007 (Trainerin B) auf jd-Entscheid unter gleicher Nummer neu berechnet (87,50 → 147,50 €, noch nicht zugestellt): Guard billing_documents_guard einmalig in einer Transaktion aus- und wieder eingeschaltet, Eintrag im audit_log (action correct_in_place).
- [x] Tätigkeitsnachweis von Trainerin A sauber als Version 1 neu erstellt (60,00 €, 10.11. 09:00/10:00, statt Korrektur v2); 0 offene Korrekturen in beneFit MS1.
- [x] Legacy-Nummernkreis (`monthly`) auf Prod aktiviert (`BFCN` für bene System, `BFMS` für beneFit MS1) und alle 39 November-Belege atomar neu erzeugt (1:1 geprüfte Summen, 0 Mails eingereiht, jetzt alle 25 bene-System-Gutschriften ebenfalls mit Pflichtangaben-Fuß, alle 6 beneFit-Nachweise mit `B-BFMS-2026-11-…`).
- [x] TEST-Firma Testdaten vom 01.12. aufgeräumt (GS-2026-00002/00003 gelöscht, Zähler auf 1, confirmed_at der Testperson zurückgesetzt, Testkonto von jd entfernt).

## Trainer-Info-Mail über IONOS (2026-12-01)

- Ziel: Jennifers finale Info-Mail („Gutschriften kommen ab jetzt über class-y“) aus ihrem IONOS-Webmail an alle
  Trainer:innen mit Belegen/Gutschriften für November 2026 (alle Firmen, ohne TEST-Firma/Testkonten) schicken.
  Nur BCC oder einzeln, nie offen in An/CC. Absender bevorzugt die gsystem-Adresse. Senden erst nach ihrem „senden“.
- Abfrage (nur lesend): /mnt/project-files/trainer-info-mail/empfaenger_november.sql (Projektdateien).
- [x] Empfängerliste aus Prod: 38 Personen (32 Gutschrift, 6 Tätigkeitsnachweis; bene System + beneFit MS1),
  Liste in /mnt/project-files/trainer-info-mail/empfaenger_november.csv
- [x] IONOS: einziger Absender gutschriften@class-y.de (keine gsystem-Adresse), Name wird nicht angezeigt. Liste gezeigt, wartet auf „senden“
- [x] 01.12. abends: 25 Freigaben der Kurskoordination (bene System, 19:04–19:13) geprüft; auf jds Ja 24 zurück auf `open` (seine eigene bleibt freigegeben, Audit-Log `reopen`). Die Kurskoordination bekommt keine Mails, IONOS-Liste jetzt 37 (`empfaenger_november_final.csv`).
- [x] Auth-Mail-Limit 30 → 60/h (Resend Free: 100/Tag reicht). Testlauf mit einer Trainerin (Einladung 22:16, Gutschrift-Mail 22:20) zugestellt, dann 36 Einladungen über Dashboard (01.12. ~22:35) und 37 `document_ready`-Zeilen eingereiht (review_due 04.12. unverändert). `02_trainer_einladen.mjs` zählt bei `--month` jetzt auch Tätigkeitsnachweise.
- [x] Mail-Layout: Firmenlogo rechtsbündig (`_shared/mail-layout.ts`, Commit `868977d`) – `send-billing-notifications` (v17, `verify_jwt=false`) und `invite-trainer` (v10, `verify_jwt=true`) am 01.12. 23:29 auf Prod deployt.
- [x] IONOS-Ankündigung gesammelt an 37 (BCC, ohne Kurskoordination) am 01.12. um 23:25 von jd über `gutschriften@class-y.de` gesendet.

## Trainer › Start am Handy (2026-12-01)

- Ziel: Prototyp `design/prototypes/trainer-start-mobil.html` (Artifact https://claude.ai/artifact/BRFXq1D3beSWPd1b45GVJf,
  Leiste B mit Avatar, von Jennifer freigegeben 01.12.) umsetzen. Neuer Tab „Start“ (/home) am Handy mit nächstem
  Kurs, „Zu erledigen“ (inkl. fehlende Stammdaten mit „Ergänzen“), Woche als Streifen, Vertretungen, Abrechnung.
- Leiste: Start | Kurse | + | Plan | Abrechnung. Profil hinter dem Avatar oben rechts (alle Trainer-Seiten am Handy),
  Zähler für offene Vereinbarungen. Handy startet auf /home statt /courses. Desktop-Übersicht bleibt wie sie ist.
- [x] Datenlogik in `hooks/useTrainerHome.ts` (Desktop und Handy gemeinsam), mobile Ansicht
  `components/overview/trainer-home-mobile.tsx` (unter 768 px statt der Spalten). Sheets: nächster Kurs,
  Gutschrift/Nachweis prüfen (Freigeben, Korrektur anfordern über `CommentDrawer`), Vereinbarung und
  „Ergänzen“ über `ContractAcceptanceDrawer`. Vertretung anfragen bleibt in Meine Kurse.
- [x] `trainer-bottom-bar.tsx`, `profile-avatar-link.tsx` (Kopfzeile), `app/page.tsx` (Handy → /home), Texte
  `t.trainerHome.navStart` / `t.trainerHome.mobile` (de/en), E2E `trainer-mobile`, `sidebar-sections`. tsc/eslint grün.
- [x] Push, CI (`ec8346a` auf `origin/main`). Nicht im Browser geprüft (kein lokales Supabase).

## Abrechnung › Badge mit offenen Belegen in der Sidebar (2026-12-01)

- Ziel: Zähler (amber) am Menüpunkt „Abrechnung“: Belege, die in der gewählten Firma zu erstellen oder
  zu prüfen sind. Prototyp `design/prototypes/abrechnung-badge.html` (Artifact
  https://claude.ai/artifact/TUtBYZyTXi2Lj7dwTBBES5), Zählregel von Jennifer freigegeben (01.12.).
- Entscheidungen: laufender Monat zählt nicht; fehlende Stammdaten zählen nicht (stehen an „Personal“);
  Korrekturwunsch + geänderte Kurse zählt einmal; automatische Erstellung: neue Belege des Vormonats erst
  ab Stichtag; Tätigkeitsnachweise nur wenn eingeschaltet; Buchhaltung/Koordination ohne Recht: kein Zähler.
- [x] Migration `20261201220000_billing_pending_count.sql` (RPC `get_billing_pending_count`, letzte 12
  abgeschlossene Monate über `billing_preview_rows`), pgTAP `billing_pending_count.test.sql`.
- [x] Sidebar (`useAdminNavItems`): Zähler + Tooltip mit Aufschlüsselung, Hook `useBillingPendingCount`
  (Query-Key unter `billing-preview`, wird nach Erstellen/Freigeben mit aktualisiert). tsc/eslint grün.
- [x] Commit, Push, CI (`9c847e8`, Test-Fix `6d8df46`) und Migration `20261201220000` auf Prod eingespielt.

## Pflichtangaben bene System prüfen (2026-12-01)

- [x] Legacy-Daten (Downloads, G-System) abgeglichen: neueste Belege vom 01.12.2026 (Gutschriften
  November 2026) zeigen dieselben Werte wie `scripts/ops/20261201_firmen_pflichtangaben.sql`.
- [x] Jennifer bestätigt (01.12.2026): Die Angaben auf den neuen Belegen bzw. in den Templates stimmen.
- [x] `scripts/ops/20261201_firmen_pflichtangaben.sql` auf Prod ausgeführt (bene System komplett eingetragen).
- Offen: beneFit MS1 hat in den Legacy-Daten nur USt-IdNr. und Steuernummer (Werte nur in Prod, nicht im Repo);
  Amtsgericht, HRB und Geschäftsführung fehlen. Die alte CSV nennt noch das Einzelunternehmen
  „Inh. …“ (Einzelunternehmen).

## Kurse › „Kurs eintragen“ mit Kursplan-Terminen (2026-12-01)

- Ziel: Prototyp `design/prototypes/kurs-eintragen-plan.html` (von Jennifer freigegeben) umsetzen. Im Drawer
  „Kurs für Trainer:in eintragen“ neuer Schritt „Welcher Kurs?“: Termine des Kursplans am gewählten Tag
  (Erfasst/Überfällig/Vertretung) oder „Zusatzkurs“. Vertretung und Nachmeldung erkennt der Dialog selbst.
- [x] Migration `20261201210000_admin_log_plan_course.sql`: `resolve_overdue_course` erlaubt Nachmeldungen
  (vor Vertragsbeginn, Monat vorbei → `billing_month`), neue RPC `get_course_entry_contract_info` für den Hinweis.
- [x] `components/admin-log-course-drawer.tsx` umgebaut (Plan-Termine über `get_company_monitoring` des Tags,
  Eintragen per `resolve_overdue_course`, Zusatzkurs per `log_course_for_trainer`; ohne Plan-Termine ist
  „Zusatzkurs“ vorgewählt), Texte de/en, E2E `admin-log-course.spec.ts`, pgTAP `admin_log_plan_course.test.sql`.
  tsc/eslint grün; pgTAP/E2E nur in CI (kein lokales Supabase). „Erledigen“ in der Kursliste bleibt.
- [x] Gepusht (34c35fd, CI-Fix 4c6028d), Migration am 01.12. 17:06 auf Prod eingespielt. Offen: Dialog im Browser prüfen.

## Personal › Person als Seitenpanel (2026-12-01)

- [x] Neues Personen-Panel (`components/person-panel.tsx`, Prototyp `design/prototypes/person-detail.html`,
  Variante „Panel zweispaltig“): Kopf mit Rollen, Konditionen, Abrechnungsnummer und Bestätigungs-Tag;
  offene Punkte mit Aktion (Freigeben, Antrag, Bestätigen); Rolle und Rechte, Vereinbarung und
  Stammdaten je mit eigenem Bearbeiten; Rückfrage mit Auswirkungen beim Speichern; Datenauskunft und
  Konto löschen in der Fußzeile. Alte `team-member-panel.tsx`/`contract-billing-options.tsx` entfernt.
- [x] Migration `20261201004000_member_master_data_admin.sql`: Firmen-Admins lesen/pflegen Stammdaten
  (gilt als bestätigt), pgTAP `member_master_data_admin.test.sql`.
- [x] Migration `20261201001000_billing_number_auto.sql`: Abrechnungsnummer wird
  automatisch fortlaufend je Firma vergeben (bestehende bleiben), pgTAP `billing_number_auto.test.sql`.
- [x] Migration `20261201004500_provision_company_rules_only.sql`: Spalte `contracts.provision_enabled`
  gelöscht, `billing_compute`, `get_billing_export`, `get_payroll` rechnen Provision nur nach den
  Firmenregeln (bei gültiger Vereinbarung am Kurstag); `get/set_contract_billing_options` ohne Provision.
  pgTAP `billing_blocks`, `bookkeepers`, `provision_employees`, `billing_settings_redesign` angepasst.
- [x] Einstellungen: Bereich Datenschutz entfernt, Firmenexport unter Firma.
- [ ] Vor `supabase db push --linked`: Dry Run `scripts/oneoff/dryrun_billing_number_provision.sql`
  (wen betrifft Provision/Nummern) und OK von Jennifer. CI (pgTAP/E2E) nach dem Push prüfen; lokal
  ohne Supabase nicht gelaufen.

## Abrechnungsnummer vereinheitlichen (2026-11-30)

- [x] Migration `20261130235000_single_billing_number.sql`: `contracts.personnel_number` entfernt
  (etwaige Werte nach `contracts.supplier_number` übernommen), `get_contract_billing_options`,
  `set_contract_billing_options` und `get_payroll` nutzen `contracts.supplier_number`.
- [x] UI, PDF und Lohnliste auf ein gemeinsames Feld „Abrechnungsnummer“ für alle Beschäftigungsarten
  umgestellt, pgTAP- und E2E-Tests angepasst.

## Lieferantennummern beneFit MS1 nachtragen (2026-11-30)

- Ziel: fehlende Lieferantennummern (Spalte `contracts.supplier_number`) der Münster-Freelancer auf Prod setzen.
- Stand: Nummern in der gsystem-Trainerliste Münster (Downloads, Spalte „Lieferant“) gefunden, Tabelle an jd. SQL liegt nur lokal (Scratchpad), Personendaten nicht im Repo.
- Offen: OK von jd, dann Vorschau-SELECT und UPDATE (nur leere Nummern) im SQL-Editor. Supabase-CLI-Abfrage auf Prod war für den Agenten gesperrt.

## Gutschriften und Belege

- [x] Pflichtangaben bene System im Gutschrift-Fuß auf Prod (01.12.); beneFit MS1: alte USt-IdNr. entfernt, Sitz optional (Fallback Ort).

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
- [x] Auf main, Migrationen auf Prod (geprüft 30.11. mit `supabase migration list --linked`: alle Migrationen auf Prod).
- Team Teach: beide immer voll nach eigenem Vertrag (Entscheidung Jennifer 2026-11-29, keine
  Option „zur Hälfte“).
- Offen/später: einmalige Kursspecials ohne Neuveröffentlichung, Liste „Vor dem Lauf“ in der
  Abrechnung, offene Specials prominenter in „Meine Kurse“.
## Abrechnung nur noch je Company

- [x] Branch `billing/per-company`: Einstellung „Gutschriften je Studio getrennt“ entfernt
  (Migration `20261129140000_billing_per_company.sql`, Spalte `split_by_studio` gelöscht),
  Belege immer je Person und Company, Studio-Admins mit Recht „Abrechnungen ausstellen“ erstellen
  company-weit. Gutschrift-PDF listet Kurse chronologisch mit Studio-Spalte statt Gruppen je Studio.
- [x] Auf main, Migration auf Prod (geprüft 30.11. mit `supabase migration list --linked`: alle Migrationen auf Prod).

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
- [x] Auf main, Migration auf Prod, Function `invite-platform-admin` deployt (geprüft 30.11. mit `supabase migration list --linked`: alle Migrationen auf Prod).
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

## Redesign Phase 2 (Branch `redesign/phase-2`, direkt auf main nach Freigabe jd 2026-11-29)

- [x] Migration `20261128170000_platform_company_overview.sql`: RPC `get_platform_company_overview()`
  (offene Freigaben, überfällige Kurse 14 Tage, letzte Aktivität, Studios, Trainer:innen je Company), nur
  Plattform-Admins, pgTAP `platform_company_overview.test.sql`. Spalten + Filter in der Plattform-Übersicht.
- [x] Mehrfachauswahl: Team (Angebote bestätigen, CSV-Export), Kurse (CSV-Export), Übersicht „Alle bestätigen“
  (Vertragsangebote + Kurstyp-Vorschläge), Trainer:in „Alle als gegeben“.
- [x] Kursplan bearbeiten: Markierungen neu/geändert/entfernt (`lib/planDiff.ts`), Konfliktprüfung (gleichzeitig in
  anderem Studio, doppelt, fehlende Studio-Freigabe), Vorschau-Drawer mit betroffenen Trainer:innen.
- [x] Einrichtungs-Checkliste auf der Übersicht (`components/setup-checklist.tsx`), ausblendbar.
- [x] Migrationen `20261128160000_company_team.sql`, `20261128170000_platform_company_overview.sql` auf Prod (geprüft 30.11. mit `supabase migration list --linked`: alle Migrationen auf Prod).
- Offen (braucht Backend, Phase 3): Erinnerungs-Mails aus der Mehrfachauswahl, Vertretung ausschreiben,
  Studio-Freigabe als Sammelaktion.

## Redesign Phase 3 (Branch `redesign/phase-3`, nicht auf main)

- [x] Offene Vertretungen: Migration `20261129100000_open_substitutions.sql` (is_open, open_substitution,
  take_open_substitution mit Zeilensperre, get_open_substitutions, get_company_open_substitutions), pgTAP 13.
  UI: „An alle ausschreiben“, Panel „Offene Vertretungen“ mit Übernehmen, Übersicht-Aufgabe für Admins.
- [x] Änderungsverlauf: Migration `20261129110000_audit_log.sql` (audit_log, Trigger, get_audit_log,
  pg_cron „audit-log-purge“ 24 Monate), pgTAP 10. Einstellungen › Verlauf mit Filter und CSV.
  Seitenweise (Migration `20261201000000_audit_log_paging.sql`): je 50 Einträge mit „Ältere laden“
  (Cursor), Filter nach Bereich, Person, Zeitraum und Suche serverseitig, CSV mit allen Treffern.
- [x] „Als Company-Admin ansehen“: Migration `20261129120000_platform_view_as.sql` (max. 2 Std., Schreibsperre
  per Trigger, Einträge im Verlauf), pgTAP 9, E2E.
- [x] Push nach Kursende: Migration `20261129130000_course_end_push.sql` (push_subscriptions, profiles.push_course_end,
  course_push_log, get_due_course_pushes, pg_cron „course-end-push“ alle 5 Min. über Vault + pg_net), pgTAP 10,
  Edge Function `course-end-push` (web-push), Service Worker mit Aktionen Gegeben/Ausgefallen → `/courses/confirm`,
  Schalter im Profil.
- [ ] Jennifer, für Push: VAPID-Schlüssel erzeugen (`npx web-push generate-vapid-keys`), Secrets der Function setzen
  (`supabase secrets set VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… VAPID_SUBJECT=mailto:… COURSE_PUSH_SECRET=…`),
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY` in Vercel, Vault-Secrets `course_push_url`
  (https://<projekt>.supabase.co/functions/v1/course-end-push) und `course_push_secret`,
  `supabase functions deploy course-end-push` (Function ist deployt; ob VAPID- und Vault-Secrets
  gesetzt sind, ist nicht geprüft).
- [x] Die vier Phase-3-Migrationen sind auf Prod (geprüft 30.11. mit `supabase migration list --linked`: alle Migrationen auf Prod).

## Abrechnungs-Bausteine (Branch `feature/billing-blocks`, Redesign Phase 4)

- [x] Migrationen `20261129160000_billing_blocks.sql` (Abzugszeile, Rundung, Provision, Kurskoordination,
  Gutschrift-Form, Überweisung/bezahlt, Lohnliste) und `20261129161000_legacy_credit_note_consent.sql`
  (übernommene Zustimmung zum Gutschriftverfahren), pgTAP `billing_blocks` und `legacy_consent` grün.
- [x] Auf main, Migrationen auf Prod (geprüft 30.11. mit `supabase migration list --linked`: alle Migrationen auf Prod).
- Nacharbeit beim Merge mit `feature/bookkeeper-role`: `billing_can_read_payments()` auf
  `can_read_company_billing()` umstellen (erledigt in `feature/bookkeeper-role`).

## Rolle „Buchhaltung“ (Branch `feature/bookkeeper-role`, Worktree `../class-y-bookkeeping`)

- [x] Migration `20261129190000_company_bookkeepers` + pgTAP `bookkeepers.test.sql`:
  `company_bookkeepers`, `is_company_bookkeeper`, `can_read_company_billing`,
  `add/remove/get_company_bookkeepers`; Lesepfade (Belegliste, Beleg-PDF, Monats-Export,
  Rollen-Kontext, Team) lassen die Buchhaltung zu. Keine Schreibrechte.
- [x] Edge Function `invite-bookkeeper`: Standard OHNE Mail (Einladungslink per `generateLink`),
  Mail nur mit `send_email: true`; Aktion „Einladungslink neu erzeugen“.
- [x] UI: Sidebar nur „Abrechnung“ (Flag `bookkeeper` pro Nav-Eintrag, Pfade in
  `lib/billingAccess.ts` → `BOOKKEEPER_PATHS`), Abrechnung nur lesend, Team › Buchhaltung.
- [x] E2E `e2e/bookkeeper.spec.ts` (lokal grün).
- [x] Aufgebaut auf `feature/billing-blocks`: `billing_can_read_payments()` nutzt
  `can_read_company_billing()`, neue RPC `get_billing_payment_settings` (Auftraggeberkonto,
  Rundung) statt direktem Lesen von `company_billing_rules`; Überweisung/Lohnliste für die
  Buchhaltung nur mit Downloads (ohne „als bezahlt markieren“).
- [x] Beides auf main, Migrationen auf Prod, Function `invite-bookkeeper` deployt (geprüft 30.11. mit `supabase migration list --linked`: alle Migrationen auf Prod).
- Offen beim Zusammenführen: Plattform-Rechnungen (`feature/company-invoices`) für die
  Buchhaltung freischalten (`can_read_platform_invoices`, `/invoices` mit `bookkeeper: true`,
  `BOOKKEEPER_PATHS`).

## Team Teach im Kursplan

- [x] Branch `feature/kursplan-team-teach`: Migration `20261129233000_course_plan_team_teach.sql`,
  pgTAP `course_plan_team_teach.test.sql` (geschrieben, lokal nicht ausgeführt: kein Docker).
  - `course_plan_slots.team_teach_trainer_id` (optional, nur mit erster Trainer:in, nur wenn
    „Team Teach erlauben“ an ist). Kursplan-Editor: Feld „Team Teach mit“. Stundenpläne zeigen
    „Trainerin + Trainer“, beide sehen den Slot als eigenen.
  - Abgleich: beide Personen gelten als eingeplant (keine Vertretung, kein Prüfgrund
    „Andere Trainer:in“; bestätigtes Team Teach zwischen den beiden kein Prüfgrund „Team Teach“).
    Eine dritte Person bleibt Vertretung. Überfällig nur, solange niemand eingetragen hat.
  - Nur eine:r trägt ein: Kurs gilt als gegeben; die andere Person wird erst mit eigenem Eintrag
    oder bestätigter Team-Teach-Anfrage vergütet (wie bisher). Beim Eintragen ist die Partner:in
    aus dem Plan als „Team Teach mit“ vorausgewählt.
  - Abrechnung: Partner:in des Slots bzw. bestätigtes Team Teach ist „gegeben“, nicht „Vertretung“.
  - Kurs-Ende-Push auch an die zweite Trainer:in.
  - Nachimport benesystem: `scripts/oneoff/benesystem_team_teach_sonntag.sql`.
- [x] Auf main, Migration auf Prod (geprüft 30.11. mit `supabase migration list --linked`: alle Migrationen auf Prod). Ob das Nachimport-Skript
  `scripts/oneoff/benesystem_team_teach_sonntag.sql` gelaufen ist, ist nicht vermerkt.
- [x] Fix `20261130110000_course_plan_team_teach_fix.sql`: kein „Vertretung für“ bei Einträgen der
  zweiten Trainer:in (get_my_course_sessions); Test-Fixture (RLS) korrigiert.
- [x] Nacharbeiten `20261130111000_course_plan_team_teach_followup.sql`, pgTAP
  `course_plan_team_teach_followup.test.sql` (lokal nicht ausgeführt):
  - Monitoring: geplante/überfällige Team-Teach-Termine zeigen beide Namen.
  - Vertretung je Person: beide Trainer:innen können für sich anfragen/ausschreiben, ersetzt wird
    nur, wer fragt; Unique-Index jetzt je Slot, Datum und Person. Die andere Person des Slots
    kann nicht vertreten/übernehmen.
  - Überfällig selbst erledigen: erste, zweite oder beide (beide = Team-Teach-Modell).
  - add_session_to_course_plan kopiert die zweite Trainer:in beim Neuveröffentlichen mit.
- [x] DSGVO `20261130112000_gdpr_team_teach_slots.sql`: Datenauskunft, Personenliste, Löschsperre,
  Company-Export/-Löschung berücksichtigen auch die zweite Trainer:in (Rolle `team_teach` im Export).

## class-y-Rechnung: Monatssperre, Nachreichung, Storno + Neuausstellung

- [x] Migration `20261130160000_platform_invoice_month_lock.sql`, pgTAP `platform_invoice_month_lock.test.sql`.
  - Sperre nach Ausstellen: deferred Constraint-Trigger auf `course_sessions`, `billing_documents`,
    `contracts`. Abgelehnt (`month_invoiced`) wird nur, was die aktiven Personen je Art im
    abgerechneten Monat ändert; Gutschriften/Korrekturen für schon aktive Personen gehen weiter.
  - Nachreichung: `platform_invoice_correction_requests` (Company-Admin fragt an, Plattform sieht
    es in der Monatsübersicht, Storno erledigt die Anfrage automatisch).
  - `reissue_platform_invoice` (Storno + neu in einer Transaktion), Vorschau mit bestehender bzw.
    zuletzt stornierter Rechnung für die Differenz. Ausstellen erst nach Monatsende
    (`month_not_finished`).
  - UI: Ausgestellt-Zustand statt „schon eine Rechnung“-Fehler, Hinweis „Monat abgerechnet“ in
    Abrechnung › Gutschriften und unter class-y-Rechnungen, Logo auf der class-y-Rechnung kleiner.

## Prod: Verträge von benesystem und beneFit Münster bestätigen (2026-11-29)

- Ziel: alle Verträge beider Companies auf Prod „bestätigt“ (Wunsch Jennifer).
- [x] Schema geprüft: A) `contracts.approval_status` pending_approval → approved (Firmen-Admin
  bestätigt Angebot), B) `contracts.confirmed_at/confirmed_by` (für Abrechnung bestätigt, nur
  status active + vollständige Stammdaten wie `confirm_contract`). status pending → active
  (Annahme durch Trainer:in) wird bewusst NICHT gesetzt. Keine Trigger-Mails; Audit-Log-Eintrag
  bei A. Nebenwirkung B: geplanter Abrechnungslauf (mode scheduled, run_day) erstellt danach
  Gutschriften inkl. E-Mails.
- [x] SQL (Vorschau + Transaktion): Projektdateien `vertraege-bestaetigen/vertraege-bestaetigen.sql`.
- [x] Erledigt 2026-11-29 18:38 Berlin (per Chrome im SQL-Editor, nach OK von Jennifer): Companies heißen
  in Prod „bene System GmbH“ und „beneFit MS1 GmbH“. 25 + 12 aktive Verträge confirmed_at gesetzt,
  1 offenes Angebot (beneFit MS1) bleibt pending. Abrechnung beider Companies: manual.
  Hinweis: Eine offene „Als Company-Admin ansehen“-Sitzung blockiert per guard_read_only_view auch SQL
  unter ihrer User-ID.

## Kurskoordination nur bei mehr als einem Studio (2026-11-29)

- Ziel (Jennifer): Firmen mit nur einem Studio haben keine Kurskoordination (Studio-Admin-Rolle).
- [x] `coordinationOffered(studioCount)` in `lib/coordinators.ts` (true ab 2 Studios).
- [x] Team-Seite: Tab „Kurskoordination“, Button „Kurskoordinator:in einladen“, Rolle in
  „Person hinzufügen“ und Untertitel nur ab 2 Studios. Gibt es schon Kurskoordinator:innen,
  bleibt der Tab sichtbar (zum Verwalten/Entfernen), Einladen bleibt aus. Daten unverändert.
- [x] Team › Alle: Filter-Chip „Kurskoordination“ ebenso; Rolle ändern/hinzufügen bietet sie nicht an.
- [x] Einstellungen: Bereich „Rechte“ (Rechte der Kurskoordination) für Firmen-Admins nur ab 2 Studios.

## Kurspläne: Kopf mit Studio-Umschalter (Variante B)

- [x] Prototyp mit 3 Varianten, Jennifer hat B gewählt (29.11.2026):
  https://claude.ai/artifact/JqKuwomhy36TR85JzsBBkX
- [x] Studio-Umschalter (Segmented Control, seitlich wischbar) rechts neben dem Titel
  „Kurspläne“ statt der Buttons darunter; bei nur einem Studio stilles Etikett.
- [x] Weiße Statusleiste entfernt: „Aktiv seit…“, Kurse/Woche, Versionen und „Kursplan ändern“
  sind jetzt die Kopfzeile der Stundenplan-Karte (`WeeklyTimetable` hat neues `header`-Prop).
- Dateien: `app/(studio-admin)/plans/page.tsx`, `components/studio-schedule-section.tsx`,
  `components/weekly-timetable.tsx`, `i18n/de.ts`/`en.ts` (`plans.studioSwitcherLabel`).

## Team › Trainer-Verträge: Grund für gesperrte Buttons + neuer Prototyp (2026-11-29)

- [x] Ursache geklärt: Jennifers Screenshot war im Modus „Als Company-Admin ansehen“
  (`main[data-readonly]` in `app/globals.css` blasst alle Default-Buttons ab, ohne Grund).
  Die Verträge selbst sind bestätigbar (Stammdaten vollständig, nur Bestätigung fehlt).
- [x] HTML-Prototyp (3 Varianten A Filterzeile / B Liste+Details / C Gruppen aufklappen):
  https://claude.ai/artifact/RpHxbXGTSnK9Eqr8BwDmnx (Datei: Projektdateien
  `trainer-vertraege/trainer-vertraege-prototyp.html`). Schmale Suche, keine Status-Cards,
  Mehrfach-Bestätigen, gesperrte Buttons mit Schloss + Grund, Leseansicht mit Banner.
- [x] Prototyp v3 nach echter App (Spalten, Chips, Drawer mit Konditionen/Checkliste/Verlauf, alle
  Next-Step-Fälle aus `lib/contractWorkflow.ts`), Segment-Balken in der Zeile entfernt.
- [x] Gruppe „Du bist dran“ heißt jetzt „Zu prüfen“ (i18n de/en).
- [x] Übersicht: Aufgabe „X Verträge sind noch zu prüfen“ (aktiv, freigegeben, Art geklärt, Stammdaten
  vollständig, nicht/erneut zu bestätigen) mit Link `/team?tab=contracts&group=todo`
  (Coordinator: `/trainers?group=todo`). Team-Seite liest `tab`/`group` per `useSearchParams` (Suspense).
- [ ] Jennifer wählt Variante, dann Umbau in `components/contract-board.tsx` (+ Leseansicht-Grund
  in `app/globals.css`/Button, ggf. mit Thread „Gründe für deaktivierte Buttons“ abstimmen).

## Gesperrte Buttons zeigen immer einen Grund (2026-11-29)

- Ziel (Jennifer): jeder deaktivierte Button nennt beim Hover (Handy: Antippen) den Grund;
  vage Zählhinweise nennen Namen und was fehlt.
- [x] `Button` (`components/ui/button.tsx`): gesperrt → `ExplainedButton` (aria-disabled, bleibt
  fokussierbar) mit eigenem Tooltip (`components/ui/disabled-hint.tsx`): Hover, Tastaturfokus,
  Antippen (4 s). Ohne `disabledReason` erscheint „Einen Moment, das läuft gerade.“ (für
  `isPending`) – fachlich gesperrte Buttons brauchen deshalb immer einen eigenen Grund.
- [x] Gründe ergänzt (Texte in `i18n/de-hints.ts`/`en-hints.ts`, `t.hints`): Gutschriften
  erstellen, Monats-Export, Lohnexport, Verlauf-CSV, Kursplan (Vorschau/Slot/Veröffentlichen),
  Kurs erfassen, Vertretung anfragen, Regeln, Speichern ohne Änderung, Kommentare/Nachrichten,
  PDF-Viewer, Rolle ändern, Person löschen (Datenschutz).
- [x] „Als Firmen-Admin ansehen“: Aktions-Buttons bleiben blass, zeigen aber `viewAs.blocked`;
  Klick wird in `components/app-shell/read-only-hint.tsx` abgefangen (CSS in `app/globals.css`).
- [x] Gutschriften-Prüfliste: übersprungene Personen nach Grund gruppiert, je Grund eine Zeile mit
  Anzahl + Link (z. B. „3 Verträge noch nicht bestätigt · Prüfen“ → `/team?tab=contracts&group=todo`,
  Kurskoordination `/trainers?group=todo`; „Kurse ohne Vertrag“ → Vertragsliste ohne Filter),
  Profil-Lücken als „2 × Anschrift fehlt (ergänzen die Personen im eigenen Profil)“; Namen klein
  dahinter (max. 4) und vollständig als title. Texte `t.hints.billingSkip`.
  Monats-Export: Warnungen „nicht erfasst“/„ohne Vertrag“ nennen die Betroffenen.
- [x] E2E angepasst: `studio-admin.spec.ts` (Tooltip statt pointer-events), `sepa-mandate.spec.ts`.
- Bewusst ohne Tooltip (Grund steht sichtbar daneben): Rollen-Auswahl ohne Studios,
  Push-Schalter (zusätzlich title), Felder in Nur-Lese-Einstellungen.
- [x] Push + CI prüfen.

## Abrechnung › Gutschriften: laufenden Monat vorab prüfen (2026-11-29)

- Ziel (Jennifer): Company-Admins sollen Prüfliste und Vorschau schon im laufenden Monat sehen
  und Lücken (unbestätigte Verträge, fehlende Daten) vor Monatsende schließen.
- [x] Laufender Monat zeigt Prüfliste + Vorschau als Zwischenstand; „Gutschriften erstellen“
  bleibt bis Monatsende gesperrt (Grund beim Hover). Sperre in der DB bleibt unverändert.
- [x] Monatsauswahl: Standard ist der nächste noch nicht abgerechnete Monat (Monat nach dem
  neuesten mit Belegen), ohne bisherige Abrechnung der laufende Monat (`useLastBilledMonth`,
  `nextUnbilledMonth`). Keine Migration nötig.
- [x] e2e credit-notes/billing-blocks wählen den Vormonat jetzt explizit.
- [x] Monatsauswahl als `‹ Monat ›` mit Jahresraster und Status je Monat (abgerechnet/läuft/offen),
  `components/month-picker.tsx`, `useBilledMonths`, `billingStartMonth` (frühester
  Vertragsbeginn bzw. Firmen-Erstellung, max. 24 Monate). e2e wählen den Vormonat über das Raster.
- [x] Überweisung: Titel „Überweisungsdatei erstellen“, Konto-Warnung als eine Zeile.
- [x] Migration `20261130201000_billing_no_active_contract` + pgTAP: Pauschale nur mit gültigem
  Freiberufler-Vertrag im Monat, eigener Grund `no_active_contract`. pgTAP in CI grün.
  Migration ist auf Prod (30.11. geprüft).
- [x] Spalte „Beim nächsten Klick“ nicht umbenannt (Entscheidung: Vorschau-Tabelle wird nach
  Prototyp umgebaut, inzwischen durch die neue Abrechnungsseite ersetzt).
- [x] PDF-Entwurf vor dem Erstellen: Vorschau-Zeilen enthalten weder Kurszeilen noch
  Empfängerdaten (Anschrift, IBAN, Steuernummer), ohne neue RPC also nicht baubar.
- [x] Gepusht in 77cfab9. Die rote CI (course_plan_team_teach, course_type_durations,
  course_end_push) ist mit 90c2dc8 behoben, siehe unten.

## Rote CI auf main reparieren (2026-11-30)

- Ziel: pgTAP wieder grün, damit Playwright in der CI läuft.
- [x] `course_plan_team_teach` Test 18: ungeprüfte Kurse werden seit `20261130202000_no_time_tolerance`
  immer zurückgehalten (`review_pending`); Test gibt Agnes' Vertretung jetzt erst frei.
- [x] `course_type_durations` Test 3: der Trigger verwirft Formate ≤ 0, bevor der Check greift;
  Test prüft jetzt das Verwerfen statt eines Fehlers.
- [x] `course_end_push`: zwischen 00:00 und 01:40 Berlin lag der Beginn auf dem Vortag (Beginn > Ende);
  dann feste Zeiten 00:00–00:01.
- [x] Commit `90c2dc8`, keine Migration nötig. Danach lief pgTAP grün, Playwright zeigte 8 Fehler:
  - 7 × Studio-Link doppelt (Pfeil-Link in der Studio-Tabelle hatte denselben Namen): Pfeil-Link jetzt
    `aria-hidden` (`components/settings/studios-section.tsx`).
  - `studio-admin.spec.ts` Personal: Gruppe „Alle weiteren“ ist nicht immer da; Test erwartet jetzt
    irgendeine Gruppe.
- [x] Danach 3 Fehler übrig (billing-blocks, bookkeeper, credit-notes): Personal-Zeilen zeigen den Namen,
  nicht die E-Mail; Korrekturwunsch steht unter der Belegzeile. Tests suchen jetzt danach (`b7319e8`).
- [x] CI-Lauf `46326511669` (Start 00:05 UTC) zeigte noch 5 E2E-Fehler:
  - `course-features.spec.ts`: Zeiten `00:05`/`00:10` lagen um 00:08 UTC in der Zukunft (`notStarted`),
    wodurch `#log-participants` fehlte und mangels `try/finally` `participants_mode = 'required'` für
    `credit-notes`, `monitoring` und `trainer-courses` hängen blieb. Zeiten auf `00:00` gesetzt
    (auch in `monitoring.spec.ts` und `trainer-courses.spec.ts`) und Cleanup in `try/finally` gezogen.
  - `studio-admin.spec.ts` (sowie `bookkeeper.spec.ts`): Sidebar-Links haben Zähler-Badges (`Kurse 1`),
    daher Regex `^Name(\s+\d+)?$` statt `exact: true`.
- [x] CI-Lauf `46329274619` (`38f771a`) komplett grün. Zusätzlich CI beschleunigt: alle 3 Jobs starten
  parallel (`needs: checks` entfernt), `supabase start -x studio,postgres-meta,imgproxy,logflare,vector,supavisor`,
  Playwright-Chromium-Cache und `video`/`trace: "retain-on-failure"`.

## Offen (Überblick, Details in HANDOFF.md, lokal)

- Eine Trainerin 01.11. als Team Teach nachtragen (Prod, braucht OK von Jennifer).
- Einladung Studioleitung (echte Mail, braucht OK), Gläubiger-ID, Connect GitHub.
- Trainer-Verträge-Prototyp A/B/C und Abrechnungs-Prototyp: Entscheidung von Jennifer.
- Monats-Export ist entfernt (`d07d2da`).

## Plattform-Admin-Bereich neu strukturieren (Thread 2026-11-29)

- [x] Analyse Sidebar „Plattform“ (Übersicht, Plattform-Admins, Support, Rechnungen) und Views.
- Vorschlag an Jennifer: Plattform-Admins + Support-Empfänger + Rechnungsaussteller in
  „Plattform-Einstellungen“; Übersicht mit gebündelter „Zu prüfen“-Zeile; Support als Liste + Detail;
  Rechnungen in Tabs (Zu erstellen / Erstellt / SEPA); Firmen-Detail in Tabs.
- [x] Prototyp: `design/prototypes/plattform-admin.html`, Artifact https://claude.ai/artifact/3EVcBV2VJU9djFwaW3pnZD
- Offen: Jennifers Feedback zum Prototyp, App-Umbau erst nach Freigabe.
