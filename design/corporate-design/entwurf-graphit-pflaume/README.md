# class-y Corporate Design – „Graphit & Pflaume“ (Entwurf 03.12.2026, Stand 2)

**Status:** von jd beschlossen (03.12.2026: „Corporate Design auf Basis der lonavel-Farben mit Pflaume als class-y-Farbe“), **Umsetzung offen**. Live ist weiterhin Petrol. **Stand 2 (03.12., jd: „alles wie Vorschlag“):** kein Sand mehr, Neutrale minimal frischer ohne Gelbstich, Status- und Kursfarben pastellig, keine Creme-/Gelbflächen, Zähler in Pflaume-Pastell. Die bisherige Fassung liegt unverändert eine Ebene höher in `design/corporate-design/` (README, `canvas/`, `mark.svg`) und gilt als **„bisher (Petrol)“**.

Vorschau im Browser: [`vorschau/index.html`](vorschau/index.html) (offline, mit Vorher/Nachher-Bildern) bzw. das private Artifact https://claude.ai/artifact/GCunEqv2FWZGD3UyanZhxw. Screens entstehen mit `design/landing-prototyp/app-screens/` (Mock-Server + `next dev`), dabei werden `tokens.css` und die Flächen-Regeln als `<style>` eingehängt.

## Idee

class-y gehört zur Familie von lonavel und lumi: gleiches Graphit, gleiche Schriften, die hellen Neutrale gleich hell wie bei lonavel, aber minimal frischer (ohne Gelbstich) (Newsreader für die Wortmarke, Manrope für Überschriften), dunkle App-Icons mit farbigem Motiv. Jedes Produkt hat **eine** Akzentfarbe: lonavel Lavendel, lumi Amber, class-y **Pflaume**.

## Farben

Werte als CSS-Variablen: [`tokens.css`](tokens.css) (Drop-in für `:root`/`.dark` in `app/globals.css`).

| Rolle | Hell | Dunkel |
|---|---|---|
| Hintergrund | `#F6F6F5` (lonavel `#F4F3F1`) | `#26252B` (Graphit) |
| Karte | `#FFFFFF` | `#2F2E36` |
| Helle Fläche / gedämpft | `#EDECEC` (lonavel `#EAE8E3`) | `#383640` |
| Linien | `#DFDEDC` (lonavel `#DCD9D0`) | `#3D3B46` |
| Text | `#26252B` | `#F3F3F2` |
| Text gedämpft | `#66656A` | `#A3A2A8` |
| Große Flächen | helle Fläche `#EDECEC` oder Weiß mit Linie | Graphit `#1F1E24` |
| Zähler | Pflaume-Pastell `#F1E8EE`, Schrift `#573B51` | `rgba(201,169,192,.18)`, `#E3D3DE` |
| „noch offen“ im Fortschritt | `#D6D5D4` | `#4A4856` |
| **Akzent Pflaume** | `#6A4863` (Hover `#805A77`, Fläche `#EFE6EC`) | `#C9A9C0` (Text darauf `#2A1C26`) |

Pflaume-Skala 50 → 950: `#F6F2F5 #EBE0E8 #D7C1D1 #BC9BB4 #9E7594 #805A77 #6A4863 #573B51 #452F41 #362533 #1F151D`.

**Status, pastellig** (helle Fläche, dunkle Schrift und Punkt; nie Violett): Erfolg `#23614F` auf `#E3F0EA`, Warnung `#7E5106` auf `#FAEFD9` (**nur echte Warnungen**), Fehler `#B42323` auf `#FBE9E8`, Info/Links Indigo `#44419F` auf `#ECECF8`, interne Notizen Schieferblau `#36507A` auf `#E7EDF5` (bisher Violett, zu nah an Pflaume).

