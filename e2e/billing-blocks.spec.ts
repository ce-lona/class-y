import { test, expect, type Page } from "@playwright/test";
import {
  findTeamRow,
  fillNewPassword,
  acceptContractOffer,
  createStudioInSettings,
  endTrainerContract,
  ensureAdminHasCompany,
  getInviteLink,
  loginAsPlatformAdmin,
  uniqueEmail,
  uniqueName,
  openEmailLink, logAdHocCourse as logAdHocViaForm, revealBillingRow } from "./helpers";

/** Wählt in Abrechnung › Gutschriften den Vormonat (Standard ist der nächste nicht abgerechnete Monat). */
async function showPreviousBillingMonth(page: Page) {
  const d = new Date();
  const label = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" }).format(
    new Date(d.getFullYear(), d.getMonth() - 1, 1),
  );
  // Über das Jahresraster wählen: unabhängig davon, welcher Monat gerade als Standard dasteht.
  const picker = page.getByRole("group", { name: "Monat" });
  await picker.getByTestId("month-picker-label").click();
  const popup = page.getByRole("dialog", { name: "Monat wählen" });
  if (d.getMonth() === 0) await popup.getByRole("button", { name: "Vorheriges Jahr" }).click();
  await popup.getByRole("button", { name: new RegExp(`^${label}`) }).click();
  await expect(picker.getByTestId("month-picker-label")).toHaveText(label);
}

// Abrechnungs-Bausteine gegen den lokalen Stack (supabase start, functions serve, Mailpit):
// Konto für Überweisungen → Abzugszeile mit Pflicht-Bestätigung → Gutschrift als Summenzeile im
// Team-Panel → Gutschrift erstellen → Trainer:in sieht Summenzeile, Abzug, Kursliste und gibt frei →
// Überweisung: SEPA-XML, als bezahlt markieren → Trainer:in sieht „Bezahlt“ → Lohnliste.

function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const now = new Date();
const previousMonthStart = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
const courseDay = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 12));

async function logAdHocCourse(page: Page, studioName: string, courseTypeName: string, date: string) {
  await page.goto("/courses/log");
  await logAdHocViaForm(page, { studio: studioName, courseType: courseTypeName, date, start: "18:00", end: "19:00" });
  await page.waitForURL("/courses");
}

async function setDeduction(page: Page, on: boolean) {
  await page.goto("/settings?section=billing");
  const card = page.locator("#sec-deduction");
  await expect(card).toBeVisible();
  const toggle = card.getByRole("switch", { name: "Abzugszeile" });
  const isOn = (await toggle.getAttribute("aria-checked")) === "true";
  if (on) {
    if (!isOn) {
      await toggle.click();
      // Beim ersten Einschalten ist die Bestätigung „im Freelancer-Vertrag vereinbart“ Pflicht.
      const dialog = page.getByRole("dialog", { name: "Abzugszeile einschalten?" });
      if (await dialog.isVisible()) {
        await dialog.getByLabel(/Ja, der Abzug ist in unseren Freelancer-Verträgen vereinbart/).check();
        await dialog.getByRole("button", { name: "Einschalten" }).click();
      }
      await expect(toggle).toHaveAttribute("aria-checked", "true");
    }
    // Felder speichern beim Verlassen.
    for (const [id, value] of [
      ["#deduction-label", "Verwaltungspauschale"],
      ["#deduction-amount", "2,50"],
      ["#deduction-min", "50,00"],
    ] as const) {
      await card.locator(id).fill(value);
      await card.locator(id).press("Enter");
      await expect(page.locator("[data-testid=billing-extras]").getByLabel("Gespeichert")).toBeVisible();
    }
    await page.reload();
    await expect(card.locator("#deduction-amount")).toHaveValue("2,50");
    await expect(card.getByText("Vertraglich bestätigt")).toBeVisible();
  } else if (isOn) {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  }
}

