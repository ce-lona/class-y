import { test, expect } from "@playwright/test";
import { ensureAdminHasCompany, findTeamRow, loginAsPlatformAdmin, uniqueEmail, uniqueName } from "./helpers";

// Plattform: „Als Person ansehen“ geht auch bei Personen ohne Vereinbarung und zeigt deren Sicht.
// Hier Buchhaltung: öffnet die Abrechnung, Navigation wie bei der Buchhaltung (nur Abrechnung),
// nur lesend, Start und Ende im Verlauf.
test("Plattform: Als Person ansehen zeigt bei Buchhaltung deren Abrechnungs-Sicht nur lesend", async ({ page }) => {
  const email = uniqueEmail("e2e-ansicht-buchhaltung");
  const name = uniqueName("E2E Ansicht BK");

  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  // Buchhaltung ohne Mail anlegen
  await page.goto("/team");
  await page.getByRole("button", { name: "Person hinzufügen" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: /^Buchhaltung/ }).click();
  await page.locator("#bookkeeper-name").fill(name);
  await page.locator("#bookkeeper-email").fill(email);
  await page.getByRole("button", { name: "Hinzufügen", exact: true }).click();
  await expect(page.getByTestId("bookkeeper-invite-link")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Schließen", exact: true }).first().click();

  try {
    await (await findTeamRow(page, name)).click();
    await page.getByTestId("person-panel").getByTestId("view-as-person").click();

    await page.waitForURL("/billing");
    const bar = page.getByTestId("view-as-bar");
    await expect(bar).toContainText("nur lesend");
    await expect(page.getByRole("main")).toHaveAttribute("data-readonly", "");

    // Navigation der Buchhaltung: Abrechnung ja, übrige Admin-Seiten und Einstellungen nein.
    // Nach Ziel statt Name prüfen: der Plattform-Abschnitt hat ebenfalls eine „Übersicht“.
    const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
    await expect(nav.locator('a[href="/billing"]')).toBeVisible();
    for (const href of ["/overview", "/monitoring", "/plans", "/team", "/trainers"]) {
      await expect(nav.locator(`a[href="${href}"]`)).toHaveCount(0);
    }
    await expect(page.locator('a[href="/settings"]')).toHaveCount(0);
    await expect(page.getByTestId("billing-read-only")).toBeVisible();

    await bar.getByTestId("view-as-end").click();
    await expect(bar).toHaveCount(0);

    await page.goto("/settings?section=log");
    const log = page.getByTestId("audit-log");
    await expect(log.getByText(/angesehen \(nur lesend\)/).first()).toBeVisible();
  } finally {
    // Aufräumen: Ansicht beenden (falls noch aktiv), Buchhaltung entfernen
    const end = page.getByTestId("view-as-end");
    if (await end.isVisible()) {
      await end.click();
      await expect(end).toHaveCount(0);
    }
    await page.goto("/team");
    await (await findTeamRow(page, name)).click();
    await page.getByRole("button", { name: "Rolle und Rechte bearbeiten" }).click();
    await page.getByRole("button", { name: "In Buchhaltung bearbeiten" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByTestId("bookkeeper-card").filter({ hasText: email }).getByRole("button", { name: "Entfernen" }).click();
    await expect(page.getByTestId("bookkeeper-card").filter({ hasText: email })).toHaveCount(0);
  }
});
