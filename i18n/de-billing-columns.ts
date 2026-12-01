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
  confirmFreshText: "Die Trainer:innen bekommen eine Mail und haben {days} Tage zum Prüfen.",
  confirmCorrectionsTitle: "{count} Korrekturen erstellen?",
  confirmCorrectionsTitleOne: "1 Korrektur erstellen?",
  confirmCorrectionsText: "Die alte Gutschrift wird storniert, die neue geht wieder in die Prüffrist.",

  // Mitte: erstellte Gutschriften
  filterLabel: "Nach Status filtern",
  searchOpen: "Suchen",
  searchClose: "Suche schließen",
  all: "Alle",
  status: {
    open: "In Prüfung",
    correction_requested: "Korrekturwunsch",
    approved: "Freigegeben",
    paid: "Bezahlt",
    cancelled: "Storniert",
  },
  headPerson: "Person · Nummer",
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
    legendPaid: "Bezahlt",
    legendReady: "Bereit",
    legendReview: "Noch in Prüfung",
    showInList: "In der Liste zeigen",
    sepa: "SEPA-Datei",
    csv: "CSV",
    markPaid: "Als bezahlt markieren",
    reviewHint: "Gutschriften in Prüfung kommen dazu, sobald sie freigegeben sind.",
    execution: "Ausführung am",
    excluded: "Nicht enthalten: {names}",
  },

  // Korrekturwunsch ablehnen
  rejectTitle: "Korrekturwunsch ablehnen?",
  rejectText: "Die Gutschrift von {name} bleibt unverändert und wird freigegeben. {name} bekommt eine Mail.",
  rejectCommentLabel: "Kommentar an {name}",
  optional: "(optional)",
  rejectPlaceholder: "z. B. Der Kurs am 14.10. wurde laut Anwesenheitsliste von Anna gegeben.",
  rejectConfirm: "Ablehnen",
  rejected: "Abgelehnt und freigegeben.",
  rejectedWithComment: "Abgelehnt, Kommentar gesendet.",
  approved: "Freigegeben.",

  // Monatswahl
  monthDotOpen: "Noch etwas offen",
  monthDotDone: "Fertig",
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
