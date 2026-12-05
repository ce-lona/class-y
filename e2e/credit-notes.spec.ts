import fs from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } from "pdf-lib";
import {
  fillNewPassword,
  acceptContractOffer,
  createStudioInSettings,
  endTrainerContract,
  ensureAdminHasCompany,
  findTeamRow,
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

// Gutschriften-Flow gegen den lokalen Stack (supabase start, functions serve, Mailpit):
// Rechnungsanschrift → Vertrag mit Stammdaten annehmen → Studio bestätigt → Kurs im Vormonat →
// Gutschrift erstellen → Trainer:in fordert Korrektur an → Admin öffnet „Korrigieren“ → Kurs
// ergänzt → Storno + neue Gutschrift (Korrekturwunsch erledigt) → Trainer:in gibt frei → PDF.

function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const now = new Date();
const previousMonthStart = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
const courseDay1 = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 10));
const courseDay2 = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 17));

async function logAdHocCourse(page: Page, studioName: string, courseTypeName: string, date: string, note: string) {
  await page.goto("/courses/log");
  await logAdHocViaForm(page, { studio: studioName, courseType: courseTypeName, date, start: "18:00", end: "19:00", note });
  await page.waitForURL("/courses");
}

test("Gutschriften: Vertrag mit Stammdaten, Bestätigung, Gutschrift, Korrektur mit Storno, Freigabe", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const trainerEmail = uniqueEmail("e2e-gutschrift");
  const trainerName = uniqueName("E2E Gutschrift");
  const studioName = uniqueName("E2E GS-Studio");
  const courseTypeName = uniqueName("GS-Kurs");

  // 1. Admin: Rechnungsanschrift der Company, Studio und Kurstyp
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  // Rechnungsanschrift liegt in Einstellungen › Company
  await page.goto("/settings?section=company");
  const address = page.locator("#company-address");
  await address.getByRole("button", { name: "Ändern" }).click();
  for (const [label, value] of [
    ["Straße", "Musterstraße"],
    ["Hausnummer", "12"],
    ["PLZ", "70173"],
    ["Ort", "Stuttgart"],
  ] as const) {
    await address.getByLabel(label, { exact: true }).fill(value);
  }
  await address.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Rechnungsanschrift gespeichert.")).toBeVisible();
  await page.goto("/settings?section=billing");
  await expect(page.getByRole("heading", { name: "Gutschriften", exact: true })).toBeVisible();
  await expect(page.getByText("Die Rechnungsanschrift der Firma fehlt.")).toHaveCount(0);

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

  // 2. Vertrag (freiberuflich, 37 € pro Kurs) ab Anfang Vormonat anbieten
  await page.goto("/trainers");
  await page.getByRole("button", { name: "Vereinbarung anbieten" }).click();
  await page.getByLabel("E-Mail-Adresse der Person").fill(trainerEmail);
  await page.getByLabel("Betrag (€)").fill("37,00");
  await page.getByLabel("Gültig ab").fill(previousMonthStart);
  await page.getByRole("button", { name: "Angebot senden" }).click();
  await expect(page.getByText("Einladung und Angebot gesendet.")).toBeVisible();

  const trainerContext = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
    recordVideo: { dir: testInfo.outputPath("trainer-video") },
  });
  const trainer = await trainerContext.newPage();
  try {
    // 3. Trainer:in: Passwort setzen, Angebot nur mit Stammdaten + Zustimmung annehmbar
    await openEmailLink(trainer, await getInviteLink(trainerEmail));
    await fillNewPassword(trainer, `E2e-${Date.now()}`);
    await trainer.getByRole("button", { name: "Neues Passwort setzen" }).click();
    await trainer.waitForURL("/");

    await trainer.goto("/profile?tab=contracts");
    const offer = trainer.getByRole("listitem").filter({ hasText: "37,00" });
    await offer.getByRole("button", { name: "Annehmen" }).click();
    const dialog = trainer.getByRole("dialog", { name: "Vereinbarung annehmen" });
    await dialog.getByRole("button", { name: "Vereinbarung annehmen" }).click();
    await expect(dialog.getByText("Bitte stimme dem Gutschriftverfahren zu")).toBeVisible();
    // Zustimmung Fassung 2: Regeln zur Prüffrist stehen im Kasten und werden mit gespeichert.
    const consentBox = dialog.getByTestId("credit-note-consent-box");
    await expect(consentBox).toContainText("Danach wird die Gutschrift ausgezahlt.");
    await expect(consentBox).toContainText("Fassung 2 · wird mit Datum und Text gespeichert");
    await dialog.getByRole("button", { name: "Abbrechen" }).click();

    await acceptContractOffer(trainer, offer, { name: trainerName, kleinunternehmer: false });
    await expect(offer).toContainText("Aktiv");
    await expect(offer).toContainText("Wartet auf Bestätigung durchs Studio");
    await expect(offer.getByTestId("my-contract-consent")).toContainText("Gutschriftverfahren · Fassung 2 vom");
    await offer.getByRole("button", { name: "Text ansehen" }).click();
    await expect(offer.getByTestId("my-contract-consent-text")).toContainText("Danach wird die Gutschrift ausgezahlt.");

    // 4. Admin bestätigt den Vertrag
    await page.goto("/trainers");
    const row = await findTeamRow(page, trainerEmail);
    await expect(row).toContainText("Stammdaten noch nicht bestätigt");
    await row.getByRole("button", { name: "Bestätigen" }).click();
    await expect(row.getByRole("button", { name: "Bestätigen" })).toHaveCount(0);

    // 5. Trainer:in trägt einen Kurs im Vormonat ein
    await logAdHocCourse(trainer, studioName, courseTypeName, courseDay1, "GS E2E 1");

    // 6. Admin erstellt die Gutschriften für den Vormonat
    await page.goto("/billing");
    await showPreviousBillingMonth(page);
    const freshRow = page.getByTestId("billing-fresh").getByTestId("billing-preview-row").filter({ hasText: trainerName });
    await revealBillingRow(page, freshRow);
    await expect(freshRow).toContainText("44,03"); // 37,00 + 19 % USt
    await page.getByTestId("issue-billing-fresh").click();
    await page.getByTestId("confirm-issue").click();
    await expect(page.getByText(/^Erstellt:/)).toBeVisible();
    const docRow = page.getByTestId("billing-document-row").filter({ hasText: trainerName });
    await revealBillingRow(page, docRow);
    await expect(docRow).toContainText("In Prüfung");

    // 7. Trainer:in fordert eine Korrektur an
    await trainer.goto("/courses/billing");
    const openNote = trainer.getByTestId("open-credit-note");
    await expect(openNote).toContainText("44,03");
    await openNote.getByRole("button", { name: "Korrektur anfordern" }).click();
    const correction = trainer.getByRole("dialog", { name: "Korrektur anfordern" });
    await correction.getByLabel("Nachricht an dein Studio").fill("Der Kurs am 17. fehlt.");
    await correction.getByRole("button", { name: "Absenden" }).click();
    await expect(trainer.getByTestId("my-billing-document").first()).toContainText("Korrektur angefordert");

    // 8. Admin sieht den Korrekturwunsch unter „Zu prüfen“; „Korrigieren“ öffnet „Kurs bearbeiten“
    //    mit dem Kommentar und den Kursen der Person zur Auswahl.
    await page.reload();
    await showPreviousBillingMonth(page);
    const request = page
      .getByTestId("billing-review")
      .getByTestId("billing-correction-request")
      .filter({ hasText: trainerName });
    await revealBillingRow(page, request);
    await expect(request.getByTestId("billing-comment")).toHaveText("Der Kurs am 17. fehlt.");
    await request.getByRole("button", { name: "Korrigieren" }).click();
    const editDrawer = page.getByRole("dialog", { name: "Kurs bearbeiten" });
    await expect(editDrawer.getByTestId("edit-course-request")).toContainText("Der Kurs am 17. fehlt.");
    await editDrawer.getByTestId("edit-course-pick-row").filter({ hasText: courseTypeName }).first().click();
    await expect(editDrawer.getByTestId("admin-edit-course-form")).toBeVisible();
    await editDrawer.getByRole("button", { name: "Abbrechen" }).click();
    await expect(editDrawer).toHaveCount(0);

    // 9. Kurs wird ergänzt → Storno + neue Gutschrift unter „Korrekturen“
    await logAdHocCourse(trainer, studioName, courseTypeName, courseDay2, "GS E2E 2");

    await page.reload();
    await showPreviousBillingMonth(page);
    const changedRow = page
      .getByTestId("billing-corrections")
      .getByTestId("billing-preview-row")
      .filter({ hasText: trainerName });
    await revealBillingRow(page, changedRow);
    await expect(changedRow).toContainText("Storno");
    await expect(changedRow).toContainText("88,06");
    await page.getByTestId("issue-billing-corrections").click();
    await page.getByTestId("confirm-issue").click();
    await expect(page.getByText(/^Erstellt:/)).toBeVisible();
    const stornoRow = page.getByTestId("billing-document-row").filter({ hasText: trainerName }).filter({ hasText: "-44,03" });
    await revealBillingRow(page, stornoRow);
    await expect(stornoRow.first()).toContainText("Storniert");
    // Alte Gutschrift storniert: der Korrekturwunsch ist erledigt.
    await expect(request).toHaveCount(0);

    // 10. Trainer:in gibt die neue Gutschrift frei
    await trainer.goto("/courses/billing");
    const newNote = trainer.getByTestId("open-credit-note");
    await expect(newNote).toContainText("88,06");
    await expect(newNote).toContainText("ersetzt");
    await newNote.getByRole("button", { name: "Freigeben" }).click();
    await expect(trainer.getByTestId("open-credit-note")).toHaveCount(0);
    await expect(
      trainer.getByTestId("my-billing-document").filter({ hasText: "88,06" }),
    ).toContainText("Freigegeben");

    // 11. Admin lädt das PDF der neuen Gutschrift (ZUGFeRD 2.3 / EN 16931)
    await page.reload();
    await showPreviousBillingMonth(page);
    const approvedRow = page
      .getByTestId("billing-document-row")
      .filter({ hasText: trainerName })
      .filter({ hasText: "Freigegeben" });
    await revealBillingRow(page, approvedRow);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      approvedRow.getByRole("button", { name: "PDF herunterladen" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^Gutschrift_.*\.pdf$/);
    const pdfPath = await download.path();
    expect(pdfPath).toBeTruthy();
    const pdfDoc = await PDFDocument.load(fs.readFileSync(pdfPath!));
    const af = pdfDoc.catalog.lookup(PDFName.of("AF"), PDFArray);
    const fileSpec = af.lookup(0, PDFDict);
    const efRef = fileSpec.lookup(PDFName.of("EF"), PDFDict).get(PDFName.of("F"));
    expect(efRef).toBeInstanceOf(PDFRef);
    const efStream = pdfDoc.context.lookup(efRef as PDFRef);
    const facturXml = Buffer.from(decodePDFRawStream(efStream as PDFRawStream).decode()).toString("utf8");
    expect(facturXml).toContain("urn:cen.eu:en16931:2017");
    expect(facturXml).toContain("<ram:TypeCode>389</ram:TypeCode>");
    expect(facturXml).toContain("<ram:GrandTotalAmount>88.06</ram:GrandTotalAmount>");
    expect(facturXml).toContain("<ram:InvoiceReferencedDocument>");

    // 12. Admin sieht dieselbe Gutschrift direkt in der App an (PDF-Vorschau)
    await approvedRow.getByTestId("pdf-preview").click();
    const viewer = page.getByTestId("pdf-viewer");
    await expect(viewer).toBeVisible();
    await expect(viewer).toContainText("ZUGFeRD 2.3");
    await expect(viewer.getByRole("img", { name: /^Seite 1 von/ })).toBeVisible();
    const [viewerDownload] = await Promise.all([
      page.waitForEvent("download"),
      viewer.getByTestId("pdf-viewer-download").click(),
    ]);
    expect(viewerDownload.suggestedFilename()).toMatch(/^Gutschrift_.*\.pdf$/);
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);

    await endTrainerContract(page, trainerEmail);
  } finally {
    await trainerContext.close();
    const video = trainer.video();
    if (video) {
      await testInfo.attach("trainer-video", { path: await video.path(), contentType: "video/webm" });
    }
  }
});
