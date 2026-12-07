import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  findTeamRow,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

// Benachrichtigungen Stufe 0: Formatgruppe in Einstellungen › Kurse anlegen, in der Vereinbarung
// einer Person die ganze Gruppe eintragen, die Person sieht ihre Formate im Profil.
test("Formatgruppe anlegen und als Formate in eine Vereinbarung eintragen", async ({ page, browser }, testInfo) => {
  const typeName = uniqueName("E2E Tanzformat");
  const groupName = uniqueName("E2E Tanz");
  const personName = uniqueName("E2E Formate");

  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  // 1. Kursformat anlegen
  await page.goto("/settings?section=courses");
  await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
  const editor = page.getByTestId("course-type-editor");
  await editor.getByLabel("Kursname").fill(typeName);
  await editor.getByLabel("Eigene Dauer (Min.)").fill("60");
  await editor.getByLabel("Eigene Dauer (Min.)").press("Enter");
  await editor.getByRole("button", { name: "Kurstyp anlegen" }).click();
  await expect(page.getByRole("button", { name: `${typeName} Bearbeiten` })).toBeVisible();

  // 2. Formatgruppe mit dem Format anlegen
  const groups = page.getByTestId("course-type-groups");
  await groups.getByRole("button", { name: "Gruppe" }).click();
  const groupEditor = page.getByTestId("course-type-group-editor");
  await groupEditor.getByLabel("Name").fill(groupName);
  await groupEditor.getByRole("group", { name: "Formate" }).getByRole("button", { name: typeName }).click();
  await groupEditor.getByRole("button", { name: "Anlegen" }).click();
  await expect(groups).toContainText(groupName);
  await expect(groups).toContainText(typeName);

  const { trainer, context, email } = await createActiveTrainer(page, browser, testInfo, { name: personName });
  try {
    // 3. Vereinbarung: ganze Gruppe eintragen
    await page.goto("/team");
    await (await findTeamRow(page, personName)).click();
    const panel = page.getByTestId("person-panel");
    const agreement = panel.getByTestId("panel-agreement");
    await expect(agreement.getByTestId("agreement-formats")).toHaveText("Alle Formate");
    await agreement.getByRole("button", { name: "Vereinbarung bearbeiten" }).click();
    const picker = agreement.getByTestId("contract-formats-picker");
    await picker.getByRole("checkbox", { name: groupName }).check();
    await expect(picker).toContainText(`Ganze Gruppe: ${groupName}`);
    await agreement.getByRole("button", { name: "Speichern" }).click();
    const effects = page.getByRole("dialog", { name: "Beim Speichern passiert Folgendes" });
    if (await effects.isVisible().catch(() => false)) await effects.getByRole("button", { name: "Speichern" }).click();
    await expect(agreement.getByTestId("agreement-formats")).toContainText(typeName);

    // 4. Die Person sieht ihre Formate in der eigenen Vereinbarung
    await trainer.goto("/profile");
    await expect(trainer.getByTestId("my-contract-formats").first()).toContainText(typeName);
  } finally {
    await endTrainerContract(page, email);
    await context.close();
  }
});
