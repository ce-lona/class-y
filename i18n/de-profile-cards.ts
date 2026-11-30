// Profil (Trainer:innen): Stammdaten, Verträge und Benachrichtigungen als drei Cards auf einer
// Seite. Eigene Datei, damit parallele Arbeiten an i18n/de.ts nicht kollidieren; eingebunden als
// t.profileCards.

export const profileCardsDe = {
  subtitle: "Deine Stammdaten, Vereinbarungen und Benachrichtigungen.",

  masterTitle: "Stammdaten",
  edit: "Stammdaten bearbeiten",
  billingGroup: "Abrechnung",
  billingHint: "nur für dich",
  rowName: "Name",
  rowPhone: "Telefon",
  rowEmail: "E-Mail",
  emailHint: "Änderst du über den Login.",
  rowStreet: "Straße, Nr.",
  rowCity: "PLZ und Ort",
  rowCountry: "Land",
  rowTax: "§ 19 UStG",
  kleinunternehmer: "Kleinunternehmer",
  regularTax: "Regelbesteuert",
  rowIban: "IBAN",
  rowTaxNumber: "Steuernummer",
  rowVatId: "USt-IdNr.",
  vatIdPlaceholder: "optional",
  clearBilling: "Abrechnungsdaten leeren",
  clearBillingAsk: "IBAN, Steuernummer und USt-IdNr. leeren? Gelöscht wird erst beim Speichern.",
  yes: "Ja",
  billingSaveError: "Die Abrechnungsdaten konnten nicht gespeichert werden.",

  contractsTitle: "Vereinbarungen",
  openCount: "{count} offen",

  notifyTitle: "Benachrichtigungen",
  appTitle: "App",
  mailsTo: "Mails an {email}",
  mailDocumentReady: "Neue Gutschrift oder neuer Nachweis",
  mailDocumentReadyHint: "Sobald ein Beleg für dich ausgestellt ist.",
  mailReviewReminder: "Erinnerung am letzten Prüftag",
  mailReviewReminderHint: "Wenn eine Gutschrift oder ein Nachweis heute noch offen ist.",
  mailCorrection: "Korrekturwünsche und Kommentare",
  mailCorrectionHint: "Wenn Trainer:innen zu einem Beleg schreiben.",
  push: "Push nach Kursende",
  pushHint: "15 Min. nach Kursende, auf diesem Gerät.",
  pushUnavailable: "Auf diesem Gerät nicht verfügbar.",
  saved: "Gespeichert.",
} as const;
