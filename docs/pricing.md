# Preislogik class-y (intern)

Wie die monatliche class-y-Rechnung an Firmen (`platform_invoices`) berechnet wird und wo
Abweichungen pro Firma liegen. Kundenspezifische Preise und Verträge stehen bewusst **nicht**
im Repo (siehe `AGENTS.md`), sondern nur in der Prod-Datenbank (`company_platform_pricing`) und
in den Vertragsunterlagen außerhalb von Git.

## Listenpreise (Standard)

Gelten für jede Firma ohne eigene Zeile in `company_platform_pricing` und sind der Vorschlag im
Plattform-Admin-Formular. Quelle: `DEFAULT_PRICING` in `lib/platformInvoices.ts` und der Fallback in
`platform_invoice_compute` bzw. `get_company_platform_pricing` (zuletzt
`supabase/migrations/20261203210000_extra_studio_fee_9.sql`, dort auch der Spalten-Standard von
`company_platform_pricing`). Alle Stellen müssen zusammenpassen; die öffentliche Preisliste auf der
Landing Page ebenso.

| Position | Feld | Listenpreis netto / Monat |
|---|---|---|
| Grundgebühr (inkl. 1 Studio) | `base_fee` | 22,00 € |
| Jedes weitere Studio | `extra_studio_fee` | 9,00 € (bis 02.12.2026: 19,00 €) |
| Aktive Person mit eigenem Beleg (Freiberufliche mit Gutschrift, Angestellte mit Tätigkeitsnachweis) | `freelancer_fee` | 2,50 € |
| Angestellte ohne Tätigkeitsnachweis (nur Lohnliste) | `employee_fee` | 1,25 € |
| Freigrenze für Freiberufliche (Netto vor Bearbeitungsgebühr-Abzug) | `freelancer_min_net` | 50,00 € (Plattform-Standard, `null` = Standard, `0` = keine Grenze) |

class-y rechnet derzeit als Kleinunternehmerin (§ 19 UStG) ohne USt ab; die Preise sind Endbeträge.

## Änderungen der Listenpreise

### 03.12.2026: weiteres Studio 9 € statt 19 €

Entschieden von jd am 03.12.2026. **Begründung:** Große Studios zahlen über die Personen-Gebühren
ohnehin mehr, weil sie mehr Trainer:innen haben. Ein hoher Aufpreis je Standort hätte sie zusätzlich
abgeschreckt und wäre gegenüber Wettbewerbern (oft Pauschalen für mehrere Standorte) schwer zu
erklären. Mit 9 € bleibt ein Standort günstig, der Personenanteil wächst mit der Größe mit.

Beispiele (Listenpreis netto/Monat, alle Personen mit Gutschrift zu 2,50 €, Angestellte ohne
Tätigkeitsnachweis zu 1,25 €):

| Beispiel | Studios | Freiberufliche | Angestellte | vorher (19 €) | neu (9 €) | Anteil Studios neu |
|---|---|---|---|---|---|---|
| Klein | 1 | 6 | 2 | 39,50 € | 39,50 € | 0 % |
| Mittel | 3 | 25 | 5 | 128,75 € | 108,75 € | 17 % |
| Groß | 8 | 80 | 20 | 380,00 € | 310,00 € | 20 % (vorher 35 %) |

**Wen es betrifft:** nur Firmen **ohne** eigene Zeile in `company_platform_pricing` (Fallback) und neue
Zeilen, die `extra_studio_fee` nicht ausdrücklich setzen (Spalten-Standard jetzt 9). Gespeicherte
Konditionen bleiben, wie sie sind; das Plattform-Formular schlägt für neue Firmen 9 € vor. Bereits
ausgestellte Rechnungen behalten ihre Beträge (Snapshot). Stand Prod 03.12.2026: alle Firmen haben eine
eigene Zeile, keine wird durch die Migration billiger oder teurer.

**Ankündigung:** Es ist eine Preissenkung; die 4-Wochen-Frist (AGB § 6 Abs. 5) schützt Kund:innen vor
Erhöhungen und muss hier nicht abgewartet werden. Gilt ab Einspielen der Migration für alle noch
nicht ausgestellten Monate.

