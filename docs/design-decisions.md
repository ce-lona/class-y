# class-y – Design-Entscheidungen

**Zweck:** Verbindliche UI-/Design-Regeln für class-y an einer Stelle, jeweils kurz mit „Warum“.
Alles hier ist aus Code, Design-Dokumenten und jds Entscheidungen abgeleitet; Unklares ist als **offen** markiert.
**Status:** Entwurf 03.12.2026, CD-Abschnitte 1–5 am 04.12.2026 auf den umgesetzten Stand gebracht.
**Regel:** Neue UI-Arbeit hält sich an dieses Dokument. Wer eine Entscheidung ändert (oder jd eine neue trifft),
aktualisiert den passenden Abschnitt im selben Arbeitsgang.

Weitere Quellen: `design/corporate-design/README.md`, `design/prototypes/README.md`, `app/globals.css`, `CLAUDE.md`.

---

## 1. Farben & Tokens

- Alle Farben kommen aus Tokens in `app/globals.css` (`:root` hell, `.dark` = einziger Dark-Modus). Keine Hex-Werte in Komponenten.
  Warum: Farbwechsel (z. B. neue Akzentfarbe) passiert dann an einer Stelle.
- Referenz mit Rationale: `design/corporate-design/` (README + Canvas-Quellen in `canvas/`).
- **Corporate Design „Graphit & Pflaume“ (umgesetzt 04.12.2026, Checkliste `docs/corporate-design-umsetzung.md`):** Primary **Pflaume** `#6A4863` (`--primary-600`), Graphit aus lonavel. Helle Neutrale
  gleich hell wie lonavel, aber ohne Gelbstich (Hintergrund `#F6F6F5`, Fläche `#EDECEC`, Linien `#DFDEDC`, gedämpfter Text `#66656A`),
  Graphit `#26252B` bleibt (Dark Mode). Kein Sand, keine Creme-/Gelbflächen.
  Quelle der Werte: `design/corporate-design/entwurf-graphit-pflaume/tokens.css` (jetzt in `app/globals.css`).
  Neue Tokens: `--surface-brand(-line)`, `--count-bg/-fg` (Klassen `bg-count-bg text-count`), `--progress-open`, `--info(-bg)`, `--course-N-bg`.
- Außerhalb von `globals.css` hart kodiert (bei Farbwechsel mitziehen): `app/icon.svg`, `app/favicon.ico`, `public/icons/*.png`, `app/manifest.ts`,
  `app/opengraph-image.tsx`, `components/overview/home-illustrations.tsx`, `supabase/functions/_shared/mail-layout.ts`, 4 Auth-Templates,
  `public/brand/class-y-logo.jpg` (PDF/Mail-Logo, in Mails mit `?v=2`), Landing-Screens, Werbevideo (`design/video/`).
- Eingabefelder haben ein eigenes Token `--input` (3:1 Kontrast); Karten-/Tabellenränder bleiben bei `--border`.
  Warum: Felder müssen als bedienbar erkennbar sein, Karten sollen ruhig bleiben.
- Gedämpfter Text nur `--muted-foreground` (`#66656A`: 5,3:1 auf Hintergrund, 4,9:1 auf `#EDECEC`). Warum: WCAG AA.

## 2. Flächenregel

- Verteilung etwa **60/30/10**: neutraler Hintergrund / Flächen (Karten, Sidebar) / Akzent höchstens ~10 %.
  Warum: Der Akzent soll Handlungen markieren, nicht die Seite füllen.
- **Keine vollflächigen Akzent-Panels, keine Creme-, Gelb- oder Sandflächen.** Große Flächen hell neutral (`--surface-brand #EDECEC`)
  oder weiß mit feiner Linie, im Dark Mode Graphit (`#1F1E24`). Warum: ruhig, frisch, Pflaume bleibt der einzige Farbakzent.
