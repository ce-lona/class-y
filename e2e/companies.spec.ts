import { test, expect } from "@playwright/test";
import { loginAsPlatformAdmin, uniqueName } from "./helpers";

test("Firma anlegen, Studio anlegen, Admin hinzufügen", async ({ page }) => {
  await loginAsPlatformAdmin(page);

  const companyName = uniqueName("E2E Test Firma");
  const studioName = uniqueName("E2E Test Studio");
  const adminEmail = process.env.E2E_PLATFORM_ADMIN_EMAIL!;

  // Company anlegen
  await page.goto("/companies");
  await page.getByRole("button", { name: "Neue Firma" }).click();
  await page.getByLabel("Name").fill(companyName);
  await page.getByRole("button", { name: "Firma anlegen" }).click();
  await expect(page.getByRole("link", { name: new RegExp(companyName) })).toBeVisible();

  // In die Company-Detailseite wechseln
  await page.getByRole("link", { name: new RegExp(companyName) }).click();
  await expect(page.getByRole("heading", { name: companyName })).toBeVisible();

  // Studio anlegen (Formular öffnet sich in der Seitenleiste)
  await page.getByRole("button", { name: "Studio", exact: true }).click();
  await page.getByLabel("Name").fill(studioName);
  await page.getByRole("button", { name: "Studio anlegen" }).click();
  await expect(page.getByRole("main").getByText(studioName)).toBeVisible();

  // Admin hinzufügen (eigener Account, da einziger bekannter existierender Nutzer)
  await page.getByRole("button", { name: "Einladen" }).click();
  await page.locator("#admin-email").fill(adminEmail);
  await page.getByRole("button", { name: "Admin hinzufügen" }).click();
  await expect(page.getByText(adminEmail)).toBeVisible();
});
