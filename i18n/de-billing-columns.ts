// Abrechnung › Freelancer dreispaltig (Offen | Erstellt | Überweisung) und die Admin-Seitenleiste
// „Kurs bearbeiten“. Eigene Datei, damit parallele Arbeiten an i18n/de.ts nicht kollidieren;
// eingebunden als t.billingColumns und t.editCourse.

export const billingColumnsDe = {
  colOpen: "Offen",
  colCreated: "Erstellt",
  colTransfer: "Überweisung",
  toCheck: "{count} zu prüfen",

  // Links: Zu prüfen, Korrekturen, Neu zu erstellen
  reviewTitle: "Zu prüfen",
  tagRequest: "Korrekturwunsch",
  reject: "Ablehnen",
  correct: "Korrigieren",
  correctionReady: "Korrektur steht unter „Korrekturen“ bereit.",
  profileLink: "Profil",
  correctionsTitle: "Korrekturen",
  correctionsEmpty: "Keine Änderungen an erstellten Gutschriften.",
  correctionsHint: "Storno der alten + neue Gutschrift, Prüffrist startet neu.",
  issueCorrections: "Korrekturen erstellen",
  freshTitle: "Neu zu erstellen",
  freshEmpty: "Alle mit Kursen haben eine Gutschrift.",
  issueFresh: "Gutschriften erstellen",
  tagFresh: "Neu",
  confirmFreshTitle: "{count} Gutschriften erstellen?",
  confirmFreshTitleOne: "1 Gutschrift erstellen?",
  confirmMail: "Die Trainer:innen haben {period} zum Prüfen. Wer Mails nicht abgeschaltet hat, bekommt eine Mail.",
  confirmDays: "{days} Tagen",
  confirmDaysOne: "1 Tag",
  confirmSum: "Summe · {count} Gutschriften",
  confirmSumOne: "Summe · 1 Gutschrift",
  confirmFreshButton: "{count} Gutschriften erstellen",
  confirmFreshButtonOne: "1 Gutschrift erstellen",
  confirmCorrectionsTitle: "{count} Korrekturen erstellen?",
  confirmCorrectionsTitleOne: "1 Korrektur erstellen?",
  confirmCorrectionsText: "Die alte Gutschrift wird storniert, die neue geht wieder in die Prüffrist.",
  confirmCorrectionsSum: "Summe · {count} Korrekturen",
  confirmCorrectionsSumOne: "Summe · 1 Korrektur",
  confirmCorrectionsButton: "{count} Korrekturen erstellen",
  confirmCorrectionsButtonOne: "1 Korrektur erstellen",

  // Mitte: erstellte Gutschriften
  filterLabel: "Nach Status filtern",
  all: "Alle",
  status: {
    open: "In Prüfung",
    correction_requested: "Korrekturwunsch",
    released: "Zur Zahlung freigegeben",
    approved: "Freigegeben",
    paid: "Bezahlt",
    cancelled: "Storniert",
  },
  headPerson: "Person · Nummer",
  approveTitle: "Gutschrift jetzt freigeben?",
  approveText:
    "{name} hat die Prüfung noch nicht abgeschlossen (Prüffrist bis {date}). Die Gutschrift geht sofort in die Auszahlung. Korrekturwünsche bleiben möglich.",
  approveTextNoDate:
    "{name} hat die Prüfung noch nicht abgeschlossen. Die Gutschrift geht sofort in die Auszahlung. Korrekturwünsche bleiben möglich.",
  approveConfirm: "Freigeben",
  approveNow: "Jetzt freigeben",
  createdEmpty: "Für diesen Monat gibt es noch keine Gutschriften.",
  noMatches: "Keine Treffer.",

  // Rechts: Überweisung
  transfer: {
    ready: "Bereit zur Überweisung",
    recipients: "an {count} Empfänger:innen",
    recipientsOne: "an 1 Empfänger:in",
    noRecipients: "keine Empfänger:innen",
    from: "von {name} · {iban}",
    changePayer: "ändern",
    changePayerTitle: "Auftraggeberkonto in Einstellungen › Firma › Bank ändern",
    legendPaid: "Bezahlt",
    legendReady: "Bereit",
    legendReview: "Noch in Prüfung",
    showInList: "In der Liste zeigen",
    sepa: "SEPA-Datei",
    csv: "CSV",
    markPaid: "Als bezahlt markieren",
    reviewHint: "Gutschriften in Prüfung kommen dazu, sobald sie freigegeben oder zur Zahlung freigegeben sind.",
    execution: "Ausführung am",
    sepaTitle: "SEPA-Datei erstellen",
    sepaSummary: "{count} Überweisungen · {amount}",
    sepaSummaryOne: "1 Überweisung · {amount}",
    sepaFrom: "Auftraggeber-Konto: {name} · {iban}",
    sepaCreate: "Datei erstellen",
    excluded: "Nicht enthalten: {names}",
  },

  // Korrekturwunsch ablehnen
  rejectTitle: "Korrekturwunsch ablehnen?",
  rejectText: "Die Gutschrift von {name} bleibt unverändert und wird freigegeben. {name} bekommt eine Mail.",
  rejectCommentLabel: "Kommentar an {name}",
  optional: "(optional)",
  rejectPlaceholder: "z. B. Der Kurs am 14.10. wurde laut Anwesenheitsliste von Anna gegeben.",
  rejectConfirm: "Ablehnen",

  // Nachmeldungen: Kurse aus einem vergangenen Monat mit der nächsten Gutschrift abrechnen
  late: {
    defer: "Auf nächste Gutschrift",
    deferTitle: "Auf die nächste Gutschrift?",
    deferText:
      "Die noch nicht abgerechneten Kurse von {name} aus {month} werden mit der nächsten Gutschrift abgerechnet, die für {name} noch nicht erstellt ist. Dort stehen sie als Nachmeldung.",
    deferConfirm: "Auf nächste Gutschrift",
    deferred: "{count} Kurse von {name} werden mit der Gutschrift für {month} abgerechnet.",
    deferredOne: "1 Kurs von {name} wird mit der Gutschrift für {month} abgerechnet.",
    tag: "Nachmeldung",
    details: "davon {count} Nachmeldungen aus {months}",
    detailsOne: "davon 1 Nachmeldung aus {months}",
    undo: "Nachmeldung zurücknehmen",
    undone: "Nachmeldung von {name} zurückgenommen: Die Kurse stehen wieder in ihrem eigenen Monat.",
  },
  rejected: "Abgelehnt und freigegeben.",
  rejectedWithComment: "Abgelehnt, Kommentar gesendet.",
  approved: "Freigegeben.",

  // Monatswahl
  monthDotOpen: "Noch etwas offen",
  monthDotDone: "Fertig",

  // Abrechnung › Angestellte (Tätigkeitsnachweise): Abweichungen von den Gutschrift-Texten oben
  statement: {
    correctionsEmpty: "Keine Änderungen an erstellten Nachweisen.",
    correctionsHint: "Neue Version des Nachweises, Prüffrist startet neu.",
    freshEmpty: "Alle mit Kursen haben einen Nachweis.",
    issueFresh: "Nachweise erstellen",
    confirmFreshTitle: "{count} Nachweise erstellen?",
    confirmFreshTitleOne: "1 Nachweis erstellen?",
    confirmMail: "Die Angestellten haben {period} zum Prüfen. Wer Mails nicht abgeschaltet hat, bekommt eine Mail.",
    confirmSum: "Summe · {count} Nachweise",
    confirmSumOne: "Summe · 1 Nachweis",
    confirmFreshButton: "{count} Nachweise erstellen",
    confirmFreshButtonOne: "1 Nachweis erstellen",
    confirmCorrectionsText: "Der Nachweis bekommt eine neue Version, die wieder in die Prüffrist geht.",
    approveTitle: "Nachweis jetzt freigeben?",
    approveText:
      "{name} hat die Prüfung noch nicht abgeschlossen (Prüffrist bis {date}). Der Nachweis geht sofort an die Lohnabrechnung. Korrekturwünsche bleiben möglich.",
    approveTextNoDate:
      "{name} hat die Prüfung noch nicht abgeschlossen. Der Nachweis geht sofort an die Lohnabrechnung. Korrekturwünsche bleiben möglich.",
    createdEmpty: "Für diesen Monat gibt es noch keine Nachweise.",
    rejectText: "Der Nachweis von {name} bleibt unverändert und wird freigegeben. {name} bekommt eine Mail.",
  },

  // Rechts unter Angestellte: Lohnliste
  colPayroll: "Lohnliste",
  payroll: {
    title: "Lohnliste",
    persons: "{count} Personen",
    personsOne: "1 Person",
    noPersons: "keine Personen",
    showAll: "Alle Nachweise in der Liste zeigen",
  },
};