- **Umgesetzt:** Login-Markenbereich (`app/(auth)/login/page.tsx`) → helle Fläche mit Linie (`bg-surface-brand`),
  dunkel Graphit; Landing-Abschlussblock und Hilfe-Rundgang-Karte → weiß mit Linie + Pflaume-Button; Trainer-Streifen und
  Preisrechner → `#EDECEC`; Sidebar aktiv → neutrale Fläche + Pflaume-Strich links; Begrüßungskarte der Übersichten → weiß mit Linie
  statt Creme-Verlauf, Illustrationswand neutral (`#EDECEC`/`#E2E1DF`, dunkel `#383640`/`#2F2E36`); Handy „Zu erledigen“/„Zu
  bestätigen“ → weiße Karte, Überschrift Pflaume. Vorher/Neu: `design/corporate-design/entwurf-graphit-pflaume/vorschau/index.html`.
- **Zähler** („Zu prüfen 3“, „Personal 2“, Handy-Leiste) in Pflaume-Pastell (`--count-bg #F1E8EE`, `--count-fg #573B51`)
  statt Amber; „noch offen“ im Fortschrittsbalken neutral grau (`--progress-open #D6D5D4`). Warum: Amber nur für echte Warnungen.
- Aktiver Zustand von Pills/Chips/Umschaltern: hell (`bg-accent text-accent-foreground`, `lib/pillStyles.ts` → `PILL_ACTIVE`),
  nie schwarz oder voll gefüllt. Warum: einheitlich überall, Akzent bleibt leise.

## 3. Statusfarben

| Token (+ `-bg`) | Bedeutung |
|---|---|
| `success` (`#23614F`) | erledigt, freigegeben, gegeben |
| `warning` (`#7E5106`) | Handlungsbedarf, „Zu prüfen“ (gelbe Prüf-Card, `ReviewCard` in `components/list-page.tsx`) |
| `destructive` (`#B42323`) | Fehler, blockierend, Löschen |
| `note` (Schieferblau `#36507A`) | interne Notizen, nur für Admins sichtbar |
| `info` (Indigo `#44419F`) | Hinweise; `HintBadge tone="info"` |

- **Status pastellig** – helle Fläche, dunkle Schrift und Punkt (alle ≥ 5,6:1): Erfolg `#23614F`/`#E3F0EA`,
  Warnung `#7E5106`/`#FAEFD9` (nur echte Warnungen, z. B. fehlende Stammdaten, Korrekturwunsch), Fehler `#B42323`/`#FBE9E8`,
  Info `#44419F`/`#ECECF8`, Notiz `#36507A`/`#E7EDF5`.

- **Links = Indigo** (`--link-400/500/600`), **nie für Status**. Warum: Link und Zustand dürfen sich nicht verwechseln lassen.
- `note` ist Schieferblau statt Violett. Warum: kein Violett neben Pflaume.
- Farbige Flächen nur für Handlungsbedarf (`HintBadge`, `components/status-tag.tsx`). Filterbare Werte (Status, Kategorie, Rolle)
  sind **Punkt auf neutralem grauem Tag** (`StatusTag`, Tokens `--tag-*`). Warum: Liste bleibt ruhig, nur Offenes fällt auf.
- Firmen-Kacheln im Company-Wechsler haben eigene Pastell-Paare `--company-1…8-bg/-fg`.

## 4. Kursfarben

- 8 Tokens `--course-1 … --course-8`, **bewusst ohne Status-Rot/-Grün/-Amber**. Zuordnung nur über `getCourseTypeAccent()` (`lib/format.ts`).
  Warum: Kursfarbe darf nie wie ein Status gelesen werden.
- Zusätzlich **ohne Violett/Magenta** (Moos, Koralle, Petrol ersetzen sie). Warum: Verwechslung mit dem Akzent.
- Stand 2: **pastellig** – je Kurs `--course-N` (dunkle Schrift, Punkt, Kante) + neu `--course-N-bg` (Kachel/Pille), Kontrast 5,6–7,2:1.
  `lib/format.ts` nutzt für `tile`/`pill` `bg-course-N-bg text-course-N`.
- Prototyp: `design/prototypes/kursfarben.html` (Status „Vorschau“).

## 5. Logo & App-Icon

- Wortmarke nur über `<Logo />` aus `components/logo.tsx`; Bildmarke (drei gestufte Punkte) über `<LogoMark />`, Roh-SVG `design/corporate-design/mark.svg`.
- `font-logo` (Newsreader 500) ausschließlich in der Wortmarke.
- Punkte in der Akzentfarbe (`text-primary`). Auf farbigen Flächen Schrift per `className` und Punkte per `markClassName` hell setzen
  (z. B. `className="text-white" markClassName="text-primary-200"`). Warum: sonst verschwinden Punkte/Schrift im Grund (Login-Fehler 03.12.).
