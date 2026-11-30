import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  findTeamRow,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

// Personal › Person (Seitenpanel, zweispaltig): Abrechnungsnummer im Kopf, Abschnitte einzeln
// bearbeiten, Rückfrage mit Auswirkungen beim Speichern, Firma pflegt Stammdaten (gilt als
// bestätigt), Panel lässt sich während des Bearbeitens nicht schließen.
test("Personen-Panel: Nummer im Kopf, Stammdaten durch die Firma, Auswirkungen beim Speichern", async ({
  page,
  browser,
}, testInfo) => {
  const name = uniqueName("E2E Panel");

  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const { context, email } = await createActiveTrainer(page, browser, testInfo, { name });

  try {
    await page.goto("/team");
    await (await findTeamRow(page, name)).click();
    const panel = page.getByTestId("person-panel");
    await expect(panel.getByRole("heading", { name })).toBeVisible();
    await expect(panel.getByTestId("panel-billing-number")).toHaveText(/^Nr\. \S+/);
    await expect(panel.getByTestId("panel-roles")).toContainText("Trägt eigene Kurse ein");

    // Stammdaten bearbeiten: Telefon ändern, Rückfrage zeigt die Folgen
    const master = panel.getByTestId("panel-master-data");
    await master.getByRole("button", { name: "Stammdaten bearbeiten" }).click();
    await master.getByLabel("Telefon").fill("0251 4711");

    // Während des Bearbeitens lässt sich das Panel nicht schließen
    await panel.getByRole("button", { name: "Schließen" }).click();
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("Erst speichern oder abbrechen.");

    await master.getByRole("button", { name: "Speichern" }).click();
    const effects = page.getByRole("dialog", { name: "Beim Speichern passiert Folgendes" });
    await expect(effects).toContainText("gelten mit dem Speichern als von dir bestätigt");
    await effects.getByRole("button", { name: "Speichern" }).click();
    await expect(master).toContainText("0251 4711");
    await expect(panel.getByTestId("confirm-tag")).toContainText("Von dir bestätigt");

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  } finally {
    await endTrainerContract(page, email);
    await context.close();
  }
});