export const editCourseDe = {
  title: "Kurs bearbeiten",
  edit: "Bearbeiten",
  description: "Änderungen an einem eingetragenen Kurs.",
  descriptionRequest: "Aus dem Korrekturwunsch zu {number}",
  descriptionRequestNoNumber: "Aus einem Korrekturwunsch",
  requestFrom: "Korrekturwunsch von {name} · {date}",
  otherCourse: "Anderen Kurs wählen",
  pickTitle: "Welcher Kurs ist betroffen?",
  pickPerson: "Kurse von {name}",
  pickDay: "Alle Kurse am Tag",
  pickEmpty: "Keine eingetragenen Kurse.",
  overdueResolve: "Erledigen",
  nobody: "Ohne Trainer:in",
  notCompleted: "Hier lassen sich nur gegebene Kurse bearbeiten.",
  unknownPerson: "Unbekannte Person",
  planHint: "Termin aus dem Kursplan: Datum und Studio kommen aus dem Plan.",
  billingHint: "Ist der Monat schon abgerechnet, erscheint die Änderung danach in der Abrechnung unter „Korrekturen“.",
  save: "Speichern",
  errors: {
    plan_course_locked: "Bei Terminen aus dem Kursplan bleiben Datum und Studio, wie sie sind.",
    session_not_completed: "Hier lassen sich nur gegebene Kurse bearbeiten.",
    session_not_found: "Den Kurs gibt es nicht mehr.",
    studio_not_found: "Das Studio gehört nicht zu dieser Firma.",
    team_teach_invalid: "Dieselbe Person kann nicht zweimal mitgeben.",
  },
};