- App-Icon/Favicon gehören zur PWA: `app/icon.svg`, `app/favicon.ico`, `public/icons/` (192, 512, apple-touch), `app/manifest.ts`.
- **Umgesetzt:** App-Icon Graphit `#26252B` mit hellen Pflaume-Punkten `#C9A9C0` (wie lonavel/lumi: dunkle Icons mit farbigem Motiv), Favicon mit größeren Punkten (`entwurf-graphit-pflaume/app-icon.svg`, `favicon.svg`). Helle Icon-Varianten wurden verworfen (zu blass auf hellem Homescreen).

## 6. Typografie

- `font-heading` = **Manrope** 600/700/800 für alle UI-Überschriften (Seitentitel `text-2xl font-extrabold tracking-tight`, Drawer-Titel `text-lg font-bold`).
- `font-logo` = **Newsreader** 500, nur Wortmarke, nie als Headline.
- `font-sans` = **Source Sans 3** 400–700 für Fließtext (Standard auf `html`). `font-mono` = Geist Mono.
- Definiert in `app/fonts.ts`, gemappt in `app/globals.css` (`@theme inline`).
- Beträge/Zahlen in Listen `tabular-nums`, rechtsbündig. Warum: Spalten lassen sich vergleichen.

## 7. Abstände, Radien, Schatten

- Grundradius `--radius: 0.5rem`; Stufen `--radius-sm … --radius-4xl` als Vielfache.
- Buttons/Inputs `rounded-lg`, Höhe 36px (`h-9`), klein `h-8`.
- Karten: überwiegend `rounded-xl border border-border bg-card`; Modals/Bottom-Sheets `rounded-2xl`, Sheet oben `rounded-t-[22px]`.
- Schatten nur auf schwebenden Ebenen (Drawer/Sheet `shadow-xl`, Modal `shadow-2xl`), nicht auf Karten im Fluss.
- Listen-Container zentriert mit fester Maximalbreite 1000/1040/1120/1200px (Abrechnung dreispaltig 1600px), `ListPage` in `components/list-page.tsx`.
- **offen:** Kein festgelegtes Abstandsraster über Tailwind-Standard hinaus.

## 8. Listen-Schema

Bausteine in `components/list-page.tsx`, Texte in `i18n/de-list-schema.ts`:
1. **Kopf** (`ListHeader`): Titel + ein Satz links, Hauptaktion oder Zeitraum rechts.
2. **Gelbe Prüf-Card „Zu prüfen“** (`ReviewCard`/`ReviewRow`), nur wenn etwas offen ist; höchstens 3 Zeilen, Rest hinter „Alle N anzeigen“.
3. **Filterleiste** (`FilterBar`): Filter-Icon links, Shortcut-Pills mit Anzahl, Zusatzaktionen, **Suche immer ganz rechts**; darunter Chips aktiver Spaltenfilter.
4. **Liste** als weiße Card mit grauer Kopfzeile, Zeilen **53px**, Zahlen rechtsbündig, **keine Gruppenzeilen**.
- Lange Listen zeigen 10 Zeilen, ab 13 Einträgen mit „Alle N anzeigen“ (`useCollapsedList`).
- Warum: Personal, Kurse, Abrechnung, Firmen, Rechnungen, Support sehen gleich aus und bedienen sich gleich.
- **offen:** Der im Code referenzierte Prototyp `design/prototypes/listen-schema.html` liegt nicht im Repo (Branch `feature/listen-schema` enthält ihn auch nicht).

## 9. Dialoge & Drawer

- **Drawer** (`components/ui/drawer.tsx`): von rechts, `max-w-md`, Titel + optionale Beschreibung, scrollbarer Inhalt, fester Fuß für Aktionen, Esc/Klick daneben schließt.
  Für Bearbeiten/Details neben einer Liste (z. B. Kurs bearbeiten, große Formulare auf der Firmenseite).
