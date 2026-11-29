// Übersicht als Begrüßungsseite: Gruß je nach Tageszeit, ein Satz zum Stand, Kennzahlen als Pills,
// Spalten „Zu prüfen“, „Diese Woche“, „Heute“. Eigene Datei, damit parallele Arbeiten an i18n/de.ts
// nicht kollidieren; eingebunden als t.overviewHome.

export const overviewHomeDe = {
  hello: {
    morning: "Guten Morgen, {name}",
    day: "Hallo, {name}",
    evening: "Guten Abend, {name}",
  },
  helloNoName: {
    morning: "Guten Morgen",
    day: "Hallo",
    evening: "Guten Abend",
  },

  // Satz zum Stand; Zahlen in {…} werden fett
  allDone: "Alles erledigt, nichts wartet auf dich.",
  weekStatus: "Diese Woche sind {done} von {total} Kursen erfasst",
  weekNothingOverdue: ", nichts ist überfällig.",
  weekOverdueOne: ", {count} Kurs ist überfällig.",
  weekOverdue: ", {count} Kurse sind überfällig.",
  weekEmpty: "Diese Woche sind keine Kurse geplant.",
  todayAheadOne: "Heute steht noch {count} Kurs an.",
  todayAhead: "Heute stehen noch {count} Kurse an.",
  todayOpenOne: "Von heute fehlt noch {count} Eintrag.",
  todayOpen: "Von heute fehlen noch {count} Einträge.",

  pillCompleted: "{done} von {total} erfasst",

  reviewTitle: "Zu prüfen",
  reviewEmptyTitle: "Nichts offen",
  reviewEmptyText: "Kurse, Verträge und Gutschriften sind geprüft.",

  weekTitle: "Diese Woche",
  weekDone: "von {total} Kursen erfasst",
  legendCompleted: "Erfasst",
  legendOpen: "{count} noch offen",
  legendOverdue: "{count} überfällig",
  legendCancelled: "{count} abgesagt",
  overdueLabel: "Überfällig",
  overdueNone: "Alles nachgetragen",
  overdueSome: "Vergangene Termine ohne Eintrag",
  substitutionsLabel: "Vertretungen",
  substitutionsHint: "Von anderen Trainer:innen gegeben",
  openSubsTitle: "Ausgeschrieben, noch niemand hat übernommen",
  openSubsBadge: "Offen",

  todayTitle: "Heute",
  allCourses: "Alle Kurse",
  todayNext: "Als Nächstes: {course} um {time}, {studio}",
  todayOpenFootOne: "1 Kurs von heute wartet noch auf den Eintrag.",
  todayOpenFoot: "{count} Kurse von heute warten noch auf den Eintrag.",
  todayAllDone: "Alle Kurse von heute sind erfasst.",
};
