import { test, expect } from "@playwright/test";
import { loginAsPlatformAdmin, uniqueName } from "./helpers";

test("Studio-Admin-Shell: Studio anlegen und Detailseite prüfen", async ({ page }) => {
  await loginAsPlatformAdmin(page);

  // /studios leitet in Einstellungen › Studios um
  await page.goto("/studios");
  await expect(page).toHaveURL(/\/settings\?section=studios/);
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await expect(nav.locator('a[href="/overview"]')).toBeVisible();
  for (const name of ["Kurse", "Kurspläne", "Team", "Abrechnung"]) {
    await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Einstellungen", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Studios" })).toBeVisible();

  const studioName = uniqueName("E2E Shell Studio");
  await page.getByRole("button", { name: "Neues Studio" }).click();
  await page.getByLabel("Name").fill(studioName);
  await page.getByRole("button", { name: "Studio anlegen" }).click();

  const row = page.getByRole("link", { name: studioName });
  await expect(row).toBeVisible();
  await expect(page.getByText("Kein aktiver Plan").first()).toBeVisible();

  await row.click();
  await expect(page.getByRole("heading", { name: studioName })).toBeVisible();
  await expect(page.getByText("Noch kein Kursplan für dieses Studio.")).toBeVisible();
  await expect(page.getByText("Noch keine Trainer zugewiesen.")).toBeVisible();

  // Änderungsverlauf (Einstellungen › Verlauf) zeigt das neue Studio
  await page.goto("/settings?section=log");
  const log = page.getByTestId("audit-log");
  await expect(log.getByText(`Studio „${studioName}“ angelegt`)).toBeVisible();
  await log.getByRole("button", { name: /^Studio/ }).click();
  await expect(log.getByRole("row").filter({ hasText: studioName })).toBeVisible();
});

test("Team: Person hinzufügen mit Rollenwahl und Seitenpanel einer Person", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();

  // Ein Schritt: Rollenwahl oben, darunter das passende Formular
  await page.getByRole("button", { name: "Person hinzufügen" }).click();
  const drawer = page.getByRole("dialog", { name: "Person hinzufügen" });
  await expect(drawer.getByRole("radio", { name: /Trainer:in/ })).toHaveAttribute("aria-checked", "true");
  await expect(drawer.getByLabel("E-Mail-Adresse der Person")).toBeVisible();
  await drawer.getByRole("radio", { name: /^Admin/ }).click();
  await expect(drawer.getByRole("radio", { name: /^Admin/ })).toHaveAttribute("aria-checked", "true");
  await expect(drawer.locator("#admin-email")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);

  // Klick auf eine Person öffnet das Seitenpanel
  await page.getByRole("row").nth(1).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Stammdaten" })).toBeVisible();
});

test("Plattform: Als Firmen-Admin ansehen ist nur lesend und steht im Verlauf", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await page.goto("/overview");
  await page.getByRole("button", { name: "Als Firmen-Admin ansehen" }).click();
  const bar = page.getByTestId("view-as-bar");
  await expect(bar).toContainText("nur lesend");

  // Schreibende Knöpfe sind gesperrt, Navigation bleibt bedienbar
  await page.goto("/settings?section=studios");
  const newStudio = page.getByRole("button", { name: "Neues Studio" });
  await newStudio.hover();
  const reason = page.getByRole("tooltip").filter({ hasText: "Änderungen gesperrt" });
  await expect(reason).toBeVisible();
  // Klick wird abgefangen: kein Formular, stattdessen der Grund
  await newStudio.click();
  await expect(reason).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/settings?section=log");
  await expect(page.getByTestId("audit-log").getByText(/Als Firmen-Admin angesehen/).first()).toBeVisible();

  await bar.getByRole("button", { name: "Ansicht beenden" }).click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("main")).not.toHaveAttribute("data-readonly");
});
