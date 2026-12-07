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
  emailHint: "Mit dieser Adresse meldest du dich an.",
  changeEmail: "E-Mail ändern",
  emailPending: "Wartet auf Bestätigung: {email}",
  rowPassword: "Passwort",
  changePassword: "Passwort ändern",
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
  rowCompanyName: "Firmenname",
  companyNamePlaceholder: "optional, z. B. Muster GmbH",
  companyNameHint: "Nur wenn du über eine Firma abrechnest. Steht dann auf der Gutschrift über deinem Namen.",
  clearBilling: "Abrechnungsdaten leeren",
  clearBillingAsk: "Firmenname, IBAN, Steuernummer und USt-IdNr. leeren? Gelöscht wird erst beim Speichern.",
  yes: "Ja",
  billingSaveError: "Die Abrechnungsdaten konnten nicht gespeichert werden.",

  contractsTitle: "Vereinbarungen",
  openCount: "{count} offen",

  appTitle: "App",
  myData: "Meine Daten",
  newOffer: "Neue Vereinbarung",
  offersCount: "{count} Angebot offen",
  checkMissing: "Angaben fehlen",
  mailDocumentReadyOffTitle: "Gutschrift-Mails ausschalten?",
  mailDocumentReadyOffText:
    "Du erfährst dann nur in class-y von neuen Gutschriften und Nachweisen. Die Prüffrist läuft trotzdem ab Ausstellung. Schaust du nicht rein, wird die Gutschrift nach Ablauf ausgezahlt.",
  mailDocumentReadyOffConfirm: "Ausschalten",
  mailDocumentReadyOffCancel: "Abbrechen",
  saved: "Gespeichert.",
} as const;
