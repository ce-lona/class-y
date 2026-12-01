import { test, expect } from "@playwright/test";
import { ensureAdminHasCompany, loginAsPlatformAdmin, uniqueName } from "./helpers";

test("Einstellungen: Rechte speichern direkt mit kurzem Häkchen, Kacheln warnen bei ungespeicherten Änderungen", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  await page.goto("/settings?section=company");

  // Kurskoordinations-Rechte erscheinen ab 2 Studios in der Firma.
  const studios = page.locator("#studios");
  const countBadge = studios.locator("[data-slot=badge]").first();
  await expect(countBadge).toBeVisible();
  let studioCount = Number((await countBadge.textContent())?.trim() ?? "0");
  while (studioCount < 2) {
    await studios.getByRole("button", { name: "Neues Studio" }).click();
    const drawer = page.getByRole("dialog", { name: "Neues Studio" });
    await drawer.getByLabel("Name").fill(uniqueName("E2E Rechte-Studio"));
    await drawer.getByRole("button", { name: "Studio anlegen" }).click();
    studioCount += 1;
    await expect(countBadge).toHaveText(String(studioCount));
  }

  // 1. Rechte der Kurskoordination: kein Speichern-Button, sofortiges Auto-Save + vorübergehendes ✓-Badge.
  const perms = page.getByTestId("studio-admin-permissions");
  await expect(perms).toBeVisible();
  await expect(perms.getByRole("button", { name: "Speichern" })).toHaveCount(0);

  const billingGroup = perms.getByRole("radiogroup", { name: "Abrechnungen ausstellen" });
  const allowedRadio = billingGroup.getByRole("radio", { name: "Darf", exact: true });
  const deniedRadio = billingGroup.getByRole("radio", { name: "Darf nicht", exact: true });
  const wasAllowed = (await allowedRadio.getAttribute("aria-checked")) === "true";
  const targetRadio = wasAllowed ? deniedRadio : allowedRadio;
  const originalRadio = wasAllowed ? allowedRadio : deniedRadio;

  try {
    await targetRadio.click();
    await expect(targetRadio).toHaveAttribute("aria-checked", "true");
    const savedBadge = perms.getByLabel("Rechte gespeichert.");
    await expect(savedBadge).toBeVisible();
    // Das ✓-Badge blendet sich nach 3 Sekunden wieder aus.
    await expect(savedBadge).toHaveCount(0, { timeout: 6_000 });

    await page.reload();
    const reloadedGroup = page
      .getByTestId("studio-admin-permissions")
      .getByRole("radiogroup", { name: "Abrechnungen ausstellen" });
    await expect(
      reloadedGroup.getByRole("radio", { name: wasAllowed ? "Darf nicht" : "Darf", exact: true }),
    ).toHaveAttribute("aria-checked", "true");
  } finally {
    // Ursprünglichen Stand wiederherstellen, damit andere Tests unveränderte Rechte sehen.
    if (
      (await originalRadio.isVisible()) &&
      (await originalRadio.getAttribute("aria-checked")) !== "true"
    ) {
      await originalRadio.click();
      await expect(perms.getByLabel("Rechte gespeichert.")).toBeVisible();
    }
  }

  // 2. Firmendaten-Kacheln: Warnung bei ungespeicherten Änderungen beim Tab- und Kachel-Wechsel.
  const addressTile = page.locator("#company-address");
  await addressTile.getByRole("button", { name: "Ändern" }).click();
  const phoneInput = addressTile.locator("#cmd-phone");
  await expect(phoneInput).toBeVisible();
  const currentPhone = await phoneInput.inputValue();
  const dirtyPhone = currentPhone === "0123456789" ? "0987654321" : "0123456789";
  await phoneInput.fill(dirtyPhone);

  const settingsNav = page.getByRole("navigation", { name: "Einstellungen" });

  // Tab-Wechsel abbrechen → Seite und ungespeicherte Eingabe bleiben erhalten.
  let tabDialogMessage: string | null = null;
  page.once("dialog", async (dialog) => {
    tabDialogMessage = dialog.message();
    await dialog.dismiss();
  });
  await settingsNav.getByRole("button", { name: "Kurse" }).click();
  expect(tabDialogMessage).toContain("nicht gespeichert");
  await expect(page).toHaveURL(/\/settings\?section=company/);
  await expect(phoneInput).toHaveValue(dirtyPhone);

  // Andere Kachel öffnen abbrechen → Anschrift-Kachel bleibt im Bearbeiten-Modus.
  let tileDialogMessage: string | null = null;
  page.once("dialog", async (dialog) => {
    tileDialogMessage = dialog.message();
    await dialog.dismiss();
  });
  await page.locator("#company-master-data").getByRole("button", { name: "Ändern" }).click();
  expect(tileDialogMessage).toContain("nicht gespeichert");
  await expect(phoneInput).toHaveValue(dirtyPhone);

  // Tab-Wechsel bestätigen → Wechsel zu Kurse erfolgt.
  page.once("dialog", async (dialog) => {
    await dialog.accept();
  });
  await settingsNav.getByRole("button", { name: "Kurse" }).click();
  await expect(page).toHaveURL(/\/settings\?section=courses/);
});
