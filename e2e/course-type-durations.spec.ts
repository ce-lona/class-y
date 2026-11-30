import { test, expect } from "@playwright/test";
import { ensureAdminHasCompany, loginAsPlatformAdmin, uniqueName } from "./helpers";

test("Kurstyp mit mehreren Zeitformaten anlegen, Standard wählen und ändern", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const name = uniqueName("E2E Formate");

  // 1. Neuer Kurstyp mit 45 und 60 Min.; die zuerst gewählte Dauer ist der Standard.
  await page.goto("/settings?section=courses");
  await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
  const editor = page.getByTestId("course-type-editor");
  await editor.getByLabel("Kursname").fill(name);
  await editor.getByLabel("Eigene Dauer (Min.)").fill("45");
  await editor.getByLabel("Eigene Dauer (Min.)").press("Enter");
  await editor.getByLabel("Eigene Dauer (Min.)").fill("60");
  await editor.getByLabel("Eigene Dauer (Min.)").press("Enter");

  // 2. Aktive 60 noch mal antippen: wird zum Standard (★).
  const durations = editor.getByRole("group", { name: "Dauer" });
  await durations.getByRole("button", { name: /^60 Min\./ }).click();
  await expect(durations.getByRole("button", { name: /^60 Min\./ }).getByLabel("Standard")).toBeVisible();
  await editor.getByRole("button", { name: "Kurstyp anlegen" }).click();

  // 3. Liste zeigt beide Formate, der Standard ist hervorgehoben.
  const row = page.getByRole("button", { name: `${name} Bearbeiten` });
  await expect(row).toContainText("45 · 60 Min.");
  await expect(row.locator("b")).toHaveText("60");

  // 4. Bearbeiten: 45 abwählen (1. Tippen macht sie zum Standard, 2. Tippen schaltet sie ab) und speichern.
  await row.click();
  const edit = page.getByTestId("course-type-editor");
  const chip45 = edit.getByRole("group", { name: "Dauer" }).getByRole("button", { name: /^45 Min\./ });
  await chip45.click();
  await chip45.click();
  await expect(chip45).toHaveAttribute("aria-pressed", "false");
  await edit.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("button", { name: `${name} Bearbeiten` })).toContainText("60 Min.");
  // Nicht nur "45" prüfen: der Zeitstempel im Namen kann "45" enthalten.
  await expect(page.getByRole("button", { name: `${name} Bearbeiten` })).not.toContainText("45 ·");
});
