import { test, expect, type Page } from "@playwright/test";
import {
  acceptContractOffer,
  createStudioInSettings,
  endTrainerContract,
  ensureAdminHasCompany,
  fillNewPassword,
  findTeamRow,
  getInviteLink,
  loginAsPlatformAdmin,
  logAdHocCourse as logAdHocViaForm,
  openEmailLink,
  pickChoice,
  revealBillingRow,
  uniqueEmail,
  uniqueName,
} from "./helpers";

// Korrektur mit Vorschlägen (siehe design/prototypes/korrektur-vorschlaege-SPEC.md):
// Gutschrift mit zwei Kursen → Trainer:in meldet „Kurs fehlt“ (anderer Kurs, nicht im Plan) und
// „Kurs zu viel“ (ausgefallen) → Admin „Vorschläge prüfen“ → „Alle übernehmen“ → „Fertig“ →
// Person steht unter „Korrekturen“ (Aus Korrekturwunsch) → Storno + neue Gutschrift → Trainer:in
// sieht die neue Version und den Korrekturverlauf.

function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const now = new Date();
const previousMonthStart = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
const day10 = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 10));
const day12 = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 12));
const day17 = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 17));
const short = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

async function showPreviousBillingMonth(page: Page) {
  const d = new Date();
  const label = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" }).format(
    new Date(d.getFullYear(), d.getMonth() - 1, 1),
  );
  const picker = page.getByRole("group", { name: "Monat" });
  await picker.getByTestId("month-picker-label").click();
  const popup = page.getByRole("dialog", { name: "Monat wählen" });
  if (d.getMonth() === 0) await popup.getByRole("button", { name: "Vorheriges Jahr" }).click();
  await popup.getByRole("button", { name: new RegExp(`^${label}`) }).click();
  await expect(picker.getByTestId("month-picker-label")).toHaveText(label);
}

async function logAdHocCourse(page: Page, studioName: string, courseTypeName: string, date: string, note: string) {
  await page.goto("/courses/log");
  await logAdHocViaForm(page, { studio: studioName, courseType: courseTypeName, date, start: "18:00", end: "19:00", note });
  await page.waitForURL("/courses");
}