**Kursfarben, pastellig** (8 Töne, ohne Violett/Magenta, ohne Status-Rot/Grün/Amber), je Schrift/Punkt `--course-N` + Fläche `--course-N-bg`: Indigo `#3F3D9E`/`#E6E7F7`, Moos `#4A5F22`/`#E9EEDC`, Koralle `#9A3D22`/`#F8E4DD`, Blau `#22568F`/`#E0ECF7`, Cyan `#135E72`/`#DDEFF3`, Schiefer `#4A5764`/`#E6EAEE`, Zimt `#6F4830`/`#F1E6DE`, Petrol `#195A56`/`#DCEEEC`. Bisher violett/magenta: `#8A4FA0`, `#B83A7A`, `#6D4AC7` → ersetzt. Zuordnung per Index (`lib/format.ts`), keine Datenmigration; beim Umsetzen `tile`/`pill` von `bg-course-N/12` auf `bg-course-N-bg` umstellen.

### Kontraste (WCAG AA, mind. 4,5 : 1 für Text)

| Kombination | Wert |
|---|---|
| Text auf Hintergrund / heller Fläche | 14,1 / 12,9 |
| Text gedämpft `#66656A` auf Hintergrund / heller Fläche / Weiß | 5,3 / 4,9 / 5,8 (`#7B7A7F` nur 3,9 → nur Icons/Linien) |
| Weiß auf Pflaume-Button / Hover | 7,7 / 5,8 |
| Pflaume als Link auf Hintergrund · Pflaume 700 auf Akzentfläche | 7,1 / 8,0 |
| Zähler `#573B51` auf `#F1E8EE` | 8,2 |
| Erfolg / Warnung / Fehler auf ihrer Fläche | 6,2 / 6,0 / 5,6 |
| Info / Notiz auf ihrer Fläche | 7,2 / 6,9 |
| Weiß auf Fehler-Button `#B42323` | 6,6 |
| Kursfarben: Schrift auf eigener Fläche | 5,6–7,2 |
| Dunkel: Text / gedämpft / Pflaume auf Graphit | 13,7 / 6,0 / 7,2 |
| Dunkel: gedämpft auf Karte · Button-Text auf `#C9A9C0` | 5,3 / 7,7 |
| Dunkel: Status/Kursfarben auf ihrer Fläche (auf Karte) | 5,4–6,5 |
| Eingabefeld-Rand `#8B8A8F` auf Weiß / Hintergrund (Nicht-Text, 3 : 1) | 3,4 / 3,2 |

## Logo & Icon

- **Wortmarke** „class·y“ in Newsreader, Schrift in Textfarbe, **nur die drei Punkte in Pflaume** ([`mark.svg`](mark.svg); auf dunklem Grund [`mark-dark.svg`](mark-dark.svg) mit `#C9A9C0`). Auf farbigen/dunklen Flächen Schrift hell und Punkte im hellen Pflaume (`Logo className=… markClassName=…`).
- **App-Icon (PWA):** Graphit `#26252B`, drei Punkte in hellem Pflaume `#C9A9C0` ([`app-icon.svg`](app-icon.svg), Kontrast 7,2 : 1). Funktioniert auf hellen und dunklen Homescreens und passt zu lonavel/lumi. Android „maskable“ mit Sicherheitsabstand: [`app-icon-maskable.svg`](app-icon-maskable.svg). Eine eigene Dark-Variante ist nicht nötig, weil das Icon schon dunkel ist.
- **Favicon:** [`favicon.svg`](favicon.svg) mit größeren, etwas helleren Punkten (`#D7C1D1`), damit sie bei 16 px sichtbar bleiben.
- Abgewählt: helle Icon-Varianten (zu blass auf hellem Homescreen, wirken nicht wie lonavel/lumi).

## Typografie (unverändert)

Newsreader nur für die Wortmarke, Manrope für Überschriften und Buttons, Fließtext wie bisher in der App. Zahlen tabellarisch, wo Beträge untereinander stehen.

## Flächenregel (60 / 30 / 10)