- **Bottom-Sheet** (`components/ui/bottom-sheet.tsx`): am Handy von unten mit Griff, ab `md` als schmales Modal in der Mitte. Für Auswahl und Eingaben mobil.
- **Modal** (`Modal` in `components/billing/billing-ui.tsx`): kleine Rückfragen/Formulare, `max-w-[440px]`.
- **Popconfirm** direkt am Knopf (Titel + eine Zeile Erklärung) für „Zurücksetzen“, „Eintrag entfernen“, „Anfrage zurückziehen“ – im Drawer und in der Liste.
  Warum: Rückfrage dort, wo geklickt wurde, ohne Kontextwechsel.
- Firmen-Detail bleibt eine Seite, kein Modal (jd, 30.11.). Personen-Detail: Panel (`components/person-panel.tsx`).
- Kurs-Drawer „Meine Kurse“: Variante C „Kompakt“, ein voller Hauptknopf „Als gegeben markieren“, darunter „Vertreten“ | „Ausgefallen“; nach Gutschrift TN/Entfernen gesperrt.
- **offen:** Es gibt drei Overlay-Implementierungen (Drawer, BottomSheet, billing-`Modal`) ohne gemeinsames Dialog-Primitiv.

## 10. Buttons

- Varianten aus `components/ui/button.tsx`: `default` (Primär), `outline`, `secondary`, `ghost`, `destructive` (rot getönt, nicht voll rot), `link`.
- **Ein Primär-Button pro Bereich**; alles andere `outline`/`ghost`. Warum: die Hauptaktion ist sofort klar.
  Beispiele: Kurs-Drawer „Als gegeben markieren“; Prüf-Card Hauptaktion in Primärfarbe, Nebenaktion grau (`ReviewButton`).
- Landing Page: **„Anmelden“ ist primär**, „Demo-Termin anfragen“ überall sekundär (jd, 03.12.).
- **Gesperrte Buttons erklären sich:** fachlich gesperrt → `disabledReason` mit Text aus `i18n`; erscheint als Tooltip bei Hover/Fokus, am Handy beim Antippen
  (`components/ui/disabled-hint.tsx`). Ohne Grund zeigt der Button „läuft gerade“ – nur für Lade-/Speicherzustände.
- Nur-lesend-Ansicht („Als … ansehen“): Aktions-Buttons gedimmt, aber erreichbar, damit der Grund erscheint (`globals.css`, `read-only-hint.tsx`).

## 11. Formulare & Auswahl

- **React Hook Form + Zod** (Schemas in `lib/validators.ts` u. a.).
- **Kurze Optionslisten als Pills/Segmented, kein Select:** bis 3 Optionen direkt antippbar (`ChoicePills`), mehr als 3 als eine Pill mit aktuellem Wert,
  die ein Sheet öffnet (`SelectPill`), beide in `components/choice-pills.tsx`. Select nur für lange Listen. Warum: alle Optionen auf einen Blick.
- **Kein Schalter für zwei benannte Zustände** (z. B. § 19 UStG Kleinunternehmer vs. Regelbesteuert): zweiteilige Segmented-Pill mit beiden Labels.
  Warum: ein Switch zeigt nicht, welcher Zustand aktiv ist. Schalter bleiben für echtes An/Aus (z. B. Benachrichtigungen).
- **Adressen immer strukturiert:** Straße, Hausnummer, PLZ, Ort, Land (`components/address-fields.tsx`), nie ein Freitextfeld.
- Filter als Pills, nicht als Select (Personal-Rollenfilter, Status/Studio).

## 12. Icons

- **lucide-react**, Standardgröße `size-4`. Eigene Icons im lucide-Stil (24er-Raster, 2px Strich) in `components/icons/`.
- **PDF-Vorschau von Belegen/Rechnungen = Dokument-Icon mit „PDF“, nie ein Auge** (`PdfIcon` in `components/billing/billing-ui.tsx`,
  `PdfFileIcon` in `components/icons/pdf-file-icon.tsx`; Trainer-Seite `FileText`). Download bleibt der Pfeil. Warum: das Auge heißt in der App „ein-/ausblenden“.
