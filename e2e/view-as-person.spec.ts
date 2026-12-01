import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  findTeamRow,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

// Plattform: „Als Person ansehen“ aus dem Personen-Panel. Trainer-Bereich der Person nur lesend,
// gelbe Leiste mit Namen, kein „Kurs eintragen“, Start und Ende im Verlauf der Firma.
test("Plattform: Als Person ansehen zeigt die Trainer-Sicht nur lesend und steht im Verlauf", async ({
  page,
  browser,
}, testInfo) => {
  const name = uniqueName("E2E Ansicht");

  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const { context, email } = await createActiveTrainer(page, browser, testInfo, { name });

  try {
    await page.goto("/team");
    await (await findTeamRow(page, name)).click();
    await page.getByTestId("person-panel").getByTestId("view-as-person").click();

    await expect(page).toHaveURL(/\/courses$/);
    const bar = page.getByTestId("view-as-bar");
    await expect(bar).toContainText(`Ansicht als ${name}, nur lesend`);
    await expect(page.getByRole("main")).toHaveAttribute("data-readonly", "");
    // Nur lesend: kein „Kurs eintragen“ in der Navigation
    await expect(page.getByRole("button", { name: "Kurs eintragen" })).toHaveCount(0);
    // Nur die Bereiche der Person: kein Plattform-Abschnitt, Plattform-Seiten leiten weiter
    await expect(page.getByTestId("nav-section-platform")).toHaveCount(0);
    await page.goto("/companies");
    await expect(page).not.toHaveURL(/\/companies/);

    // Profil zeigt die Person, nicht die Plattform-Admin
    await page.goto("/profile");
    await expect(page.getByRole("main")).toContainText(email);

    await bar.getByTestId("view-as-end").click();
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole("main")).not.toHaveAttribute("data-readonly");

    await page.goto("/settings?section=log");
    const log = page.getByTestId("audit-log");
    await expect(log.getByText(`Als ${name} angesehen (nur lesend)`).first()).toBeVisible();
    await expect(log.getByText(`Ansicht als ${name} beendet`).first()).toBeVisible();
  } finally {
    const end = page.getByTestId("view-as-end");
    if (await end.isVisible()) {
      await end.click();
      await expect(end).toHaveCount(0);
    }
    await endTrainerContract(page, email);
    await context.close();
  }
});
