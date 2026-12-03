// class-y Empfehlungsbonus: öffentliche Seite /empfehlungsbonus (auch Ziel des Buttons auf
// lonavel.com) und der einmalige Hinweis für Trainer:innen. Eigene Datei, eingebunden als t.referral.
// Platzhalter in {…} werden beim Rendern ersetzt.

export const referralDe = {
  pageTitle: "class-y Empfehlungsbonus",
  eyebrow: "Für Trainer:innen",
  headline: "class-y Empfehlungsbonus: {amount} für deine Empfehlung",
  lead: "Du kennst ein Studio, das class-y gut gebrauchen kann? Empfiehl uns weiter. Sobald das Studio class-y nach der Testphase nutzt und die erste Rechnung bezahlt hat, bekommst du {amount}, für jedes weitere neue Studio wieder.",
  recommendCta: "Studio empfehlen",
  recommendHint: "Per E-Mail an {email}",
  mailSubject: "Empfehlung für class-y",
  mailBody:
    "Hallo class-y-Team,\n\nich möchte euch ein Studio empfehlen.\n\nStudio:\nAnsprechperson (Name, E-Mail oder Telefon):\nMein Name:\n\nViele Grüße",
  stepsTitle: "So funktioniert es",
  steps: [
    { title: "Studio empfehlen", text: "Schreib uns kurz, welches Studio du empfiehlst, bevor es sich selbst bei uns meldet." },
    { title: "Studio startet mit class-y", text: "Nach der Testphase nutzt es class-y weiter und bezahlt seine erste Rechnung." },
    { title: "Du bekommst {amount}", text: "Per Überweisung, für jedes weitere neue Studio wieder." },
  ],
  termsTitle: "Teilnahmebedingungen",
  terms: [
    "Der Bonus gilt für Firmen (Studios oder Ketten), die class-y noch nicht nutzen und mit denen wir noch nicht im Gespräch sind.",
    "Er wird fällig, wenn die Firma nach der Testphase ihre erste class-y-Rechnung bezahlt hat. Pro neuer Firma gibt es einmal {amount}.",
    "Ausgeschlossen sind bestehende Kundinnen und Kunden, auch wenn sie ein weiteres Studio eröffnen, sowie die Empfehlung der eigenen Firma.",
    "Melde die Empfehlung per E-Mail an {email} mit Name des Studios und Ansprechperson. Wird ein Studio mehrfach empfohlen, zählt die erste Meldung.",
    "Die Auszahlung erfolgt per Überweisung, {amount} sind der Endbetrag. Den Betrag versteuerst du selbst.",
    "Wir dürfen das Programm jederzeit für künftige Empfehlungen ändern oder beenden. Bereits gemeldete Empfehlungen behalten die Bedingungen von ihrer Meldung.",
  ],
  privacyTitle: "Datenschutz",
  privacyText:
    "Für die Empfehlung verarbeiten wir deinen Namen, deine E-Mail-Adresse, die Angaben zum Studio und für die Auszahlung deine Bankverbindung, nur zur Abwicklung des Bonus.",
  privacyLink: "Zur Datenschutzerklärung",
  login: "Anmelden",

  // Einmaliger Hinweis nach dem Login (nur reine Trainer:innen)
  notice: {
    eyebrow: "Neu: class-y Empfehlungsbonus",
    title: "{amount} für deine Studio-Empfehlung",
    text: "Du kennst ein Studio, das class-y gut gebrauchen kann? Empfiehl uns weiter und bekomm {amount} für jedes neue Studio.",
    steps: [
      { title: "Studio empfehlen", text: "Kurze Mail an uns, bevor das Studio sich meldet." },
      { title: "Studio startet mit class-y", text: "Nach der Testphase zahlt es seine erste Rechnung." },
      { title: "Du bekommst {amount}", text: "Per Überweisung, für jedes weitere neue Studio wieder." },
    ],
    fine: "Gilt nur für Studios, die class-y noch nicht nutzen.",
    more: "Zeig mir mehr",
    later: "Später erinnern",
    skip: "Überspringen",
  },
};