test("Korrektur mit Vorschlägen: Kurs fehlt + Kurs zu viel, Admin übernimmt, Korrektur erstellt", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const trainerEmail = uniqueEmail("e2e-korrektur");
  const trainerName = uniqueName("E2E Korrektur");
  const studioName = uniqueName("E2E KV-Studio");
  const courseTypeName = uniqueName("KV-Kurs");

  // 1. Admin: Rechnungsanschrift, Studio, Kurstyp, Vereinbarung (37 € pro Kurs) ab Vormonat
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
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
    // 2. Trainer:in nimmt an, Admin bestätigt, zwei Kurse im Vormonat (10. und 12.)
    await openEmailLink(trainer, await getInviteLink(trainerEmail));
    await fillNewPassword(trainer, `E2e-${Date.now()}`);
    await trainer.getByRole("button", { name: "Neues Passwort setzen" }).click();
    await trainer.waitForURL("/");
    await trainer.goto("/profile?tab=contracts");
    const offer = trainer.getByRole("listitem").filter({ hasText: "37,00" });
    await acceptContractOffer(trainer, offer, { name: trainerName, kleinunternehmer: false });
    await expect(offer).toContainText("Aktiv");

    await page.goto("/trainers");
    const row = await findTeamRow(page, trainerEmail);
    await row.getByRole("button", { name: "Bestätigen" }).click();
    await expect(row.getByRole("button", { name: "Bestätigen" })).toHaveCount(0);

    await logAdHocCourse(trainer, studioName, courseTypeName, day10, "KV E2E 1");
    await logAdHocCourse(trainer, studioName, courseTypeName, day12, "KV E2E 2");

    // 3. Admin erstellt die Gutschrift (2 × 37,00 € + 19 % = 88,06 €)
    await page.goto("/billing");
    await showPreviousBillingMonth(page);
    const freshRow = page.getByTestId("billing-fresh").getByTestId("billing-preview-row").filter({ hasText: trainerName });
    await revealBillingRow(page, freshRow);
    await expect(freshRow).toContainText("88,06");
    await page.getByTestId("issue-billing-fresh").click();
    await page.getByTestId("confirm-issue").click();
    await expect(page.getByText(/^Erstellt:/)).toBeVisible();

    // 4. Trainer:in: „Kurs fehlt“ (17., anderer Kurs) und „Kurs zu viel“ (12., ausgefallen)
    await trainer.goto("/courses/billing");
    const openNote = trainer.getByTestId("open-credit-note");
    await expect(openNote).toContainText("88,06");
    await openNote.getByRole("button", { name: "Korrektur anfordern" }).click();
    const menu = trainer.getByRole("dialog", { name: "Korrektur anfordern" });
    await menu.getByTestId("correction-case-missing_session").click();

    const missing = trainer.getByRole("dialog", { name: "Kurs fehlt" });
    await missing.locator(`[data-day="${day17}"]`).click();
    await missing.getByTestId("correction-slot-other").click();
    const studioRadio = missing.getByRole("radio", { name: studioName });
    if ((await missing.getByTestId("correction-studio").count()) > 0 || (await studioRadio.count()) > 0) {
      await pickChoice(trainer, missing, "correction-studio", studioName);
    }
    await pickChoice(trainer, missing, "correction-course-type", courseTypeName);
    await missing.locator("#correction-start").fill("18:00");
    await missing.locator("#correction-end").fill("19:00");
    await missing.locator("#correction-end").press("Tab");
    await missing.locator("#correction-note").fill("Vertretung, spontan übernommen");
    await missing.getByTestId("add-correction-point").click();

    await menu.getByTestId("correction-case-extra_session").click();
    const extra = trainer.getByRole("dialog", { name: "Kurs zu viel" });
    await extra.getByTestId("correction-lines").getByRole("button", { name: new RegExp(short(day12)) }).click();
    await extra.getByRole("radio", { name: "Ausgefallen" }).click();
    await extra.getByTestId("add-correction-point").click();

    await expect(menu.getByTestId("correction-draft")).toContainText("Kurs fehlt");
    await expect(menu.getByTestId("correction-draft")).toContainText("Kurs zu viel");
    await menu.getByLabel("Nachricht an dein Studio").fill("Danke fürs Prüfen!");
    await menu.getByRole("button", { name: "Absenden (2 Punkte)" }).click();
    await expect(menu).toHaveCount(0);

    const requested = trainer.getByTestId("my-billing-document").filter({ hasText: "Korrektur angefordert" });
    await expect(requested.getByTestId("my-correction-points")).toContainText("Kurs fehlt");
    await expect(requested.getByTestId("my-correction-points")).toContainText("Kurs zu viel");
    await expect(trainer.getByTestId("my-correction-history")).toContainText("Du hast 2 Punkte eingereicht");

    // 5. Admin: kompakte Punkte, „Vorschläge prüfen“, „Alle übernehmen“, „Fertig“
    await page.reload();
    await showPreviousBillingMonth(page);
    const request = page
      .getByTestId("billing-review")
      .getByTestId("billing-correction-request")
      .filter({ hasText: trainerName });
    await revealBillingRow(page, request);
    await expect(request.getByTestId("billing-correction-point")).toHaveCount(2);
    await expect(request.getByTestId("billing-comment")).toHaveText("Danke fürs Prüfen!");
    await request.getByRole("button", { name: "Vorschläge prüfen (2)" }).click();

    const review = page.getByRole("dialog", { name: `Korrekturwunsch von ${trainerName}` });
    await expect(review.getByTestId("correction-card")).toHaveCount(2);
    await expect(review.getByTestId("correction-finish")).toContainText("Noch 2 offen");
    await review.getByTestId("correction-accept-all").click();
    await expect(review.locator('[data-testid="correction-card"][data-status="accepted"]')).toHaveCount(2);
    await review.getByTestId("correction-finish").click();
    await expect(review).toHaveCount(0);
    await expect(page.getByTestId("billing-notice")).toContainText("Übernommen");

    // 6. Person steht unter „Korrekturen“ (Aus Korrekturwunsch), Korrektur erstellen
    const changedRow = page
      .getByTestId("billing-corrections")
      .getByTestId("billing-preview-row")
      .filter({ hasText: trainerName });
    await revealBillingRow(page, changedRow);
    await expect(changedRow).toContainText("Aus Korrekturwunsch");
    await expect(changedRow).toContainText("1 Kurs nachgetragen");
    await expect(changedRow).toContainText("Storno");
    await expect(page.getByTestId("billing-correction-history")).toBeVisible();
    await page.getByTestId("issue-billing-corrections").click();
    await page.getByTestId("confirm-issue").click();
    await expect(page.getByText(/^Erstellt:/)).toBeVisible();

    // 7. Trainer:in sieht die neue Version mit den übernommenen Punkten und den Verlauf
    await trainer.goto("/courses/billing");
    const newNote = trainer.getByTestId("open-credit-note");
    await expect(newNote).toContainText("ersetzt");
    await expect(newNote.getByTestId("my-correction-points")).toContainText("Übernommen");
    await expect(trainer.getByTestId("my-correction-history")).toContainText("Neue Version");

    await endTrainerContract(page, trainerEmail);
  } finally {
    await trainerContext.close();
    const video = trainer.video();
    if (video) {
      await testInfo.attach("trainer-video", { path: await video.path(), contentType: "video/webm" });
    }
  }
});
