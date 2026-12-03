@AGENTS.md

# class-y

Web-App für Gyms/Studios und ihre Trainer:innen, um gegebene Kurse zu tracken, Studios eine
Monitoring-Übersicht zu geben und (Phase 2, später) Gutschriften/Belege automatisiert
abzuwickeln. Als PWA über die Website installierbar (kein App-Store-Vertrieb) — Trainer:innen
nutzen sie primär mobil (Kurse eintragen unterwegs), Studios primär am Desktop (Verwaltung/
Monitoring). UI-Sprache ist Deutsch, umschaltbar auf Englisch (Benutzermenü, gespeichert in `profiles.locale`).
Code ist Englisch.

Nicht zu verwechseln mit dem separaten, bestehenden Projekt `classy` (ohne Bindestrich) unter
`../classy` — beide Projekte existieren parallel.

Projekt ist in Planung — dieses Dokument beschreibt den Ziel-Stack/Konventionen für den Code, der
noch geschrieben wird. Datenmodell und RLS: siehe `supabase/migrations/`.

## Stack (geplant)

- **Next.js** (App Router, dateibasiert, Ordner `app/`)
- Zusätzlich als **PWA** installierbar (Manifest + Service Worker) — Download/Installation läuft
  über die Website, kein App-Store-Vertrieb. Auf iOS nur manuell möglich (Safari-Share-Menü →
  "Zum Home-Bildschirm"), auf Android mit nativem Install-Prompt.
- **TypeScript**, `strict: true`
- **Tailwind CSS** + **shadcn/ui** für UI-Komponenten
- **Zustand** für Client-State
- **TanStack Query** für Server-State/Caching
- **React Hook Form + Zod** für Formulare/Validierung
- **Supabase** als Backend: Auth, Postgres (RLS), Edge Functions
- **Storybook** + **Chromatic** für visuelle Regression
- **Playwright** für E2E-Tests — bewusst keine separaten Unit-Tests

Das ursprüngliche Next.js-Boilerplate in diesem Repo (`create-next-app`, unbenutzt) wurde
entfernt und durch dieses Planungsdokument ersetzt; ein neues Next.js-Projekt wird als Nächstes
gescaffoldet.

## Rollenmodell

Drei Rollen in einer App: `trainer`, `studio_admin`
(immer company-weit, nicht pro Location), `platform_admin`. Rollenprüfung/-freischaltung passiert
clientseitig über die Session + serverseitig über RLS-Policies — niemals nur clientseitig
vertrauen.

**Stammdaten vs. Vertragsdaten:** Trainer pflegen ihre eigenen Stammdaten (`profiles`)
selbst; Vertragsdaten (`contracts`: Beschäftigungsart, Vergütung, Gültigkeit) werden
ausschließlich von Company-Admins gepflegt, Trainer sehen sie nur lesend.

## Konventionen (analog classy, sobald Code existiert)

- **Design-Entscheidungen:** verbindlich in `docs/design-decisions.md` (Farben/Tokens, Flächenregel, Status-/Kursfarben,
  Logo/Icon, Buttons, Icons, Texte, Demo-Daten). Vor UI-Arbeit lesen, bei neuen Entscheidungen dort ergänzen.
  Corporate Design: `design/corporate-design/` (Entwurf Graphit & Pflaume in `entwurf-graphit-pflaume/`).

- Alle sichtbaren Texte über `t.*` (`import { t } from "@/i18n"`), keine Hardcoded-Strings in
  Komponenten. Neue Texte kommen in `i18n/de.ts` (bzw. `de-*.ts`) und in `i18n/en.ts` (bzw.
  `en-*.ts`); TypeScript meldet fehlende englische Texte. Gutschrift-/Rechnungs-PDFs bleiben Deutsch
  und lesen `de` direkt. Texte, die schon auf dem Server sichtbar sind (Login, Startseite), erst
  beim Rendern lesen, nicht in Konstanten auf Modulebene (Details in `i18n/index.ts`).
