// Formatgruppen und Formate in Vereinbarungen (Benachrichtigungen Stufe 0, Prototyp
// design/prototypes/benachrichtigungen.html, Ansichten „Kursformate“ und „Vereinbarung“).
// Eigene Datei, eingebunden als t.formats.

export const formatsDe = {
  groups: {
    title: "Formatgruppen",
    add: "Gruppe",
    edit: "bearbeiten",
    empty: "Noch keine Gruppen. Gruppen fassen Kursformate zusammen, z. B. „Tanz“: Zumba, SH’BAM, Dance Fitness.",
    note: "Gruppen erscheinen in Vereinbarungen („ganze Gruppe“ zählt auch neue Formate) und im Filter der Trainer:innen für Ausschreibungen. In Kursplänen und der Abrechnung ändert sich nichts.",
    newTitle: "Formatgruppe anlegen",
    editTitle: "Formatgruppe bearbeiten",
    name: "Name",
    namePlaceholder: "z. B. Tanz",
    color: "Farbe",
    formats: "Formate",
    formatsHint: "Ein Format kann in mehreren Gruppen sein.",
    create: "Anlegen",
    save: "Speichern",
    cancel: "Abbrechen",
    delete: "Löschen",
    deleteTitle: "Gruppe löschen?",
    deleteHint: "Vereinbarungen mit der ganzen Gruppe behalten deren Formate einzeln.",
    nameRequired: "Bitte einen Namen eingeben.",
    nameTaken: "Diese Gruppe gibt es schon.",
    error: "Speichern hat nicht geklappt.",
    columnGroups: "Gruppen",
    count: "{count} Formate",
    countOne: "1 Format",
  },
  agreement: {
    field: "Formate",
    hint: "Was die Person unterrichtet. Gruppe angehakt = alle Formate darin, auch neue. Leer = alle Formate.",
    all: "Alle Formate",
    summary: "{count} Formate: {names}",
    summaryOne: "1 Format: {names}",
    wholeGroups: "Ganze Gruppe: {groups} · neue Formate dieser Gruppe kommen automatisch dazu",
    noReconfirm: "Änderungen an Formaten braucht die Person nicht neu zu bestätigen.",
    viaGroup: "Kommt über die Gruppe. Gruppe abwählen, um einzeln zu wählen.",
    ungrouped: "Ohne Gruppe",
  },
  plan: {
    conflictNotClearedFormat: "{name} ist für dieses Format nicht freigegeben",
  },
} as const;