**Bestandskunden:** Lag ihr vertraglicher Studio-Aufpreis über dem neuen Listenpreis, zahlen sie für
ein hinzugebuchtes Studio ebenfalls 9 € (jd, 03.12.2026). Umgesetzt direkt in ihrer Prod-Zeile
(`company_platform_pricing`), nicht per Migration (Kundenwerte gehören nicht ins Repo). Die bereits
versandten Verträge bleiben vorerst unverändert; die Abweichung ist zu ihren Gunsten.

## Zählregeln (`platform_invoice_active_people`, `platform_invoice_compute`)

- **Studios:** alle Studios der Firma, die bis Monatsende angelegt waren. Die Grundgebühr deckt das
  erste ab, jedes weitere kostet `extra_studio_fee`.
- **Freiberufliche:** jede aktive Kurs-Gutschrift ab Freigrenze zählt 1×. Eine eigene
  Koordinations-Gutschrift zählt nur als Fallback (1×), wenn die Person keine gezählte
  Kurs-Gutschrift hat. Vor Belegerstellung zählen Freiberufliche mit getrackten Kursen ab Freigrenze
  (Vorschau).
- **Angestellte:** ohne Freigrenze, jede Person mit Kursen oder Tätigkeitsnachweis, die im Monat
  nicht zugleich freiberuflich aktiv war. Mit Tätigkeitsnachweis kostet sie `freelancer_fee`, sonst
  `employee_fee`.
- Stornierte/ersetzte Belege zählen nicht.

## Rabatte und Abrechnungsstart

- `billing_start`: erster abzurechnender Monat. Rabatte greifen erst ab diesem Monat.
- `discount_percent` / `discount_label` / `discount_until`: erster Rabatt, optional befristet;
  `discount_base_only` = nur auf die Grundgebühr.
- `followup_discount_percent` / `followup_discount_label`: Rabatt nach Ablauf von `discount_until`.

## Bestandskunden-Ausnahmen

Abweichende Preise pro Firma stehen ausschließlich in `company_platform_pricing` (Prod) und werden
im Plattform-Bereich unter Firma › Preise gepflegt (`components/platform-invoices/pricing-card.tsx`).
Bestandskunden aus dem Legacy-Tool bekommen dort ihre Vertragskonditionen (niedrigere Grundgebühr,
niedrigerer Studio-Aufpreis, niedrigere Angestellten-Gebühr) und `billing_start` = Vertragsbeginn.
Die konkreten Werte stehen im jeweiligen Kundenvertrag (nicht im Repo).

Preisänderungen kündigt class-y mindestens vier Wochen vor Inkrafttreten zum Monatsbeginn an
(`docs/legal/agb.md` § 6 Abs. 5, gleichlautend in den Kundenverträgen).

## Hinweise an Firmen-Admins

Ändert ein Firmen-Admin etwas, das die class-y-Rechnung verändert, zeigt die App vorher den neuen
Preis und fragt nach (Ausnahme: neue Trainer:innen anlegen/einladen). Abgedeckt sind:

- **Weiteres Studio anlegen** (ab dem 2. Studio, wenn `extra_studio_fee` > 0): Hinweis im Formular
  und Bestätigungsdialog (`components/settings/studios-section.tsx`).
- **Tätigkeitsnachweise für Angestellte ein- oder ausschalten** (Einstellungen › Abrechnung,
  `components/settings/billing-settings-section.tsx`).
- **Beschäftigungsart wechseln** (freiberuflich ↔ angestellt), beim Bearbeiten der Vereinbarung und
  beim Annehmen eines Wechselwunschs (`components/person-panel.tsx`).

Kein Hinweis nötig beim Bearbeitungsgebühr-Abzug: die Freigrenze zählt das Netto vor Abzug.

Die Preise im Text kommen aus `useEffectiveCompanyPrices` (`hooks/usePlatformInvoices.ts`), also mit
den Konditionen und dem gerade gültigen Rabatt der Firma. Neue preisrelevante Einstellungen bekommen
denselben Hinweis.
