# Datenschutzerklärung

> Stand: Dezember 2026

## 1. Wer ist verantwortlich?

Verantwortlich für die Verarbeitung personenbezogener Daten auf dieser Website und in der Web-App class-y im Sinne der Datenschutz-Grundverordnung (DSGVO) ist:

Jennifer Donath (class-y)
Inhaberin: Jennifer Donath
Heckerdamm 267c
13627 Berlin
E-Mail: info@class-y.de

## 2. Wichtig: Wer ist wofür verantwortlich?

class-y ist eine Software für Fitness-Unternehmen (z. B. Gyms und Studios), mit der diese ihre Kurse, Kurspläne, Trainer:innen, Vergütungen und Abrechnungen verwalten. Die Unternehmen sind unsere Kund:innen und laden Trainer:innen, Kurskoordinator:innen, Buchhaltung und Admins in die App ein.

- **Daten, die ein Unternehmen in class-y über seine Trainer:innen, Kurse und Abrechnungen verwaltet** (z. B. Verträge, Honorare, Bank- und Steuerdaten für Gutschriften, erfasste Kurse, Vertretungen, Belege), verarbeiten wir **im Auftrag dieses Unternehmens** (Auftragsverarbeitung nach Art. 28 DSGVO). Verantwortlich ist dann das jeweilige Unternehmen. Wenn du als Trainer:in Fragen dazu hast oder deine Rechte geltend machen willst, wende dich bitte zuerst an das Unternehmen, das dich eingeladen hat. Wir leiten Anfragen, die uns erreichen, an das Unternehmen weiter.
- **Für den Betrieb dieser Website, die technische Bereitstellung der App, die Sicherheit der Benutzerkonten und unsere eigene Vertragsbeziehung zu den Kund:innen** sind wir selbst verantwortlich. Das beschreibt diese Datenschutzerklärung.

## 3. Aufruf der Website

Wenn du class-y aufrufst, verarbeitet unser Hosting-Anbieter automatisch technische Daten, die dein Browser übermittelt: IP-Adresse, Datum und Uhrzeit des Abrufs, aufgerufene Adresse, übertragene Datenmenge, Referrer-URL, Browser und Betriebssystem. Diese Daten sind nötig, um die Website auszuliefern und Angriffe zu erkennen und abzuwehren.

- **Rechtsgrundlage:** Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einem sicheren und stabilen Betrieb).
- **Speicherdauer:** Server-Logs werden nach spätestens 7 Tagen automatisch gelöscht.

Wir setzen **keine** Analyse-, Tracking- oder Marketing-Tools ein und binden keine Social-Media-Plugins ein. Schriftarten werden von unserem eigenen Server ausgeliefert, es werden dabei keine Daten an Google übermittelt.

## 3a. Fehlerüberwachung (Sentry)

Damit wir technische Fehler schnell erkennen und beheben können, nutzen wir den Dienst Sentry. Tritt in der App ein Fehler auf, wird ein Fehlerbericht an Sentry übermittelt. Er enthält die Fehlermeldung mit technischem Ablauf (Stacktrace), die aufgerufene Seite ohne Parameter, Browser und Betriebssystem, Zeitpunkt sowie bei einem kleinen Teil der Seitenaufrufe Ladezeiten. Bei der Übermittlung ist deine IP-Adresse technisch sichtbar.

Wir haben Sentry so eingestellt, dass möglichst keine personenbezogenen Daten übertragen werden: Es werden keine Nutzer-IDs, Cookies, Formulareingaben oder Anmelde-Tokens gesendet, E-Mail-Adressen werden aus Fehlermeldungen entfernt, und es gibt keine Bildschirmaufzeichnung (Session Replay). Die Daten werden in der EU-Region von Sentry (Frankfurt) gespeichert.

- **Rechtsgrundlage:** Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einer stabilen, fehlerfreien App). Da nichts auf deinem Gerät gespeichert oder ausgelesen wird, was nicht für den Dienst nötig ist, ist keine Einwilligung nach § 25 TDDDG erforderlich.
- **Speicherdauer:** Fehlerberichte werden nach 90 Tagen gelöscht.

## 3b. Prüfung auf geleakte Passwörter

Wenn du ein Passwort festlegst, prüft dein Browser, ob es in bekannten Datenlecks vorkommt. Dazu wird ein SHA-1-Hash deines Passworts lokal im Browser gebildet und nur dessen Anfang (5 Zeichen) an unseren eigenen Server-Endpunkt (`/api/pwned-range`) gesendet. Unser Server fragt damit den Dienst „Pwned Passwords“ (`api.pwnedpasswords.com`) ab (mit aktiviertem Padding, sodass die Antwortgröße keine Rückschlüsse zulässt). Dein Passwort, der vollständige Hash und deine IP-Adresse werden dabei **nicht** an den externen Dienst übermittelt.