- **~60 % Hintergrund** (`#F6F6F5` / Graphit), **~30 % Flächen** (weiße Karten, helle Fläche `#EDECEC`), **höchstens ~10 % Pflaume**.
- Pflaume nur für: Hauptbutton (einer je Bereich), aktiver Menüpunkt (Strich/Icon), Links, Fokus, kleine Kennzeichen (Schritt-Nummern, Logo-Punkte, Häkchen, Zähler-Pastell).
- **Keine vollflächigen Akzentflächen, keine Creme-, Gelb- oder Sandflächen.** Große Flächen (Login-Bühne, Abschlussblöcke, Hinweis-Karten, Begrüßungskarte) hell neutral oder weiß mit feiner Linie, im Dark Mode Graphit; Pflaume nur in Details.
- Status-Bedeutung (grün/amber/rot) nie über Pflaume ausdrücken; Amber nur für echte Warnungen (nicht für Zähler, „noch offen“ oder Aufgabenlisten).

### Do / Don't

| Do | Don't |
|---|---|
| Weiße/hell neutrale Fläche (dunkel: Graphit) mit Pflaume-Button | ganze Hälfte/Section in Pflaume |
| aktiver Menüpunkt: neutrale Fläche + Pflaume-Strich links | Pflaume-getönte Flächen für viele Elemente gleichzeitig |
| Status als Pastell-Pille mit dunkler Schrift und Punkt | Creme-/Gelb-/Sandflächen, Amber für Zähler |
| Kursfarben aus der Pastell-Kurspalette | Violett/Magenta für Kurse (Verwechslung mit Pflaume) |
| Wortmarke hell auf dunklen Flächen | dunkle Wortmarke auf farbiger Fläche |

## Flächen (Vorher/Neu in der Vorschau)

| Stelle | Neu |
|---|---|
| Login, linke Hälfte | helle Fläche `#EDECEC` mit Linie, dunkle Schrift, Kreise in hellem Pflaume; dunkel Graphit `#1F1E24` |
| Landing, Abschlussblock | Weiß mit Linie oben/unten, Pflaume-Button „Anmelden“ |
| Landing, Trainer-Streifen + Preisrechner | helle Fläche `#EDECEC` statt Pflaume-Tönung |
| Hilfe, Rundgang-Karte | Weiß mit Linie, Pflaume-Button |
| Übersicht, Begrüßungskarte | Weiß mit Linie statt Creme-Mint-Verlauf; Illustration: Wand `#EDECEC`, Boden `#E2E1DF` (dunkel `#383640`/`#2F2E36`) statt `#F3E7D3`/`#E8D6BA` |
| Fortschrittsbalken „noch offen“ | neutral grau `#D6D5D4` statt Amber |
| Zähler (Sidebar, „Zu prüfen 3“, Handy-Leiste) | Pflaume-Pastell statt Amber |
| Handy „Zu erledigen“ / „Zu bestätigen“ | weiße Karte mit Linie, Überschrift Pflaume statt Creme |
| Sidebar, aktiver Menüpunkt | neutrale Fläche + Pflaume-Strich links, Icon in Pflaume |

## Umsetzung (offen, ca. 1–1,5 Tage)

Liste der Stellen: siehe HANDOFF.md, Abschnitt „Zusammenfassung Abend“ (globals.css inkl. `--course-N-bg`, `--count-*`, `--progress-open`, `lib/format.ts` Kurskacheln, Illustrationsfarben in `components/overview/home-illustrations.tsx`, Begrüßungskarte in 3 Übersichten, Icons/PWA-PNGs, Manifest, OG-Bild, Login, Mail-Layout + 4 Auth-Templates, `public/brand/class-y-logo.jpg` für Mails und Rechnungs-PDFs, Landing-Screens, Werbevideo, lonavel-Produktkarte, Kursfarben-Tokens). Danach diese Datei zur gültigen Fassung machen und die Petrol-Fassung nach `design/corporate-design/bisher-petrol/` verschieben.
