// Texte für Firmenstammdaten und class-y-Rechnungen. Eigene Datei, damit parallele Branches
// in i18n/de.ts nicht kollidieren; eingebunden als t.companyMasterData / t.platformInvoices.

export const companyMasterDataDe = {
  title: "Firmenstammdaten",
  hint: "Erscheinen auf den Rechnungen von class-y an eure Firma. Alle Felder sind optional.",
  hintPlatform: "Firmierung, Register, Steuer, Kontakt und Bank der Firma.",
  sectionLegal: "Firmierung und Register",
  sectionTax: "Steuer",
  sectionContact: "Kontakt",
  sectionBank: "Bankverbindung",
  legalName: "Firmierung (vollständig)",
  legalNamePlaceholder: "z. B. bene System GmbH",
  legalForm: "Rechtsform",
  legalFormPlaceholder: "z. B. GmbH",
  registerCourt: "Registergericht",
  registerCourtPlaceholder: "z. B. Amtsgericht Münster",
  registerNumber: "Registernummer",
  registerNumberPlaceholder: "z. B. HRB 12345",
  managingDirectors: "Geschäftsführung / Vertretung",
  managingDirectorsPlaceholder: "z. B. Max Mustermann (Geschäftsführer)",
  vatId: "USt-IdNr.",
  vatIdPlaceholder: "z. B. DE123456789",
  vatIdInvalid: "Bitte eine gültige USt-IdNr. eingeben (z. B. DE123456789).",
  taxNumber: "Steuernummer",
  invoiceEmail: "E-Mail für Rechnungen",
  invoiceEmailInvalid: "Bitte eine gültige E-Mail-Adresse eingeben.",
  phone: "Telefon",
  iban: "IBAN",
  ibanInvalid: "Diese IBAN ist ungültig.",
  bic: "BIC",
  bicInvalid: "Bitte eine gültige BIC eingeben (8 oder 11 Zeichen).",
  bankName: "Bank",
  studioCode: "Kürzel der Firma",
  studioCodeHint: "Optional, z. B. BFCN oder BFMS. 2 bis 10 Buchstaben oder Ziffern.",
  studioCodeInvalid: "2 bis 10 Buchstaben oder Ziffern.",
  saved: "Firmenstammdaten gespeichert.",
  saveError: "Konnte nicht gespeichert werden. Bitte prüfe IBAN, BIC und USt-IdNr.",
} as const;