- **Rechtsgrundlage:** Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an der Sicherheit der Benutzerkonten).

## 4. Benutzerkonto und Nutzung der App

Ein Konto bei class-y gibt es nur auf Einladung. Eine öffentliche Registrierung ist nicht möglich.

**Einladung und Anmeldung.** Wenn dich ein Unternehmen oder wir einladen, speichern wir deine E-Mail-Adresse und schicken dir eine Einladungs-E-Mail mit einem zeitlich begrenzten Link (24 Stunden), über den du ein Passwort festlegst. Für die Anmeldung verarbeiten wir E-Mail-Adresse, Passwort (nur als sicherer Hash, nie im Klartext), Zeitpunkte der Anmeldungen und, zur Absicherung des Kontos, IP-Adressen in Sicherheitsprotokollen. Wenn du dein Passwort vergisst, schicken wir dir einen Link zum Zurücksetzen.

**Profil, Stammdaten und Abrechnungsdaten.** In deinem Profil werden dein Name, deine Telefonnummer, deine Anschrift, ggf. dein Firmenname (bei Freiberuflichen), die Angabe zum Kleinunternehmer-Status (§ 19 UStG) sowie für die Abrechnung deine Bankverbindung (Kontoinhaber, IBAN, BIC), Steuernummer und/oder USt-IdNr., deine Abrechnungs-/Lieferantennummer und die dokumentierte Zustimmung zum Gutschriftverfahren verarbeitet. Diese Angaben sind nur für berechtigte Rollen innerhalb der Unternehmen zugänglich, mit denen du verbunden bist; Firmen-Admins können Stammdaten der ihrem Unternehmen zugeordneten Personen verwalten.

**Rollen.** Wir speichern, welche Rolle du in welchem Unternehmen hast (Trainer:in, Kurskoordinator:in mit konfigurierbaren Rechten, Buchhaltung mit reinem Lesezugriff auf Abrechnungen, Company-Admin) und welchen Studios du zugeordnet bist.

**Verträge und Vergütung.** Unternehmen können dir in class-y Verträge anbieten. Dazu gehören Beschäftigungsart (z. B. freiberuflich, Minijob, Teilzeit, Vollzeit), Vergütungsmodell (pro Kurs, pro Stunde/Minute, pauschal, Provision/Teilnehmerstaffel, Koordinationspauschale) und -höhe, Laufzeit, zugeordnete Studios sowie Zeitpunkte von Annahme, Ablehnung und Bestätigung.

**Kurse, Vertretungen und Team Teach.** Erfasst werden Kurspläne (inkl. Kursspecials), gegebene und ausgefallene Kurse (Datum, Uhrzeit, Studio, Kursart, Status, optionale Teilnehmerzahl, Team-Teach-Zuordnungen, Prüfstatus, Notizen, erfassende Person und Zeitpunkt) sowie direkte und offene Vertretungsanfragen und deren Annahme oder Ablehnung.

**Abrechnungen, Belege und Benachrichtigungen.** Auf Grundlage der erfassten Kurse und Verträge erstellt das Unternehmen in class-y Gutschriften, Stornogutschriften, Tätigkeitsnachweise, Lohnlisten und SEPA-Überweisungsdateien. Ausgestellte Belege werden als unveränderliche Snapshots gespeichert, zusammen mit Prüffristen, Freigaben, Korrekturwünschen und Kommentaren. Über neue Belege, Prüffristen oder Korrekturwünsche können konfigurierbare E-Mail-Benachrichtigungen verschickt werden (Trainer:innen-Mails enthalten keine Honorarbeträge im Klartext).

**Optionale Push-Benachrichtigungen.** Im Profil kannst du freiwillig Browser-Push-Benachrichtigungen nach Kursende aktivieren. Dafür speichern wir die Push-Abonnementdaten deines Browsers (Push-Endpunkt und Verschlüsselungsschlüssel). Die Zustellung erfolgt verschlüsselt über den Push-Dienst deines Browser-Herstellers (z. B. Apple, Google oder Mozilla); es werden keine Abrechnungs- oder Vergütungsdaten übertragen. Rechtsgrundlage ist deine Einwilligung (Art. 6 Abs. 1 lit. a DSGVO), die du jederzeit im Profil widerrufen kannst.

**Änderungsverlauf (Audit-Log) und Support-Lesezugriff.** Fachliche Änderungen im Unternehmen werden zur Nachvollziehbarkeit in einem Änderungsverlauf gespeichert (wer wann was geändert hat) und nach 24 Monaten automatisch gelöscht. Für den technischen Support können Plattform-Admins eine zeitlich begrenzte, schreibgeschützte Leseansicht („Als Person/Admin ansehen“, maximal 2 Stunden) aktivieren; jeder Zugriff wird im Änderungsverlauf protokolliert.

