import { test, expect } from "@playwright/test";
import { createActiveTrainer, endTrainerContract, ensureAdminHasCompany, loginAsPlatformAdmin, uniqueName } from "./helpers";

// Mehrere Rollen: Wer Firmen-Admin ist und zugleich eine aktive Vereinbarung hat, bekommt in der
// Sidebar je Rolle einen Abschnitt („Admin“ und „Trainer:in“), einklappbar, ohne Trainer-Bottom-Bar.
test("Sidebar: Admin mit aktiver Vereinbarung sieht Abschnitte Admin und Trainer:in", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const { trainer, context, email } = await createActiveTrainer(page, browser, testInfo);

  try {
    // Nur Trainer:in: keine Abschnitte, Meine Kurse direkt in der Navigation
    await trainer.goto("/courses");
    const nav = trainer.getByRole("navigation", { name: "Hauptnavigation" });
    await expect(nav.getByRole("link", { name: "Meine Kurse" })).toBeVisible();
    await expect(trainer.getByTestId("nav-section-trainer")).toHaveCount(0);

    // Admin macht die Person zusätzlich zur Firmen-Admin
    await page.goto("/team");
    await page.getByRole("button", { name: "Person hinzufügen" }).click();
    const drawer = page.getByRole("dialog", { name: "Person hinzufügen" });
    await drawer.getByRole("radio", { name: /^Admin/ }).click();
    await drawer.locator("#admin-name").fill(uniqueName("E2E Admin-Trainer"));
    await drawer.locator("#admin-email").fill(email);
    await drawer.getByRole("button", { name: "Einladen" }).click();
    await expect(page.getByText("Admin hinzugefügt.")).toBeVisible();

    // Jetzt zwei Abschnitte: Firmenrolle und Trainer:in
    await trainer.goto("/overview");
    await expect(trainer.getByTestId("nav-section-company")).toHaveText(/Admin/);
    const trainerSection = trainer.getByTestId("nav-section-trainer");
    await expect(trainerSection).toHaveText(/Trainer:in/);
    await expect(nav.getByRole("link", { name: "Übersicht" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Meine Abrechnung" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Kurs eintragen" })).toBeVisible();
    await expect(trainer.getByTestId("trainer-bottom-bar")).toBeHidden();

    // Abschnitt einklappen und wieder aufklappen
    await trainerSection.click();
    await expect(trainerSection).toHaveAttribute("aria-expanded", "false");
    await expect(nav.getByRole("link", { name: "Meine Kurse" })).toHaveCount(0);
    await trainerSection.click();
    await nav.getByRole("link", { name: "Meine Kurse" }).click();
    await expect(trainer).toHaveURL(/\/courses$/);

    // Handy: Trainer-Leiste statt Sidebar, Admin-Seiten mit Hinweis auf den Desktop
    await trainer.setViewportSize({ width: 390, height: 844 });
    await trainer.goto("/overview");
    await expect(trainer.getByTestId("trainer-bottom-bar")).toBeVisible();
    await expect(trainer.getByTestId("admin-on-desktop")).toBeVisible();
    await trainer.getByTestId("admin-on-desktop").getByRole("link", { name: "Zu Meine Kurse" }).click();
    await expect(trainer).toHaveURL(/\/courses$/);
    await expect(trainer.getByTestId("admin-on-desktop")).toHaveCount(0);
    // Kein Avatar-Menü mehr oben: Hinweis, Darstellung und Abmelden stehen im Profil
    await expect(trainer.getByRole("button", { name: "Konto-Menü" })).toHaveCount(0);
    await trainer.getByTestId("trainer-bottom-bar").getByRole("link", { name: "Profil" }).click();
    await expect(trainer.getByTestId("profile-app").getByTestId("admin-on-desktop-hint")).toBeVisible();
  } finally {
    await endTrainerContract(page, email);
    await context.close();
  }
});
