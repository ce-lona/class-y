# Preislogik class-y (intern)

Wie die monatliche class-y-Rechnung an Firmen (`platform_invoices`) berechnet wird und wo
Abweichungen pro Firma liegen. Kundenspezifische Preise und Verträge stehen bewusst **nicht**
im Repo (siehe `AGENTS.md`), sondern nur in der Prod-Datenbank (`company_platform_pricing`) und
in den Vertragsunterlagen außerhalb von Git.

## Listenpreise (Standard)

Gelten für jede Firma ohne eigene Zeile in `company_platform_pricing` und sind der Vorschlag im
Plattform-Admin-Formular. Quelle: `DEFAULT_PRICING` in `lib/platformInvoices.ts` und der Fallback in
`platform_invoice_compute` (`supabase/migrations/20261201230000_platform_invoice_rules_and_numbers.sql`).
Beide Stellen müssen zusammenpassen.

| Position | Feld | Listenpreis netto / Monat |
|---|---|---|
| Grundgebühr (inkl. 1 Studio) | `base_fee` | 22,00 € |
| Jedes weitere Studio | `extra_studio_fee` | 19,00 € |
| Aktive Person mit eigenem Beleg (Freiberufliche mit Gutschrift, Angestellte mit Tätigkeitsnachweis) | `freelancer_fee` | 2,50 € |
| Angestellte ohne Tätigkeitsnachweis (nur Lohnliste) | `employee_fee` | 1,25 € |
| Freigrenze für Freiberufliche (Netto vor Bearbeitungsgebühr-Abzug) | `freelancer_min_net` | 50,00 € (Plattform-Standard, `null` = Standard, `0` = keine Grenze) |

class-y rechnet derzeit als Kleinunternehmerin (§ 19 UStG) ohne USt ab; die Preise sind Endbeträge.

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