export const platformInvoicesDe = {
  navCompany: "class-y-Rechnungen",
  navPlatform: "Rechnungen",

  // Company-Ansicht
  companyTitle: "Rechnungen von class-y",
  companySubtitle: "Die monatlichen Rechnungen für die Nutzung von class-y. Zum Herunterladen als PDF.",
  companyEmpty: "Noch keine Rechnungen vorhanden.",
  noAccess: "Rechnungen sehen nur Firmen-Admins und die Buchhaltung.",

  // Spalten / Felder
  number: "Rechnungsnr.",
  period: "Leistungszeitraum",
  issueDate: "Rechnungsdatum",
  dueDate: "Fällig am",
  total: "Betrag",
  status: "Status",
  statusIssued: "Offen",
  statusPaid: "Bezahlt",
  statusCancelled: "Storniert",
  kindCancellation: "Storno",
  downloadPdf: "PDF",
  paidOn: "Bezahlt am {date}",

  // Plattform-Ansicht
  platformTitle: "Rechnungen an die Firmen",
  platformSubtitle:
    "Nutzungsgebühr je Firma und Monat. Rechnungen werden nur hier ausgestellt, es geht keine Mail raus.",
  monthLabel: "Monat",
  overviewCompany: "Firma",
  overviewCounts: "Studios / Freiberufl. / Angest.",
  overviewPreview: "Vorschau",
  overviewInvoice: "Rechnung",
  overviewNoPricing: "Preise fehlen",
  preview: "Vorschau ansehen",
  issue: "Rechnung ausstellen",
  issueConfirm:
    "Rechnung für {company}, {month} über {total} ausstellen? Danach ist sie für die Firma im Portal sichtbar. Es wird keine Mail verschickt.",
  issued: "Rechnung ausgestellt. Sie ist jetzt für die Firma im Portal sichtbar.",
  cancel: "Stornieren",
  cancelConfirm:
    "Rechnung {number} stornieren? Es wird eine Stornorechnung mit eigener Nummer erstellt. Danach kann der Monat neu abgerechnet werden.",
  markPaid: "Als bezahlt markieren",
  markUnpaid: "Wieder offen",
  allInvoices: "Alle Rechnungen",
  problems: {
    issuer_incomplete: "Deine Absenderdaten sind unvollständig (Name, Anschrift, Steuernummer).",
    recipient_address_incomplete: "Die Rechnungsanschrift der Firma fehlt.",
    pricing_missing: "Für diese Firma sind noch keine Preise hinterlegt.",
    before_billing_start: "Der Monat liegt vor dem Abrechnungsbeginn der Firma.",
    month_in_future: "Der Monat liegt in der Zukunft.",
    month_not_finished: "Der Monat läuft noch. Abrechnen geht ab dem 1. des Folgemonats.",
    already_issued: "Für diesen Monat gibt es schon eine Rechnung.",
  },
  errors: {
    generic: "Das hat nicht geklappt. Bitte versuche es erneut.",
    not_authorized: "Dafür fehlt dir die Berechtigung.",
    invoice_not_cancellable: "Diese Rechnung kann nicht storniert werden.",
    invoice_not_found: "Die Rechnung gibt es nicht mehr.",
    message_required: "Bitte beschreibe kurz, was korrigiert werden soll.",
    request_already_open: "Zu dieser Rechnung gibt es schon eine offene Anfrage.",
    request_not_found: "Die Anfrage ist schon erledigt.",
  },

  // Ausgestellt-Zustand in der Monatsübersicht (Plattform)
  issuedState: "Ausgestellt",
  issuedMeta: "{number} vom {date} · {total}",
  issuedLocked: "Der Monat ist für die Firma gesperrt. Änderungen, die die Zahl aktiver Personen verändern, gehen erst nach einem Storno.",
  viewPdf: "PDF ansehen",
  reissue: "Stornieren und neu ausstellen",
  reissueConfirm:
    "Rechnung {number} stornieren und sofort mit den aktuellen Daten und Preisen neu ausstellen ({total})? Es entstehen eine Stornorechnung und eine neue Rechnung, jeweils mit eigener Nummer.",
  reissued: "Storniert und neu ausgestellt. Die neue Rechnung ist für die Firma sichtbar.",
  cancelled: "Storniert. Der Monat ist wieder offen: Die Firma kann korrigieren, danach stellst du neu aus.",
  diffTitle: "Mit aktuellen Daten und Preisen",
  diffSame: "Mit den aktuellen Daten und Preisen käme derselbe Betrag heraus.",
  diffChanged: "Mit den aktuellen Daten und Preisen wären es {total} ({diff}).",
  diffPrevious: "Zuletzt storniert: {number} über {total}. Neu wären es {newTotal} ({diff}).",
  diffCounts: "Aktive Personen: {from} → {to}",
  countsShort: "{freelancers} freiberufl. / {employees} angest.",
  overviewRequestBadge: "Nachreichung angefragt",

  // Nachreichung (Plattform)
  requestsTitle: "Nachreichung angefragt",
  requestFrom: "Anfrage vom {date}",
  requestDone: "Erledigt",
  requestDecline: "Ablehnen",
  requestDeclinePrompt: "Kurze Antwort an die Firma (optional):",
  requestHint: "Stornierst du die Rechnung, gilt die Anfrage automatisch als erledigt.",

  // Nachreichung (Company)
  requestCorrection: "Nachreichung anfragen",
  requestTitle: "Nachreichung anfragen",
  requestDescription:
    "Der Monat ist abgerechnet. Beschreibe kurz, was noch fehlt oder falsch ist. Wir stornieren die Rechnung dann, du korrigierst, und danach kommt eine neue Rechnung.",
  requestLabel: "Was soll korrigiert werden?",
  requestPlaceholder: "z. B. Zwei Kurse von Anna im November fehlen noch.",
  requestSend: "Anfrage senden",
  requestSent: "Anfrage gesendet. Du siehst hier, sobald sie bearbeitet ist.",
  requestStatusOpen: "Nachreichung angefragt am {date}",
  requestStatusDone: "Nachreichung erledigt",
  requestStatusDeclined: "Nachreichung abgelehnt",
  requestResponse: "Antwort: {text}",

  // Monatssperre (Company)
  lockTitle: "Monat abgerechnet – Änderungen nur nach Rückfrage",
  lockBody:
    "Für {month} hat class-y die Rechnung {number} ausgestellt. Kurse, Belege und Verträge, die die Zahl aktiver Personen in diesem Monat verändern würden, sind gesperrt. Alles andere, z. B. Gutschriften für Trainer:innen mit Kursen, geht weiter.",
  lockBodyGeneral:
    "Für ausgestellte Monate sind Änderungen gesperrt, die die Zahl aktiver Personen verändern würden. Fehlt noch etwas, frag über „Nachreichung anfragen“ eine Korrektur an.",
  lockLink: "Nachreichung anfragen",
  lockError:
    "Dieser Monat ist schon abgerechnet. Die Änderung würde die class-y-Rechnung verändern. Bitte über „class-y-Rechnungen“ → „Nachreichung anfragen“ klären.",
  lockErrorTrainer:
    "Dieser Monat ist schon abgerechnet und kann nicht mehr geändert werden. Bitte wende dich an die Studioleitung.",

  // Positionen
  lines: {
    base: "Grundgebühr class-y inkl. 1 Studio",
    extra_studios: "Weitere Studios",
    freelancers: "Aktive Personen, freiberuflich",
    employees: "Aktive Personen, angestellt (Minijob, fest)",
    discount: "{label} {percent} %",
  },

  // Absenderin
  issuerTitle: "Deine Absenderdaten",
  issuerHint:
    "Stehen auf jeder Rechnung. Pflicht sind Name, Anschrift und Steuernummer oder USt-IdNr.",
  issuerName: "Name (Inhaberin)",
  issuerBusinessName: "Geschäftsbezeichnung",
  issuerEmail: "E-Mail",
  issuerPhone: "Telefon",
  issuerWebsite: "Website",
  issuerTaxNumber: "Steuernummer",
  issuerVatId: "USt-IdNr. (falls vorhanden)",
  issuerSmallBusiness: "Kleinunternehmerin nach § 19 UStG (keine Umsatzsteuer)",
  issuerAccountHolder: "Kontoinhaberin",
  issuerPrefix: "Präfix Rechnungsnummer",
  issuerPrefixHint: "Beispiel: {example}",
  issuerPaymentDays: "Zahlungsziel (Tage)",
  issuerSaved: "Absenderdaten gespeichert.",

  // Preise je Company
  pricingTitle: "Preise und Rabatt (class-y-Rechnung)",
  pricingHint:
    "Grundlage der monatlichen Rechnung. Erst mit gespeicherten Preisen kann eine Rechnung ausgestellt werden.",
  pricingNotConfigured: "Noch keine Preise gespeichert, es gelten die Listenpreise als Vorschlag.",
  baseFee: "Grundgebühr inkl. 1 Studio (€)",
  extraStudioFee: "Je weiteres Studio (€)",
  freelancerFee: "Je aktive freiberufliche Person (€)",
  employeeFee: "Je aktive angestellte Person (€)",
  billingStart: "Abrechnung ab Monat",
  discountLabel: "Bezeichnung Rabatt",
  discountPercent: "Rabatt (%)",
  discountUntil: "Rabatt bis einschließlich Monat",
  discountUntilHint: "Leer lassen für unbefristet.",
  followupLabel: "Bezeichnung Folgerabatt",
  followupPercent: "Folgerabatt danach (%)",
  pricingSaved: "Preise gespeichert.",

  // PDF
  pdf: {
    title: "Rechnung",
    cancellationTitle: "Stornorechnung",
    number: "Rechnungsnummer",
    date: "Rechnungsdatum",
    period: "Leistungszeitraum",
    customerCode: "Kundenkürzel",
    recipientVatId: "USt-IdNr. Empfänger",
    taxNumber: "Steuernummer",
    vatId: "USt-IdNr.",
    intro: "Für die Nutzung von class-y im Leistungszeitraum berechne ich Ihnen:",
    introCancellation: "Hiermit storniere ich die Rechnung {number} vom {date} vollständig.",
    colDescription: "Leistung",
    colQuantity: "Menge",
    colUnitPrice: "Einzelpreis",
    colAmount: "Betrag",
    subtotal: "Zwischensumme",
    total: "Rechnungsbetrag",
    smallBusiness: "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).",
    payment: "Bitte überweisen Sie den Betrag bis zum {date} unter Angabe der Rechnungsnummer.",
    bank: "Bankverbindung",
    accountHolder: "Kontoinhaberin",
    page: "Seite {page} von {pages}",
    contact: "Kontakt",
  },
} as const;

export const companyLogoDe = {
  title: "Firmenlogo",
  hint: "Erscheint oben rechts auf euren Gutschriften und Tätigkeitsnachweisen.",
  hintPlatform: "Erscheint oben rechts auf den Gutschriften und Tätigkeitsnachweisen dieser Firma.",
  empty: "Noch kein Logo hinterlegt.",
  upload: "Logo hochladen",
  replace: "Logo ersetzen",
  remove: "Logo entfernen",
  uploading: "Wird hochgeladen …",
  rules: "PNG, JPG oder WebP, höchstens 5 MB. Am besten ein Querformat mit hellem oder transparentem Hintergrund.",
  previewAlt: "Aktuelles Firmenlogo",
  saved: "Logo gespeichert.",
  removed: "Logo entfernt.",
  errors: {
    type: "Bitte eine PNG-, JPG- oder WebP-Datei wählen.",
    size: "Die Datei ist zu groß (höchstens 5 MB).",
    decode: "Das Bild konnte nicht gelesen werden.",
    generic: "Das hat nicht geklappt. Bitte erneut versuchen.",
  },
} as const;
