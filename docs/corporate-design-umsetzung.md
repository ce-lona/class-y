# Umsetzung Corporate Design „Graphit & Pflaume“ – Checkliste

Start: 04.12.2026. Grundlage: `design/corporate-design/entwurf-graphit-pflaume/` (README, `tokens.css`,
`vorschau/flaechen-overrides.css` als Spezifikation; `vorschau/verworfen-sand/` **nicht** verwenden),
`docs/design-decisions.md`, Artifact https://claude.ai/artifact/GCunEqv2FWZGD3UyanZhxw.

Regeln: Push auf `main` deployt automatisch → nur mit jds ausdrücklicher Freigabe im Thread. Keine PRs.
Vor dem Livegang Screenshots an jd. Nichts löschen, was nicht selbst angelegt wurde.

Legende: `[x]` erledigt · `[ ]` offen · `[~]` in Arbeit

## 1. App-Tokens & Farben (`app/globals.css`)
- [x] Pflaume-Skala `--primary-50…950`, Neutrale ohne Gelbstich, Graphit für Dark
- [x] Hintergrund/Karte/Flächen/Linien/Text/gedämpft/Eingabefeld/Fokus hell + dunkel
- [x] Sidebar-Tokens, `--accent`
- [x] Neue Tokens `--surface-brand(-line)`, `--count-bg/-fg`, `--progress-open`, `--info(-bg)` + `@theme`-Mapping
- [x] Status pastellig (success, warning, destructive, note → Schieferblau), hell + dunkel
- [x] Links (`--link-*`) auf Indigo der Info-Farbe abstimmen, Charts
- [x] Teal-nahe Altwerte prüfen (`--tag-petrol`, `--company-5`, `--company-6` violett)

## 2. Kursfarben
- [x] `--course-1…8` + `--course-N-bg` (hell + dunkel), `@theme`-Mapping
- [x] `lib/format.ts`: `tile`/`pill` auf `bg-course-N-bg`

## 3. Flächen (Flächenregel 60/30/10)
- [x] Sidebar aktiver Menüpunkt: neutrale Fläche + Pflaume-Strich links, Icon Pflaume
- [x] Zähler (Sidebar, Handy-Leiste, Avatar, Abschnittszähler, „Zu prüfen N“): Pflaume-Pastell statt Amber
- [x] Fortschritt „noch offen“: `--progress-open` statt `bg-warning/35`
- [x] Begrüßungskarte (Übersicht Admin, Trainer-Home, Plattform/Firmen): weiß mit Linie statt Creme-Verlauf
- [x] Illustrationen (`home-illustrations.tsx`): Wand `#EDECEC`, Boden `#E2E1DF` (dunkel `#383640`/`#2F2E36`)
- [x] Handy „Zu erledigen“ / „Zu bestätigen“: weiße Karte, Überschrift Pflaume
- [x] Hilfe: Rundgang-Karte weiß mit Linie, Pflaume-Button
- [ ] Prüf-Card „Zu prüfen“ (`ReviewCard`): Amber nur, wenn echte Warnung – prüfen
- [ ] Restliche Creme-/Gelbflächen suchen (`bg-warning-bg` als Deko, Verläufe)

## 4. Logo, Icons, PWA
- [x] `components/logo.tsx` mit `markClassName` (Login-Logo-Fix, lag lokal)
- [x] `app/icon.svg`, `app/favicon.ico`, `app/apple-icon` (falls vorhanden)
- [x] `public/icons/*.png` (192, 512, maskable, apple-touch) aus `app-icon.svg` / `app-icon-maskable.svg`
- [x] `app/manifest.ts` (`theme_color`, `background_color`), `viewport.themeColor`
- [x] `app/opengraph-image.tsx`
- [x] Login: linke Hälfte helle Fläche + Linie (dunkel Graphit), Kreise hellem Pflaume, Logo dunkel
- [ ] PDF-Icon statt Auge überall (Stichprobe)

## 5. PDFs, Mails, Supabase-Templates
- [x] `public/brand/class-y-logo.jpg` neu (Pflaume-Punkte) – Mails + Rechnungs-PDFs
- [x] `lib/platformInvoicePdf.ts` u. a. PDF-Farben: nur Graustufen, Logo kommt aus der JPG
- [x] `supabase/functions/_shared/mail-layout.ts` (+ weitere Mail-Funktionen mit Hexwerten)
- [x] 4 Auth-Templates `supabase/templates/*.html` angepasst (Logo-URL `?v=2` gegen Mail-Cache) – am 04.12. per Management API in Prod hochgeladen (jd: „Templates hochladen“)

## 6. Landing-Page
- [x] Trainer-Streifen + Preisrechner `--muted` statt Pflaume-Tönung
- [x] Abschlussblock weiß mit Linie, Pflaume-Button „Anmelden“
- [x] Sonstige Hexwerte/Petrol in `components/landing/*`

## 7. Prüfen & Freigabe
- [x] Restliche Petrol-/Teal-Hexwerte im Code gesucht (`#1F5F5C`, `#79B0AD`, …)
- [x] `tsc`, eslint grün (e2e: siehe unten)
- [ ] Kontraste stichprobenartig geprüft (WCAG AA)
- [x] Screenshots hell/dunkel, Desktop/Handy an jd (`design/corporate-design/entwurf-graphit-pflaume/umsetzung-screens/`)
- [x] jds Freigabe zum Commit/Push (04.12., „CD committen und pushen“) → Commit `f7b5f75` auf main gepusht

## 8. Nach Freigabe
- [x] Landing-Screens neu aufgenommen (in `f7b5f75`)
- [x] Werbevideo quer + hochkant (62 s) und Poster neu gerendert (Commit `d048cc9`), Stage in `design/video/` umgefärbt
- [~] lonavel-Update (Farbe, Icon, Video-Markup auf Branch `draft/empfehlungsbonus-videos` lokal vorbereitet): Farbe `--classy-petrol` → Pflaume, Produkt-Icon, **neues Werbevideo auf der lonavel-Seite einbinden** (`/Users/jd/Code/lonavel`), dann lonavel pushen (jd 03.12.: „auf die to do dann auch das video auf die lonavel seite bringen und die dann pushen“)
- [x] Doku: `docs/design-decisions.md` auf umgesetzten Stand (committet 04.12. mit jds „Design-Doku committen“)
- [ ] Petrol-Fassung (`design/corporate-design/README.md`, `canvas/`, `mark.svg`) nach `design/corporate-design/bisher-petrol/` verschieben (noch offen)
- [ ] HANDOFF.md aktualisieren (uncommittet)


## Offene Punkte / Entscheidungen
- Prüf-Card „Zu prüfen“ (`ReviewCard`) und „2 Personen zu prüfen“ bleiben Amber (echter Handlungsbedarf, wie in der Vorschau).
- „Läuft gerade“ (Handy-Start) bleibt Erfolg-Pastell, wie in der Vorschau.
- `--tag-lavender`/`--tag-rose` etwas von Violett weg verschoben, `--company-3/6/8` ohne Gelb/Violett.
- Edge Functions (Mail-Layout) müssen nach dem Push deployt werden: `supabase functions deploy` für die Mail-Funktionen.
- Nach dem Push offen für jd/Freigabe: Edge Functions mit Mail-Layout deployen; 4 Auth-Templates im Supabase-Dashboard hochladen.
- Doku, Checkliste, `CLAUDE.md`-Link und `design/corporate-design/entwurf-graphit-pflaume/` committet (jd: „Design-Doku committen“).
- Edge Functions `invite-trainer`, `send-billing-notifications` am 04.12. deployt (jd: „Functions deployen“).
