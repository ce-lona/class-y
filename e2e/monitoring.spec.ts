import { test, expect } from "@playwright/test";
import {
  acceptContractOffer,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

test("Studio-Monitoring: erfasste Ad-hoc-Vertretung erscheint in Kurs- und Trainer-Übersicht", async ({
  page,
}) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const adminEmail = process.env.E2E_PLATFORM_ADMIN_EMAIL!;
  const studioName = uniqueName("E2E Monitor Studio");
  const courseTypeName = uniqueName("E2E Cycling");

  // 1. Aktiven Vertrag sicherstellen
  await page.goto("/trainers");
  await expect(page.getByText("Lädt…")).toHaveCount(0);
  const hasActive = await page
    .getByRole("row")
    // Der eigene Vertrag zählt: aktive Verträge anderer Test-Personen helfen hier nicht.
    .filter({ hasText: adminEmail })
    .filter({ hasText: "Aktiv" })
    .first()
    .isVisible();

  if (!hasActive) {
    await page.getByRole("button", { name: "Vereinbarung anbieten" }).click();
    await page.getByLabel("E-Mail-Adresse der Person").fill(adminEmail);
    await page.getByLabel("Betrag (€)").fill("40,00");
    await page.getByLabel("Gültig ab").fill("2026-01-01");
    await page.getByRole("button", { name: "Angebot senden" }).click();
    await expect(page.getByText(/Angebot gesendet/)).toBeVisible();

    await page.goto("/profile?tab=contracts");
    await acceptContractOffer(page, page.getByRole("listitem").filter({ hasText: "40,00" }).first());
    await expect(page.getByText("Aktiv").first()).toBeVisible();
  }

  // 2. Studio & Kurstyp anlegen
  await page.goto("/studios");
  await page.getByRole("button", { name: "Neues Studio" }).click();
  await page.getByLabel("Name").fill(studioName);
  await page.getByRole("button", { name: "Studio anlegen" }).click();
  await expect(page.getByRole("link", { name: studioName })).toBeVisible();

  await page.goto("/settings?tab=config");
  await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
  await page.getByLabel("Kursname").fill(courseTypeName);
  await page.getByLabel("Eigene Dauer (Min.)").fill("60");
  await page.getByLabel("Eigene Dauer (Min.)").press("Enter");
  await page.getByRole("button", { name: "Kurstyp anlegen" }).click();
  await expect(page.getByText(courseTypeName)).toBeVisible();

  // 3. Ad-hoc-Vertretung für heute erfassen
  await page.goto("/courses/log");
  await page.getByRole("tab", { name: "Ad-hoc" }).click();
  await page.locator("#adhoc-studio").click();
  await page.getByRole("listbox").getByRole("option", { name: new RegExp(studioName) }).click();
  await page.locator("#adhoc-start").fill("00:00");
  await page.locator("#adhoc-end").fill("01:00");
  await page.locator("#adhoc-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  await page.getByLabel("Das war eine Vertretung").check();
  await page.getByRole("button", { name: "Kurs speichern" }).click();
  await page.waitForURL("/courses");

  // 4. Im Monitoring-Dashboard (/monitoring) prüfen: Studio-Filter, KPI, Kurszeile & Trainer-Filter
  await page.goto("/monitoring");
  await expect(page.getByRole("heading", { name: "Kurse", level: 1 })).toBeVisible();
  // Globaler Studio-Filter in der Sidebar
  await page.getByLabel("Studio-Filter").selectOption({ label: studioName });

  const courseRow = page.getByRole("row").filter({ hasText: courseTypeName });
  await expect(courseRow).toBeVisible();
  await expect(courseRow).toContainText("Erfasst");
  await expect(courseRow).toContainText("Vertretung");
  await expect(courseRow).toContainText("Ad-hoc");

  // Spaltenfilter Trainer:in (Mehrfachauswahl): im neuen Studio gibt es nur diese eine Person
  await page.getByTestId("column-filter-trainer").click();
  await page.getByTestId("column-filter-popup-trainer").getByRole("checkbox").first().check();
  await page.keyboard.press("Escape");
  const chips = page.getByTestId("filter-chips");
  await expect(chips).toContainText("Trainer:in");
  await expect(courseRow).toBeVisible();
  // Status-Pill „Abgesagt“ blendet die Zeile aus, „Alle Filter entfernen“ setzt zurück
  await page.getByRole("group", { name: "Status" }).getByRole("button", { name: /^Abgesagt/ }).click();
  await expect(courseRow).toHaveCount(0);
  await chips.getByRole("button", { name: "Alle Filter entfernen" }).click();
  await expect(chips).toHaveCount(0);
  await expect(courseRow).toBeVisible();
  // Filter zurücksetzen, damit folgende Tests alle Studios sehen
  await page.getByLabel("Studio-Filter").selectOption({ label: "Alle Studios" });
});
