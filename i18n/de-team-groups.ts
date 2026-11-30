// Personal (Company-Admins) als eine gruppierte Liste ohne Tabs: „Zu prüfen“, „Warten auf andere“,
// „Alle weiteren“, Archiv eingeklappt. Dazu die Personen-Punkte in der Übersicht. Eigene Datei, damit
// parallele Arbeiten an i18n/de.ts nicht kollidieren; eingebunden als t.teamGroups.

export const teamGroupsDe = {
  subtitle: "Alle Personen deiner Firma mit Beschäftigungsart und Vergütung.",
  roleAll: "Alle",
  roleFilterLabel: "Nach Rolle filtern",
  rolePills: {
    company_admin: "Admins",
    coordinator: "Kurskoordination",
    bookkeeper: "Buchhaltung",
    trainer: "Trainer:innen",
  },
  cols: {
    name: "Name",
    role: "Rolle",
    employment: "Art",
    rate: "Satz",
    studios: "Studios",
    action: "Aktion",
  },
  export: "Exportieren",
  groups: {
    todo: { title: "Zu prüfen", hint: "freigeben, prüfen, bestätigen" },
    wait: { title: "Warten auf andere", hint: "Annahme oder Stammdaten" },
    team: { title: "Alle weiteren", hint: "" },
  },
  archive: "{count} beendete Vereinbarungen",
  archiveOne: "1 beendete Vereinbarung",
  adminLine: "Verwaltet die ganze Firma",
  bookkeeperLine: "Liest Gutschriften und Abrechnungen",
  coordinatorLine: "Koordiniert {studios}",
  empty: "Niemand passt zu diesen Filtern.",
  bookkeepersTitle: "Buchhaltung verwalten",
  reasons: {
    approval: "Freigabe angefragt",
    approvalWaiting: "Freigabe beim Firmen-Admin",
    request: "Änderung der Beschäftigungsart beantragt",
    unresolved: "Beschäftigungsart offen",
    unresolvedWaiting: "Beschäftigungsart offen",
    offerOpen: "Angebot nicht angenommen",
    gaps: "Stammdaten fehlen",
    confirm: "Stammdaten noch nicht bestätigt",
    reconfirm: "Stammdaten geändert",
    supplier: "Abrechnungsnr. fehlt",
    ended: "Beendet",
    declined: "Abgelehnt",
    ready: "Abrechnungsbereit",
  },
  overview: {
    // Eine Karte in der Übersicht: jede Person mit ihrem konkreten Grund, Klick öffnet das Personen-Panel.
    people: "{count} Personen zu prüfen",
    peopleOne: "1 Person zu prüfen",
    more: "+{count} weitere",
    blocks: "Hält die Gutschrift an",
    blocksHint: "Bei markierten Personen gibt es keine Gutschrift, bis es erledigt ist.",
  },
};
