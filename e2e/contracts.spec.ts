import { test, expect, type Locator, type Page } from "@playwright/test";
import {
  fillNewPassword,
  acceptContractOffer,
  endContractInDrawer,
  ensureAdminHasCompany,
  findTeamRow,
  getInviteLink,
  loginAsPlatformAdmin,
  uniqueEmail,
  openEmailLink,
  openEarlierContracts,
} from "./helpers";

// Vertragsfluss gegen den lokalen Stack: braucht `supabase start`, `supabase functions serve`
// (invite-trainer) und Mailpit. Admin (/trainers) und Trainer:in (/profile, Spalte Verträge)
// laufen in getrennten Browser-Kontexten.

function trainerRow(page: Page, amount: string): Locator {
  return page.getByRole("listitem").filter({ hasText: amount });
}

async function offerContract(page: Page, email: string, amount: string) {
  await page.getByRole("button", { name: "Vereinbarung anbieten" }).click();
  await page.getByLabel("E-Mail-Adresse der Person").fill(email);
  await page.getByLabel("Betrag (€)").fill(amount);
  await page.getByLabel("Gültig ab").fill("2027-01-01");
  await page.getByRole("button", { name: "Angebot senden" }).click();
}

test("Vertrag: einladen, annehmen, zweites Angebot ablehnen, beenden", async ({
  page,
  browser,
}, testInfo) => {
  // Viele Schritte mit zwei Browsern; auf dem CI-Dev-Server knapp über 30 s.
  test.setTimeout(60_000);
  const trainerEmail = uniqueEmail("e2e-trainer");
  const trainerPassword = `E2e-${Date.now()}`;

  // Admin bietet unter /trainers einer noch unbekannten Person einen Vertrag an
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  await offerContract(page, trainerEmail, "42,50");
  await expect(page.getByText("Einladung und Angebot gesendet.")).toBeVisible();
  await expect(await findTeamRow(page, trainerEmail)).toContainText("Angebot nicht angenommen");

  // Trainer:in: Einladungslink → Passwort setzen → Angebot im Profil annehmen
  const trainerContext = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
    recordVideo: { dir: testInfo.outputPath("trainer-video") },
  });
  const trainer = await trainerContext.newPage();
  try {
    await openEmailLink(trainer, await getInviteLink(trainerEmail));
    await expect(trainer.getByRole("heading", { name: "Neues Passwort setzen" })).toBeVisible();
    await fillNewPassword(trainer, trainerPassword);
    await trainer.getByRole("button", { name: "Neues Passwort setzen" }).click();
    await trainer.waitForURL((url) => !url.pathname.startsWith("/reset-password"));

    await trainer.goto("/profile");
    const offer = trainerRow(trainer, "42,50");
    await expect(offer).toContainText("Wartet auf Annahme");
    await acceptContractOffer(trainer, offer);
    await expect(offer).toContainText("Aktiv");
    await expect(offer.getByRole("button", { name: "Annehmen" })).toHaveCount(0);

    // Admin sieht den aktiven Vertrag im Panel und bietet zusätzlich einen zweiten an (Konto existiert)
    await page.reload();
    const rowAfterAccept = await findTeamRow(page, trainerEmail);
    await expect(rowAfterAccept).toContainText("Stammdaten noch nicht bestätigt");
    await offerContract(page, trainerEmail, "30,00");
    await expect(page.getByText("Angebot gesendet. Die Person muss es noch annehmen.")).toBeVisible();

    // Trainer:in lehnt das zweite Angebot ab
    await trainer.reload();
    const second = trainerRow(trainer, "30,00");
    await second.getByRole("button", { name: "Ablehnen" }).click();
    // Abgelehnte Angebote wandern unter „Frühere Vereinbarungen“ (eingeklappt).
    await openEarlierContracts(trainer);
    await expect(second).toContainText("Abgelehnt");

    // Admin sieht das abgelehnte Angebot im Panel unter „Frühere Vereinbarungen“ und beendet den aktiven Vertrag
    await page.reload();
    const active = await findTeamRow(page, trainerEmail);
    await active.click();
    const panel = page.getByTestId("person-panel");
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: /Frühere Vereinbarungen/ }).click();
    await expect(panel).toContainText("30,00");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    await endContractInDrawer(page, active);

    await trainer.reload();
    await openEarlierContracts(trainer);
    await expect(trainerRow(trainer, "42,50")).toContainText("Beendet");
  } finally {
    await trainerContext.close();
    const video = trainer.video();
    if (video) {
      await testInfo.attach("trainer-video", { path: await video.path(), contentType: "video/webm" });
    }
  }
});
