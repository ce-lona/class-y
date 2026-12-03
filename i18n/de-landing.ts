// Startseite für Besucher:innen ohne Anmeldung (components/landing/home-page.tsx). Eigene Datei,
// damit parallele Arbeiten an i18n/de.ts nicht kollidieren; eingebunden als t.landing.
// Preise stehen nicht hier, sondern kommen aus DEFAULT_PRICING (lib/platformInvoices.ts).
// Platzhalter in {…} werden beim Rendern ersetzt.

export const landingDe = {
  // Angemeldet ohne eigenen Bereich, Footer auch auf Login und Rechtstexten
  footerCopyright: "© 2026 class-y",
  trainerWelcomeTitle: "Willkommen bei class-y",
  trainerWelcomeText:
    "Deine Kursübersicht ist bald da. Pflege bis dahin deine Stammdaten oder prüfe offene Angebote in deinem Profil.",
  openSettings: "Zum Profil",

  // Kopfzeile
  navLabel: "Abschnitte",
  navVideo: "Video",
  navInsights: "Einblicke",
  navTrainers: "Für Trainer:innen",
  navPricing: "Preise",
  navFaq: "Fragen",
  demoCta: "Demo-Termin anfragen",

  // Hero
  eyebrow: "Für Gyms, Studios und ihre Trainer:innen",
  headline: "Kurse planen, erfassen, abrechnen.",
  headlineAccent: "Alles in einem Tool.",
  lead: "Trainer:innen tragen ihre Kurse direkt nach der Stunde am Handy ein. Studios sehen alles auf einen Blick und erstellen Gutschriften automatisch, Monat für Monat.",
  watchVideo: "Video ansehen",
  trainerNote: "Du bist Trainer:in und hast eine Einladung bekommen?",
  trainerNoteLink: "Hier anmelden",

  // Leiste unter dem Hero
  stripInstall: "Als App installierbar, ohne App Store",
  stripStudios: "Alle Studios einer Firma in einer Übersicht",
  stripCreditNotes: "Gutschriften als PDF, automatisch",
  stripCovers: "Vertretungen ohne Sonderfall",

  // Video
  videoKicker: "class-y in einer Minute",
  videoTitle: "Vom Kurs zur Gutschrift, einmal durch",
  videoText:
    "Wie Trainer:innen eintragen, Studios den Überblick behalten und die Abrechnung fast von selbst entsteht.",
  videoAria:
    "Werbevideo: class-y in einer Minute. Ohne Sprache, mit Musik und Texteinblendungen: Trainer:innen tragen Kurse am Handy ein, Studios sehen alles im Überblick, Gutschriften entstehen automatisch.",
  videoMeta: "Mit Musik, ohne Sprecher:in. Startet erst, wenn du auf Play drückst.",

  // Einblicke (echte Screens mit Demo-Daten)
  insightsKicker: "Einblicke",
  insightsTitle: "So sieht class-y aus",
  insightsText: "Am Desktop für die Kurskoordination, am Handy für Trainer:innen.",
  galleryLabel: "Ansicht wählen",
  galleryStudios: "Für Studios",
  galleryTrainers: "Für Trainer:innen",
  shotStudioOverviewTitle: "Übersicht",
  shotStudioOverviewText:
    "Was heute läuft, was diese Woche erfasst ist und was geprüft werden muss.",
  shotStudioOverviewAlt: "Übersicht für Studios: Begrüßung, Zu prüfen, Diese Woche, Heute",
  shotStudioBillingTitle: "Abrechnung",
  shotStudioBillingText:
    "Gutschriften erstellen, Korrekturwünsche klären und die Sammelüberweisung als SEPA-Datei.",
  shotStudioBillingAlt: "Abrechnung: Offen, Erstellt, Überweisung",
  shotTrainerDesktopTitle: "Übersicht am Desktop",
  shotTrainerDesktopText:
    "Diese Woche, was zu erledigen ist, offene Vertretungen und die eigene Abrechnung.",
  shotTrainerDesktopAlt: "Übersicht für Trainer:innen am Desktop",
  shotLogCourseTitle: "Kurs eintragen",
  shotLogCourseText: "Kurs antippen, Teilnehmer:innen eintragen, speichern.",
  shotLogCourseAlt: "Kurs eintragen am Handy",
  shotMyCoursesTitle: "Meine Kurse",
  shotMyCoursesText: "Was ansteht, was zu bestätigen ist und offene Vertretungen zum Übernehmen.",
  shotMyCoursesAlt: "Meine Kurse am Handy",
  shotCreditNoteTitle: "Gutschrift prüfen",
  shotCreditNoteText: "Betrag ansehen, freigeben oder Korrektur anfordern, direkt am Handy.",
  shotCreditNoteAlt: "Gutschrift prüfen am Handy",

  // Nutzen
  benefitsKicker: "Nutzen",
  benefitsTitle: "Weniger Zettel, weniger Nachfragen",
  benefitStudiosTitle: "Für Studios",
  benefitStudiosSub: "Für Inhaber:innen, Kurskoordination und Buchhaltung.",
  benefitStudios1: "Kurspläne für alle Studios, Änderungen mit sauberer Historie",
  benefitStudios2: "Sehen, welche Kurse erfasst, offen oder überfällig sind",
  benefitStudios3: "Gutschriften für Freelancer:innen automatisch erstellen",
  benefitStudios4: "Vereinbarungen, Stammdaten und Dokumente an einem Ort",
  benefitTrainersTitle: "Für Trainer:innen",
  benefitTrainersSub: "Für alle, die Kurse geben, angestellt oder freiberuflich.",
  benefitTrainers1: "Kurs in Sekunden eintragen, gleich nach der Stunde",
  benefitTrainers2: "Vertretungen sehen und mit einem Tipp übernehmen",
  benefitTrainers3: "Gutschriften prüfen und freigeben, ohne Papier",
  benefitTrainers4: "Als App auf dem Home-Bildschirm, ohne App Store",

  // Für Trainer:innen
  trainerKicker: "Willkommen",
  trainerTitle: "Du bist Trainer:in? So einfach geht’s",
  trainerText:
    "Schön, dass du da bist. Dein Studio hat dich eingeladen, in drei kurzen Schritten bist du startklar.",
  step1Title: "Einladung annehmen",
  step1Text: "Öffne den Link aus der E-Mail deines Studios und lege dein Passwort fest.",
  step2Title: "Profil ergänzen",
  step2Text:
    "Name, Adresse und Bankverbindung einmal eintragen. Deine Vereinbarung siehst du im Profil.",
  step3Title: "Kurse eintragen",
  step3Text:
    "Nach jeder Stunde den Kurs kurz bestätigen. Tipp: class-y zum Home-Bildschirm hinzufügen.",
  trainerNoInvite: "Keine Einladung bekommen? Frag kurz in deinem Studio nach.",

  // Preise
  pricingKicker: "Preise",
  pricingTitle: "Du zahlst nur, was du nutzt",
  pricingText:
    "Ab {base} im Monat: eine Grundgebühr pro Firma, dazu ein kleiner Betrag je Person, die im Monat abgerechnet wird.",
  priceListTitle: "Listenpreise pro Monat",
  priceBase: "Grundgebühr",
  priceBaseHint: "inklusive 1 Studio",
  priceStudio: "Jedes weitere Studio",
  priceStudioHint: "ab dem {n}. Studio kostenlos",
  pricePerson: "Je Person mit eigenem Beleg",
  pricePersonHint: "Freiberufliche mit Gutschrift, Angestellte mit Tätigkeitsnachweis",
  priceEmployee: "Je angestellte Person ohne Tätigkeitsnachweis",
  priceEmployeeHint: "nur in der Lohnliste",
  priceNoteMinNet:
    "Freiberufliche zählen erst ab {amount} Gutschrift im Monat. Wer weniger oder gar nicht unterrichtet, kostet nichts.",
  priceNoteVat:
    "Endpreise: class-y ist Kleinunternehmerin nach § 19 UStG, es kommt keine Umsatzsteuer dazu.",
  priceNoteCancel: "Ohne andere Vereinbarung monatlich kündbar, mit vier Wochen Frist zum Monatsende.",
  priceNoteChanges: "Preisänderungen kündigen wir mindestens vier Wochen vorher an.",

  // Preisrechner
  calcTitle: "Was kostet es für dein Studio?",
  calcStudios: "Studios",
  calcStudiosHint: "Standorte deiner Firma",
  calcFreelancers: "Freiberufliche Trainer:innen",
  calcFreelancersHint: "mit mindestens {amount} Gutschrift im Monat",
  calcEmployeesDoc: "Angestellte mit Tätigkeitsnachweis",
  calcEmployeesDocHint: "z. B. Minijob mit Nachweis-PDF",
  calcEmployees: "Angestellte ohne Tätigkeitsnachweis",
  calcEmployeesHint: "nur Lohnliste",
  calcLess: "Weniger: {label}",
  calcMore: "Mehr: {label}",
  calcFee: "Verwaltungspauschale weitergeben?",
  calcFeeHint: "Optional: ein fester Betrag, der von jeder Gutschrift abgezogen wird",
  calcFeeNo: "Nein",
  calcFeeYes: "Ja",
  calcFeeAmount: "Betrag je Gutschrift",
  calcFeeAmountHint: "pro Person und Monat, frei wählbar",
  calcPerMonth: "pro Monat, Endpreis",
  calcLineBase: "Grundgebühr inkl. 1 Studio",
  calcLineStudiosOne: "{n} weiteres Studio",
  calcLineStudios: "{n} weitere Studios",
  calcLineFreeStudiosOne: "{n} weiteres Studio kostenlos",
  calcLineFreeStudios: "{n} weitere Studios kostenlos",
  calcLinePeopleOne: "{n} Person mit Beleg",
  calcLinePeople: "{n} Personen mit Beleg",
  calcLineEmployees: "{n} Angestellte ohne Nachweis",
  calcCovered: "Davon über Verwaltungspauschalen gedeckt",
  calcRemaining: "Verbleibende Kosten fürs Studio",

  // Demo
  demoKicker: "Demo",
  demoTitle: "Lass dir class-y in 30 Minuten zeigen",
  demoText:
    "Wir schauen gemeinsam auf dein Studio: Kurspläne, Trainer:innen und Abrechnung. Unverbindlich, online oder am Telefon.",
  demoItem1: "Live-Einblick mit Demo-Daten",
  demoItem2: "Wie der Umstieg von Listen und Excel abläuft",
  demoItem3: "Antworten auf deine Fragen, auch zu Preisen",
  contactAltText: "Lieber direkt schreiben? {email}",

  // Kontaktformular (#kontakt)
  formTopic: "Worum geht es?",
  formTopicDemo: "Demo-Termin",
  formTopicQuestion: "Allgemeine Frage",
  formName: "Dein Name",
  formCompany: "Studio / Firma",
  formEmail: "E-Mail",
  formPhone: "Telefon",
  formOptional: "(optional)",
  formStudios: "Wie viele Studios?",
  formStudioCounts: { "1": "1", "2-3": "2–3", "4-9": "4–9", "10+": "10 oder mehr" },
  formPreferredTime: "Wunschtermin",
  formPreferredTimePlaceholder: "z. B. Di oder Do vormittags",
  formMessage: "Nachricht",
  formMessagePlaceholderDemo: "z. B. Anzahl Trainer:innen, was dir wichtig ist",
  formMessagePlaceholderQuestion: "Deine Frage",
  formPrivacyBefore: "Wir nutzen deine Angaben nur, um dir zu antworten. Mehr in der",
  formPrivacyLink: "Datenschutzerklärung",
  formPrivacyAfter: ".",
  formSubmitDemo: "Demo-Termin anfragen",
  formSubmitQuestion: "Frage senden",
  formSending: "Wird gesendet…",
  formSuccessTitle: "Danke, wir melden uns!",
  formSuccessText: "Deine Nachricht ist bei uns angekommen. Wir antworten dir per E-Mail.",
  formNameRequired: "Bitte gib deinen Namen an.",
  formCompanyRequired: "Bitte gib dein Studio oder deine Firma an.",
  formEmailInvalid: "Bitte gib eine gültige E-Mail-Adresse an.",
  formMessageRequired: "Bitte schreib uns deine Frage.",
  formMessageTooLong: "Die Nachricht ist zu lang.",
  formErrorRateLimited: "Du hast gerade schon mehrere Anfragen geschickt. Bitte versuch es in einer Stunde noch einmal.",
  formErrorInvalid: "Bitte prüf deine Angaben und versuch es noch einmal.",
  formErrorGeneric: "Das hat leider nicht geklappt. Bitte versuch es später noch einmal oder schreib direkt an {email}.",

  // Fragen
  faqTitle: "Häufige Fragen",
  faq1Q: "Muss ich eine App aus dem App Store laden?",
  faq1A:
    "Nein. class-y läuft im Browser und lässt sich als App auf den Home-Bildschirm legen. Auf dem iPhone über Safari „Teilen“ → „Zum Home-Bildschirm“, auf Android direkt über den Hinweis im Browser.",
  faq2Q: "Wie bekomme ich als Trainer:in Zugang?",
  faq2A: "Dein Studio lädt dich per E-Mail ein. Über den Link legst du dein Passwort fest und bist drin.",
  faq3Q: "Funktioniert class-y mit mehreren Studios?",
  faq3A:
    "Ja. Eine Firma kann mehrere Studios anlegen. Trainer:innen mit Vereinbarung können an allen Studios der Firma eingesetzt werden.",
  faq4Q: "Können auch angestellte Trainer:innen class-y nutzen?",
  faq4A:
    "Ja. Kurse werden für alle erfasst. Gutschriften entstehen für Freelancer:innen, für Angestellte gibt es eine Übersicht für die Lohnabrechnung.",

  // Abschluss
  finalTitle: "Bereit, den Überblick zu behalten?",
  finalText: "Wir zeigen dir class-y gern an deinem Beispiel.",
  languageLabel: "Sprache",
};
