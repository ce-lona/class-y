import { test, expect } from "@playwright/test";
import { createStudioInSettings, loginAsPlatformAdmin, uniqueName } from "./helpers";

test("Studio-Admin-Shell: Studio anlegen und Detailseite prüfen", async ({ page }) => {
  await loginAsPlatformAdmin(page);

  // /studios leitet in Einstellungen › Studios um
  await page.goto("/studios");
  await expect(page).toHaveURL(/\/settings\?section=studios/);
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await expect(nav.locator('a[href="/overview"]')).toBeVisible();
  for (const name of ["Kurse", "Kurspläne", "Personal", "Abrechnung"]) {
    await expect(nav.getByRole("link", { name: new RegExp(`^${name}(\\s+\\d+)?$`) })).toBeVisible();
  }
  // Plattform-Admins haben zusätzlich „Einstellungen“ der Plattform (/platform-settings).
  await expect(page.locator('a[href="/settings"]')).toBeVisible();
  await expect(page.getByRole("heading", { name: "Studios" })).toBeVisible();

  const studioName = uniqueName("E2E Shell Studio");
  await createStudioInSettings(page, studioName);

  const row = page.getByRole("link", { name: studioName });
  await expect(row).toBeVisible();
  await expect(page.getByText("Kein aktiver Plan").first()).toBeVisible();

  // Ab dem 2. Studio zeigt „Neues Studio“ einen Preis-Hinweis und fragt vor dem Anlegen nach.
  const cancelledStudio = uniqueName("E2E Abgebrochenes Studio");
  await page.getByRole("button", { name: "Neues Studio" }).click();
  const drawer = page.getByRole("dialog", { name: "Neues Studio" });
  await expect(drawer.getByTestId("studio-extra-price-hint")).toBeVisible();
  await drawer.getByLabel("Name").fill(cancelledStudio);
  await drawer.getByRole("button", { name: "Studio anlegen" }).click();
  const priceDialog = page.getByTestId("studio-price-confirm");
  await expect(priceDialog).toBeVisible();
  await expect(priceDialog).toContainText(cancelledStudio);
  await priceDialog.getByRole("button", { name: "Abbrechen", exact: true }).last().click();
  await expect(priceDialog).toHaveCount(0);
  await drawer.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(page.getByRole("link", { name: cancelledStudio })).toHaveCount(0);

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

  // Suche und Zeitraum laufen auf dem Server, Zähler darunter („x von y Einträgen“)
  await log.getByRole("searchbox", { name: "Änderung oder Person suchen…" }).fill(studioName);
  await expect(log.getByRole("row")).toHaveCount(2); // Kopfzeile + Treffer
  await expect(log.getByTestId("audit-log-count")).toHaveText("1 von 1 Einträgen");
  await log.getByRole("button", { name: "7 Tage" }).click();
  await expect(log.getByRole("row").filter({ hasText: studioName })).toBeVisible();
  await expect(log.getByTestId("audit-person-filter")).toBeVisible();
});

test("Personal: Person hinzufügen mit Rollenwahl und Seitenpanel einer Person", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: "Personal", level: 1 })).toBeVisible();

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
  await page.getByTestId("team-row").first().click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Stammdaten" })).toBeVisible();
});

test("Personal: Listen-Schema mit Prüf-Card, Shortcut-Pills und Spaltenfiltern; Übersicht öffnet Person", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: "Personal", level: 1 })).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);

  // Shortcut-Pills mit Anzahl; „Verwaltung“ setzt den Rollenfilter, „Alle“ setzt zurück
  const pills = page.getByRole("group", { name: "Schnellfilter" });
  await expect(pills.getByRole("button", { name: /^Alle/ })).toHaveAttribute("aria-pressed", "true");
  await pills.getByRole("button", { name: /^Verwaltung/ }).click();
  await expect(pills.getByRole("button", { name: /^Verwaltung/ })).toHaveAttribute("aria-pressed", "true");
  const chips = page.getByTestId("filter-chips");
  await expect(chips).toContainText("Rolle:");
  const list = page.getByTestId("team-list");
  await expect(list.getByTestId("team-row").first().or(list.locator("[data-empty]"))).toBeVisible();
  await pills.getByRole("button", { name: /^Alle/ }).click();
  await expect(chips).toHaveCount(0);

  // Spaltenfilter Rolle: Popover mit Werten und Anzahl, „Fertig“ schließt
  await page.getByTestId("column-filter-role").click();
  const popup = page.getByTestId("column-filter-popup-role");
  await expect(popup.getByRole("checkbox").first()).toBeVisible();
  await popup.getByRole("button", { name: "Fertig" }).click();
  await expect(popup).toHaveCount(0);

  // Übersicht: Karte „Zu prüfen“; Personen stehen mit Grund in einer Karte, Klick öffnet das Personen-Panel
  await page.goto("/overview");
  await expect(page.getByRole("heading", { name: "Zu prüfen", level: 2 })).toBeVisible();
  const personLink = page.getByTestId("overview-person").locator('a[href^="/team?person="]').first();
  if (await personLink.count()) {
    await personLink.click();
    await expect(page).toHaveURL(/\/team\?person=/);
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Stammdaten" })).toBeVisible();
  }
});

test("Übersicht: Begrüßung je nach Tageszeit, Spalten Zu prüfen, Diese Woche, Heute", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await page.goto("/overview");

  // Gruß und kleine Katze passen zur Uhrzeit im Browser
  const hour = await page.evaluate(() => new Date().getHours());
  const tod = hour >= 5 && hour < 11 ? "morning" : hour >= 11 && hour < 17 ? "day" : "evening";
  const hello = { morning: /^Guten Morgen/, day: /^Hallo/, evening: /^Guten Abend/ }[tod];
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(hello);
  await expect(page.getByTestId("overview-kitty")).toHaveAttribute("data-tod", tod);
  await expect(page.getByTestId("overview-greeting")).toContainText(/Diese Woche|Alles erledigt/);

  // Kennzahlen als Pills verlinken auf die Kursliste
  const stats = page.getByTestId("overview-stats");
  await expect(stats.locator('a[href="/monitoring?status=overdue"]')).toContainText("überfällig");

  // Drei Spalten in dieser Reihenfolge
  const headings = page.getByTestId("overview-columns").getByRole("heading", { level: 2 });
  await expect(headings).toHaveText(["Zu prüfen", "Diese Woche", "Heute"]);
});

test("Plattform: Als Firmen-Admin ansehen ist nur lesend und steht im Verlauf", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await page.goto("/overview");
  await page.getByRole("button", { name: "Als Firmen-Admin ansehen" }).click();
  const bar = page.getByTestId("view-as-bar");
  await expect(bar).toContainText("nur lesend");

  try {
    // Schreibende Knöpfe sind gesperrt, Navigation bleibt bedienbar
    await page.goto("/settings?section=studios");
    await expect(page.getByRole("main")).toHaveAttribute("data-readonly", "");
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
  } finally {
    const end = page.getByTestId("view-as-end");
    if (await end.isVisible()) {
      await end.click();
      await expect(end).toHaveCount(0);
    }
  }
});