test("Abrechnungs-Bausteine: Abzug, Summenzeile, Überweisung mit Bezahlt-Status, Lohnliste", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const trainerEmail = uniqueEmail("e2e-bausteine");
  const trainerName = uniqueName("E2E Bausteine");
  const studioName = uniqueName("E2E BB-Studio");
  const courseTypeName = uniqueName("BB-Kurs");

  // 1. Admin: Rechnungsanschrift, Konto für Überweisungen, Studio, Kurstyp
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  await page.goto("/settings?section=company");
  const address = page.locator("#company-address");
  await address.getByRole("button", { name: "Ändern" }).click();
  for (const [label, value] of [
    ["Straße", "Musterstraße"],
    ["Hausnummer", "12"],
    ["PLZ", "48143"],
    ["Ort", "Münster"],
  ] as const) {
    await address.getByLabel(label, { exact: true }).fill(value);
  }
  await address.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Rechnungsanschrift gespeichert.")).toBeVisible();

  const payer = page.locator("#payer-account");
  await payer.getByRole("button", { name: "Ändern" }).click();
  await payer.getByLabel("IBAN").fill("DE00 1203 0000 0000 2020 51");
  await payer.getByRole("button", { name: "Speichern" }).click();
  await expect(payer.getByText("Diese IBAN ist ungültig.")).toBeVisible();
  await payer.getByLabel("IBAN").fill("DE02 1203 0000 0000 2020 51");
  await payer.getByLabel("BIC").fill("BYLADEM1001");
  await payer.getByRole("button", { name: "Speichern" }).click();
  await expect(payer.getByText("Gespeichert.", { exact: true })).toBeVisible();

  await page.goto("/studios");
  await createStudioInSettings(page, studioName);
  await expect(page.getByRole("link", { name: studioName })).toBeVisible();

  await page.goto("/settings?tab=config");
  await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
  await page.getByLabel("Kursname").fill(courseTypeName);
  await page.getByLabel("Eigene Dauer (Min.)").fill("60");
  await page.getByLabel("Eigene Dauer (Min.)").press("Enter");
  await page.getByRole("button", { name: "Kurstyp anlegen" }).click();
  await expect(page.getByText(courseTypeName)).toBeVisible();

  // 2. Abzugszeile: nur mit Bestätigung „im Freelancer-Vertrag vereinbart“
  await setDeduction(page, true);

  // 3. Vertrag (freiberuflich, 60 € pro Kurs) ab Anfang Vormonat
  await page.goto("/trainers");
  await page.getByRole("button", { name: "Vereinbarung anbieten" }).click();
  await page.getByLabel("E-Mail-Adresse der Person").fill(trainerEmail);
  await page.getByLabel("Betrag (€)").fill("60,00");
  await page.getByLabel("Gültig ab").fill(previousMonthStart);
  await page.getByRole("button", { name: "Angebot senden" }).click();
  // Erster Aufruf der Edge Function kann lokal etwas dauern (Kaltstart).
  await expect(page.getByText("Einladung und Angebot gesendet.")).toBeVisible({ timeout: 20_000 });

  const trainerContext = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
    recordVideo: { dir: testInfo.outputPath("trainer-video") },
  });
  const trainer = await trainerContext.newPage();
  try {
    await openEmailLink(trainer, await getInviteLink(trainerEmail));
    await fillNewPassword(trainer, `E2e-${Date.now()}`);
    await trainer.getByRole("button", { name: "Neues Passwort setzen" }).click();
    await trainer.waitForURL("/");
    await trainer.goto("/profile?tab=contracts");
    const offer = trainer.getByRole("listitem").filter({ hasText: "60,00" });
    await acceptContractOffer(trainer, offer, { name: trainerName, kleinunternehmer: false });
    await expect(offer).toContainText("Aktiv");

    await page.goto("/trainers");
    const row = await findTeamRow(page, trainerEmail);
    await row.getByRole("button", { name: "Bestätigen" }).click();
    await expect(row.getByRole("button", { name: "Bestätigen" })).toHaveCount(0);

    await logAdHocCourse(trainer, studioName, courseTypeName, courseDay);

    // 4. Personal › Person › Vereinbarung: Gutschrift als eine Summenzeile (Nummer wird automatisch vergeben)
    await page.goto("/team");
    await (await findTeamRow(page, trainerName)).click();
    await expect(page.getByTestId("panel-billing-number")).toContainText("Nr.");
    const agreement = page.getByTestId("panel-agreement");
    await agreement.getByRole("button", { name: "Vereinbarung bearbeiten" }).click();
    await agreement.getByRole("radio", { name: "Eine Summenzeile" }).click();
    await agreement.getByLabel("Bezeichnung der Zeile").fill("Kurskoordination");
    await agreement.getByRole("button", { name: "Speichern" }).click();
    await expect(agreement).toContainText("Summenzeile „Kurskoordination“");
    await page.keyboard.press("Escape");

    // 5. Gutschrift: 60,00 − 2,50 = 57,50 netto + 19 % = 68,43
    await page.goto("/billing");
    await showPreviousBillingMonth(page);
    const freshRow = page.getByTestId("billing-fresh").getByTestId("billing-preview-row").filter({ hasText: trainerName });
    await revealBillingRow(page, freshRow);
    await expect(freshRow).toContainText("68,43");
    await page.getByTestId("issue-billing-fresh").click();
    await page.getByTestId("confirm-issue").click();
    await expect(page.getByText(/^Erstellt:/)).toBeVisible();

    // 6. Trainer:in sieht Summenzeile, Abzug und die Kursliste, gibt frei
    await trainer.goto("/courses/billing");
    const openNote = trainer.getByTestId("open-credit-note");
    const breakdown = openNote.getByTestId("credit-note-breakdown");
    await expect(breakdown).toContainText("Kurskoordination");
    await expect(breakdown).toContainText("Verwaltungspauschale");
    await expect(breakdown).toContainText("68,43");
    await openNote.getByRole("button", { name: "Kurse anzeigen" }).click();
    await expect(openNote.getByTestId("course-list")).toContainText(courseTypeName);
    const [csv] = await Promise.all([
      trainer.waitForEvent("download"),
      openNote.getByRole("button", { name: "Kurse als CSV" }).click(),
    ]);
    expect(csv.suggestedFilename()).toMatch(/^kurse-.*\.csv$/);
    await openNote.getByRole("button", { name: "Freigeben" }).click();
    await expect(trainer.getByTestId("open-credit-note")).toHaveCount(0);

    // 7. Überweisung (rechte Spalte unter Freelancer): der Empfänger:innen-Link filtert die Mitte
    //    auf die überweisungsbereiten Gutschriften, die freigegebene ist dabei; SEPA-XML, als bezahlt markieren
    await page.reload();
    await showPreviousBillingMonth(page);
    await page.getByTestId("billing-transfer").getByTestId("payment-count").click();
    const payRow = page.getByTestId("billing-created").getByTestId("billing-document-row").filter({ hasText: trainerName });
    await expect(payRow).toContainText("68,43");
    await expect(payRow).toContainText("Freigegeben");
    // „Qonto“ lädt die CSV im Format der Qonto-Sammelüberweisung (Komma, Punkt als Dezimalzeichen)
    const [qonto] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-payment-qonto").click()]);
    expect(qonto.suggestedFilename()).toMatch(/^qonto-ueberweisungen-\d{4}-\d{2}\.csv$/);
    const qontoText = Buffer.concat(await (await qonto.createReadStream()).toArray()).toString("utf8");
    expect(qontoText.startsWith("beneficiary_name,iban,amount,currency,reference\r\n")).toBe(true);
    expect(qontoText).toContain(",68.43,EUR,");
    // „SEPA-Datei“ öffnet den Dialog mit Ausführungsdatum und Zusammenfassung
    await page.getByTestId("download-sepa").click();
    const sepa = page.getByRole("dialog", { name: "SEPA-Datei erstellen" });
    await expect(sepa.locator("#execution-date")).not.toHaveValue("");
    await expect(sepa.getByTestId("sepa-summary")).toContainText("Überweisung");
    const [xml] = await Promise.all([page.waitForEvent("download"), sepa.getByTestId("confirm-sepa").click()]);
    await expect(sepa).toHaveCount(0);
    expect(xml.suggestedFilename()).toMatch(/^sammelueberweisung-\d{4}-\d{2}\.xml$/);
    const content = await (await xml.createReadStream()).toArray();
    const text = Buffer.concat(content).toString("utf8");
    expect(text).toContain("pain.001.001.09");
    expect(text).toContain("<InstdAmt Ccy=\"EUR\">68.43</InstdAmt>");
    await page.getByTestId("mark-paid").click();
    await expect(page.getByText(/Posten als bezahlt markiert/)).toBeVisible();
    // Neu laden hebt den Filter auf „bereit“ auf: die Zeile steht jetzt als „Bezahlt“ in der Mitte.
    await page.reload();
    await showPreviousBillingMonth(page);
    await revealBillingRow(page, payRow);
    await expect(payRow).toContainText("Bezahlt");

    // 8. Trainer:in sieht „Bezahlt“
    await trainer.reload();
    await expect(trainer.getByTestId("my-billing-document").filter({ hasText: "68,43" })).toContainText("Bezahlt");

    // 9. Lohnliste unter Angestellte (nur Minijob/Festanstellung)
    await page.goto("/billing?tab=employees");
    await expect(page.getByTestId("billing-payroll")).toBeVisible();
    await expect(page.getByTestId("download-payroll")).toBeVisible();
    await expect(page.getByTestId("payroll-row").filter({ hasText: trainerName })).toHaveCount(0);

    // Aufräumen: Abzug aus, damit andere Specs ihre Beträge behalten.
    await setDeduction(page, false);
    await endTrainerContract(page, trainerEmail);
  } finally {
    if (testInfo.status !== testInfo.expectedStatus || testInfo.errors.length > 0) {
      await trainer.screenshot({ path: testInfo.outputPath("trainer-failure.png") }).catch(() => {});
    }
    await trainerContext.close();
    const video = trainer.video();
    if (video) {
      await testInfo.attach("trainer-video", { path: await video.path(), contentType: "video/webm" });
    }
  }
});