- Datenzugriff läuft immer über `lib/*.ts`, nie direkter Supabase-Call aus Komponenten/Hooks —
  Hooks in `hooks/` wrappen `lib/`-Funktionen mit TanStack Query.
- Nach mutierenden Aktionen: `queryClient.invalidateQueries`/`refetchQueries` mit passendem
  Query-Key.
- Neue UI-Komponenten in `components/ui/` bekommen eine `.stories.tsx` daneben.
- Gesperrte Buttons erklären sich: Wer `disabled` aus fachlichen Gründen setzt (fehlende Daten,
  falscher Status, keine Rechte), gibt `disabledReason` mit einem Text aus `i18n/de.ts` mit. Der
  erscheint beim Überfahren als Tooltip. Nur reine Lade-/Speicherzustände brauchen keinen Grund.
- RLS ist scharf geschaltet — neue Tabellen/Spalten brauchen eine Migration, die RLS-Policies
  mitliefert.
- Neue Funktionen in `public` sind nur für `postgres` ausführbar. Benötigte Rechte (`grant execute ... to authenticated`)
  vergibt die Migration explizit; `anon` bekommt keine. `supabase test db` muss grün bleiben.
- „Als Person ansehen“ (Plattform-Admins, nur lesend): DB-Lesefunktionen für „meine“ Trainer-Daten
  fragen `effective_user_id()` statt `auth.uid()`, im Client `useActingUserId()`/`useActingProfile()`
  statt der Session-ID. Schreibfunktionen bleiben bei `auth.uid()`. Die Ansicht gilt für jede Rolle
  (Trainer, Firmen-Admin, Kurskoordination, Buchhaltung): Rollen-Prüfungen (`is_company_admin` & Co.)
  fragen ebenfalls `effective_user_id()`, Firmen-Lesefunktionen `acts_as_platform_admin()` statt
  `is_platform_admin()`, damit sie nur liefern, was die Person selbst sieht. Liste der Funktionen
  und Regressionstest: `supabase/tests/database/platform_view_as_person.test.sql`.
- Kursplan-Änderungen laufen immer über Archivieren + Neuanlage, nie Update der Slots eines
  aktiven Plans.
- Contracts sind pro Company, nicht pro Studio — ein Trainer mit Contract kann an allen Studios
  der Company eingesetzt werden.
- Ad-hoc-Kurse (ohne Plan-Slot) und spontane Vertretungen (Trainer loggt fremden Slot) sind ab
  Phase 1 explizit erlaubt und kein Sonderfall.
- Jeder neu implementierte Basis-Flow (z.B. Company/Studio anlegen, Login/Registrierung) bekommt
  direkt einen Playwright-Test in `e2e/` mit Video-Aufzeichnung (`playwright.config.ts`,
  `video: "on"`), damit er sich als Recording anschauen lässt — nicht erst nachträglich.
  Login-abhängige Tests nutzen `E2E_PLATFORM_ADMIN_EMAIL`/`_PASSWORD` aus `.env.local`
  (`e2e/helpers.ts`).

## Ordnerstruktur (geplant, analog classy)

- `app/` — Routes (Next.js App Router), Gruppen für `(auth)`, `(trainer)`, `(studio-admin)`,
  `(platform-admin)` je nach finaler Rollen-Navigation
- `components/` — wiederverwendbare UI-Komponenten, `components/ui/` = shadcn/ui-Bausteine
- `hooks/` — TanStack-Query-Hooks pro Entität
- `lib/` — Datenzugriff/Logik ohne React-Bindung (`supabase.ts`, `courses.ts`, `plans.ts`, …)
- `store/` — Zustand-Stores
- `constants/` — statische Werte
- `i18n/` — alle UI-Texte zentral (`de.ts` Original, `en.ts` Englisch, `index.ts` liefert `t`)
- `supabase/migrations/` — SQL-Migrationen inkl. RLS
- `public/manifest.json` + Service Worker — PWA-Installierbarkeit
- `e2e/` — Playwright-Tests