- `Eye`/`EyeOff` nur für Sichtbarkeit (Passwort, ausblenden) und „Als … ansehen“.
- „Zurücksetzen“ mit Papierkorb-Icon, nicht Kreispfeil (nicht mit X = Abbrechen verwechseln).

## 13. Leere Zustände

- Leere Liste im Listen-Schema: Zeile in der Card, zentriert, gedämpft: „Keine Einträge für diese Filter · Filter zurücksetzen“ (`ListEmptyRow`).
- Leerer Block in Karten: eine gedämpfte Textzeile (`BlockEmpty`). Prüf-Card wird bei nichts Offenem gar nicht gezeigt.
- Fehlerseiten 404/500: `components/error-state.tsx` (große gedämpfte Zahl, Titel, Erklärung, Aktionen).
- **offen:** Keine Regel für Erst-Leerzustände (noch gar keine Daten) mit Illustration oder Handlungsaufforderung.

## 14. Texte & Ton

- **Du-Form** in der App. Warum: so durchgängig in `i18n/de.ts`.
- Gendern mit Doppelpunkt: **Trainer:in / Trainer:innen**.
- **„Vereinbarung“ (EN „agreement“) statt „Vertrag“** für `contracts`; „Vertrag“ nur für echte Rechtsverträge. Code-Bezeichner bleiben `contract*`.
  Prüfhinweise zählen Personen („1 Person ist noch zu prüfen“).
- Trainer-Seite sagt „Nicht gegeben“, Admin-Seite „Ausgefallen“ nur, wenn niemand den Kurs gegeben hat.
- Alle sichtbaren Texte über `t.*` (`i18n/de*.ts` + `i18n/en*.ts`), keine Hardcoded-Strings; serverseitig sichtbare Texte erst beim Rendern lesen.
- Gutschrift-/Rechnungs-PDFs bleiben Deutsch. Keine Beträge, IBAN oder Steuerdaten in Mails.
- **offen:** Vereinzelt steht noch „Sie“ in `i18n/de.ts` (z. B. Kursplan-Vorschau-Hinweis) – nicht geklärt, ob gewollt.

## 15. Rollen- & Studio-Sichtbarkeit

- **Studio-Felder, -Spalten und -Filter nur, wenn die Firma mehr als ein Studio hat.** Warum: bei einem Studio ohne Information.
- Sidebar: bei mehreren Rollen ein Abschnitt pro Rolle (Plattform → Admin/Kurskoordination/Buchhaltung → „Trainer:in“), einklappbar; bei einer Rolle keine Überschriften.
- Handy (< 768px): Trainer:innen bekommen die untere Leiste; Admin-Seiten zeigen dort einen Hinweis, dass sie für den Desktop gedacht sind.
- Rollenprüfung nie nur clientseitig; „Als Person ansehen“ ist nur lesend.

## 16. Demo-Daten & Datenschutz

- Screenshots, Videos, Landing-Screens und Prototypen nur mit Demo-Daten (**„Fitwerk Demo“**, erfundene Namen).
  Warum: keine Kundendaten nach außen.
- Keine echten Kundendaten, kundenspezifischen Verträge oder Preise im Repo (`docs/legal/` nur allgemeine Texte und Vorlagen, siehe `AGENTS.md`).
- Mail-Tests nur in der TEST-Firma.

## 17. Prototypen-Workflow

- Neuer Entwurf = eigenständige HTML-Datei in `design/prototypes/` (ohne Build), **Eintrag in der Tabelle in `design/prototypes/README.md`** mit Thema, Stand, ggf. Artifact-Link.
  Warum: Artifact-Links sind privat, maßgeblich ist die Datei im Repo.
- Varianten (A/B/C) im Prototyp umschaltbar; jd wählt, danach Status + Commit im README nachtragen.
- Größere Entwürfe mit mehreren Dateien in eigenen Ordnern (`design/farb-prototyp/`, `design/landing-prototyp/`).
- **offen:** Prototypen liegen derzeit uncommittet; mehrere README-Einträge verweisen noch auf `~/Documents/class-y-prototypen`.
- **offen:** Laut `CLAUDE.md` bekommen `components/ui/`-Bausteine eine `.stories.tsx` (Storybook/Chromatic); im Repo gibt es noch keine Stories und kein Storybook-Setup.