- **Rechtsgrundlage:** Für die Bereitstellung des Kontos und der Funktionen Art. 6 Abs. 1 lit. b DSGVO (Nutzungsverhältnis) bzw., soweit wir im Auftrag eines Unternehmens handeln, die Rechtsgrundlage dieses Unternehmens. Für Sicherheitsprotokolle und den Änderungsverlauf Art. 6 Abs. 1 lit. f DSGVO. Für optionale Push-Benachrichtigungen Art. 6 Abs. 1 lit. a DSGVO.
- **Speicherdauer:** Solange dein Konto besteht bzw. solange das Unternehmen die Daten benötigt. In class-y stehen Funktionen zur Datenauskunft (Export) und Konto-Löschung zur Verfügung. Wird dein Konto gelöscht, werden dein Profil und die daran hängenden Daten gelöscht, soweit keine gesetzlichen Aufbewahrungspflichten (insbesondere 8 bzw. 10 Jahre für steuerrelevante Abrechnungsbelege) entgegenstehen; das Löschereignis wird im Löschprotokoll dokumentiert. Technische Protokolle unseres Datenbank-Anbieters werden nach einem Tag gelöscht.

## 5. Kund:innen (Unternehmen)

Für Unternehmen, die class-y nutzen, verarbeiten wir Firmierung, Anschrift, Register- und Steuerdaten (Registergericht, Registernummer, Geschäftsführung, Steuernummer/USt-IdNr.), Firmenlogo, Studios mit Name und Anschrift, Bankverbindung (Auftraggeberkonto für Überweisungsdateien sowie bei Aktivierung ein SEPA-Basislastschriftmandat mit Kontoinhaber, IBAN, BIC, Mandatsreferenz, Name der unterzeichnenden Person und Zeitstempel) sowie Name und E-Mail-Adresse der Ansprechpersonen und Admins. Das ist für die Durchführung des Vertrags und die Abrechnung nötig.

- **Rechtsgrundlage:** Art. 6 Abs. 1 lit. b DSGVO, für Rechnungsdaten zusätzlich Art. 6 Abs. 1 lit. c DSGVO in Verbindung mit den handels- und steuerrechtlichen Aufbewahrungspflichten.
- **Speicherdauer:** Für die Dauer des Vertrags. Rechnungsrelevante Unterlagen bewahren wir danach gesetzlich vorgeschrieben bis zu 8 bzw. 10 Jahre auf.

## 6. Kontakt per E-Mail und Support-Funktion

Wenn du uns per E-Mail oder über die Support-Funktion in class-y schreibst, verarbeiten wir deine Angaben (Name, E-Mail-Adresse, Unternehmenszuordnung, Nachricht und Zeitpunkt), um deine Anfrage zu beantworten (Art. 6 Abs. 1 lit. b oder f DSGVO). Wir löschen die Daten, wenn die Anfrage erledigt ist und keine Aufbewahrungspflichten bestehen.

## 6a. Kontaktformular auf der Website

Über das Kontaktformular auf www.class-y.de kannst du einen Demo-Termin anfragen oder uns eine Frage stellen. Dabei verarbeiten wir die Angaben, die du einträgst (Name, Studio bzw. Firma, E-Mail-Adresse, freiwillig Telefonnummer, Anzahl der Studios, Wunschtermin und Nachricht), um deine Anfrage zu beantworten und gegebenenfalls einen Termin zu vereinbaren. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Anbahnung eines Vertrags) bzw. Art. 6 Abs. 1 lit. f DSGVO (unser berechtigtes Interesse, Anfragen zu beantworten).

Das Formular übermittelt deine Angaben über eine serverseitige Funktion bei Supabase per E-Mail an unser Postfach info@class-y.de (IONOS). In der Datenbank speichern wir sie nicht. Die E-Mail löschen wir, wenn deine Anfrage erledigt ist und keine Aufbewahrungspflichten bestehen, etwa weil daraus ein Vertrag entsteht.

Zum Schutz vor Missbrauch (Spam, massenhafte Anfragen) speichern wir für höchstens 24 Stunden je einen nicht umkehrbaren Prüfwert (gesalzener Hash) deiner IP-Adresse und deiner E-Mail-Adresse zusammen mit dem Zeitpunkt der Anfrage (Art. 6 Abs. 1 lit. f DSGVO). Danach werden diese Einträge automatisch gelöscht. Wir setzen dafür keine Captcha-Dienste von Drittanbietern und keine Cookies ein.

## 7. Cookies und lokale Speicherung

Wir verwenden ausschließlich technisch notwendige Speichermechanismen:

- **Anmelde-Cookies** (beginnen mit `sb-`): halten dich angemeldet und schützen den Anmeldevorgang. Ohne sie funktioniert der Login nicht. Sie werden beim Abmelden bzw. nach Ablauf der Sitzung entfernt.
- **Lokaler Speicher (`localStorage`) und Sitzungsspeicher (`sessionStorage`) deines Browsers:** merken sich rein lokale Bedien- und Ansichtseinstellungen (z. B. helles/dunkles Design, eingeklappte Seitenleiste, gewählte Firma und Studio-Filter, ausgeblendete Hinweise/Rundgang, Kurslisten-Richtung). Es findet kein Tracking statt.
- **Service Worker:** ermöglicht die Installation von class-y als App auf deinem Gerät und – nur bei aktiver Einwilligung – den Empfang von Push-Benachrichtigungen nach Kursende.

Rechtsgrundlage ist § 25 Abs. 2 Nr. 2 TDDDG (unbedingt erforderlich für den von dir gewünschten Dienst) bzw. für optionale Push-Benachrichtigungen § 25 Abs. 1 TDDDG i. V. m. Art. 6 Abs. 1 lit. a DSGVO. Da kein Tracking eingesetzt wird, gibt es kein Cookie-Banner.

## 8. Dienstleister (Auftragsverarbeiter)

Wir setzen folgende Dienstleister ein, die Daten in unserem Auftrag und nach unseren Weisungen verarbeiten. Mit allen schließen wir Verträge zur Auftragsverarbeitung nach Art. 28 DSGVO ab:

- **Hetzner Online GmbH**, Industriestr. 25, 91710 Gunzenhausen, Deutschland: Hosting der Website und der App auf Servern in Deutschland (EU).
- **Supabase Pte. Ltd.**, 65 Chulia Street #38-02/03, OCBC Centre, Singapur 049513 (mit Konzerngesellschaft Supabase, Inc., USA): Datenbank, Benutzerkonten, Anmeldung und serverseitige Funktionen. Die Daten werden in einem Rechenzentrum in Irland (EU) gespeichert.
- **Functional Software, Inc. (Sentry)**, 45 Fremont Street, 8th Floor, San Francisco, CA 94105, USA: Fehlerüberwachung. Die Daten werden in der EU-Region (Frankfurt) gespeichert.
- **Resend** (Plus Five Five, Inc.), 2261 Market Street #5039, San Francisco, CA 94114, USA: Versand von System-, Einladungs-, Passwort- und Abrechnungs-E-Mails über Server in Irland (EU).
- **IONOS SE**, Elgendorfer Str. 57, 56410 Montabaur, Deutschland: Speicherung verschlüsselter Datensicherungen (HiDrive) sowie E-Mail-Postfächer (`@class-y.de`).
- **GitHub, Inc.**, 88 Colin P. Kelly Jr. St, San Francisco, CA 94107, USA: Ausführung der nächtlichen Datensicherung. Die Sicherung wird dort erstellt, verschlüsselt und anschließend gelöscht.

**Übermittlung in Drittländer.** Sentry, Resend und GitHub haben ihren Sitz in den USA, Supabase in Singapur mit einer Konzerngesellschaft in den USA. Die Daten liegen zwar in der EU, ein Zugriff von außerhalb der EU ist aber nicht ausgeschlossen. Sentry, Resend und GitHub sind nach dem EU-US Data Privacy Framework zertifiziert; die Übermittlung stützt sich insoweit auf den Angemessenheitsbeschluss der EU-Kommission (Art. 45 DSGVO). Mit Supabase sind Standardvertragsklauseln der EU-Kommission vereinbart (Art. 46 Abs. 2 lit. c DSGVO).

## 9. Deine Rechte

Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20), Widerruf erteilter Einwilligungen (Art. 7 Abs. 3) und Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21). Schreib uns dafür an info@class-y.de. Betrifft deine Anfrage Daten, die wir im Auftrag eines Unternehmens verarbeiten, leiten wir sie an das Unternehmen weiter und unterstützen es bei der Beantwortung.

Du hast außerdem das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren. Zuständig für uns ist die Berliner Beauftragte für Datenschutz und Informationsfreiheit, Alt-Moabit 59–61, 10555 Berlin.

## 10. Pflicht zur Bereitstellung, keine automatisierten Entscheidungen

Ohne E-Mail-Adresse kann kein Konto angelegt werden. Alle anderen Profilangaben sind freiwillig, können aber für die Abrechnung mit dem Unternehmen nötig sein. Wir treffen keine automatisierten Entscheidungen und erstellen keine Profile im Sinne von Art. 22 DSGVO.

## 11. Änderungen

Wir passen diese Datenschutzerklärung an, wenn sich die App oder die Rechtslage ändert. Es gilt die jeweils hier veröffentlichte Fassung.
