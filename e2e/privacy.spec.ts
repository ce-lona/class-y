import { test, expect } from "@playwright/test";
import { ensureAdminHasCompany, loginAsPlatformAdmin, uniqueEmail, uniqueName } from "./helpers";

// DSGVO-Flows gegen den lokalen Stack (`supabase start`, `supabase functions serve` für
// invite-trainer): Datenauskunft, Konto-Löschung durch Admins und Company-Offboarding.

test("Datenschutz: Firma-Export unter Firma, Datenauskunft und Konto löschen im Personen-Panel", async ({ page }) => {
  const personEmail = uniqueEmail("e2e-dsgvo");

  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  // Person mit offenem Vertragsangebot anlegen (wird beim Löschen komplett entfernt)
  await page.getByRole("button", { name: "Vereinbarung anbieten" }).click();
  await page.getByLabel("E-Mail-Adresse der Person").fill(personEmail);
  await page.getByLabel("Betrag (€)").fill("30");
  await page.getByLabel("Gültig ab").fill("2027-01-01");
  await page.getByRole("button", { name: "Angebot senden" }).click();
  await expect(page.getByText("Einladung und Angebot gesendet.")).toBeVisible();

  // /privacy führt zu Einstellungen › Firma; einen eigenen Datenschutz-Bereich gibt es nicht mehr
  await page.goto("/privacy");
  await expect(page).toHaveURL(/\/settings\?section=privacy/);
  await expect(page.getByRole("heading", { name: "Einstellungen", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: /Einstellungen/ }).getByRole("button", { name: "Datenschutz" })).toHaveCount(0);

  // Company-Export als CSV
  const companyDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Datenexport der Firma CSV" }).click();
  expect((await companyDownload).suggestedFilename()).toMatch(/^datenexport-.*\.csv$/);

  // Personal › Person: Datenauskunft als JSON
  await page.goto("/team");
  await page.getByTestId("team-row").filter({ hasText: personEmail }).click();
  const panel = page.getByTestId("person-panel");
  const personDownload = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Datenauskunft JSON" }).click();
  expect((await personDownload).suggestedFilename()).toMatch(/^datenauskunft-.*\.json$/);

  // Konto löschen mit Rückfrage
  await panel.getByRole("button", { name: "Konto löschen" }).click();
  const confirm = page.getByRole("dialog", { name: "Konto endgültig löschen?" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(page.getByText("Konto gelöscht.")).toBeVisible();
  await expect(page.getByTestId("team-row").filter({ hasText: personEmail })).toHaveCount(0);
});

test("Offboarding: Löschung einplanen und zurücknehmen", async ({ page }) => {
  const companyName = uniqueName("E2E Offboarding Firma");

  await loginAsPlatformAdmin(page);
  await page.goto("/companies");
  await page.getByRole("button", { name: "Neue Firma" }).click();
  await page.getByLabel("Name").fill(companyName);
  await page.getByRole("button", { name: "Firma anlegen" }).click();
  await page.getByRole("link", { name: new RegExp(companyName) }).click();
  await expect(page.getByRole("heading", { name: companyName })).toBeVisible();

  // Datenschutz-Karte › Verwalten öffnet Export, Konten und Offboarding in der Seitenleiste
  await page.getByRole("button", { name: "Verwalten" }).click();
  const panel = page.getByRole("dialog", { name: "Datenschutz" });
  await panel.getByRole("button", { name: "Löschung in 30 Tagen einplanen" }).click();
  // Bestätigung
  await panel.getByRole("button", { name: "Löschung in 30 Tagen einplanen" }).click();
  await expect(panel.getByText("Löschung geplant")).toBeVisible();
  await expect(panel.getByText("Endgültige Löschung am")).toBeVisible();

  await panel.getByRole("button", { name: "Löschung zurücknehmen" }).click();
  await expect(panel.getByText("Löschung geplant")).toHaveCount(0);
});
