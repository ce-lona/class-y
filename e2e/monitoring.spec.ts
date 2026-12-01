import { test, expect } from "@playwright/test";
import {
  acceptContractOffer,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName, logAdHocCourse } from "./helpers";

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

  // 3. Kurs ohne Plan für heute erfassen
  await page.goto("/courses/log");
  await logAdHocCourse(page, { studio: studioName, courseType: courseTypeName, start: "00:00", end: "01:00" });
  await page.waitForURL("/courses");

  // 4. Im Monitoring-Dashboard (/monitoring) prüfen: Studio-Filter, KPI, Kurszeile & Trainer-Filter
  await page.goto("/monitoring");
  await expect(page.getByRole("heading", { name: "Kurse", level: 1 })).toBeVisible();
  // Globaler Studio-Filter in der Sidebar
  await page.getByLabel("Studio-Filter").selectOption({ label: studioName });

  const courseRow = page.getByRole("row").filter({ hasText: courseTypeName });
  await expect(courseRow).toBeVisible();
  await expect(courseRow).toContainText("Erfasst");
  await expect(courseRow).toContainText("Ad-hoc");

  // Spaltenfilter Trainer:in (Mehrfachauswahl): im neuen Studio gibt es nur diese eine Person
  await page.getByTestId("column-filter-trainer").click();
  await page.getByTestId("column-filter-popup-trainer").getByRole("checkbox").first().check();
  await page.keyboard.press("Escape");
  const chips = page.getByTestId("filter-chips");
  await expect(chips).toContainText("Trainer:in");
  await expect(courseRow).toBeVisible();
  // Status-Pill „Ausgefallen“ blendet die Zeile aus, „Alle Filter entfernen“ setzt zurück
  await page.getByRole("group", { name: "Status" }).getByRole("button", { name: /^Ausgefallen/ }).click();
  await expect(courseRow).toHaveCount(0);
  await chips.getByRole("button", { name: "Alle Filter entfernen" }).click();
  await expect(chips).toHaveCount(0);
  await expect(courseRow).toBeVisible();
  // Kalender-Ansicht (Umschalter neben dem Zeitraum): Woche als Studio × Tag, Tag als Zeitraster,
  // Klick auf den Kurs öffnet das Detail in der Seitenleiste. Quartal/Jahr gibt es nur in der Liste.
  await page.getByRole("tab", { name: "Kalender" }).click();
  const calendar = page.getByTestId("monitoring-calendar");
  await expect(calendar).toContainText(courseTypeName);
  const periodGroup = page.getByRole("group", { name: "Zeitraum" });
  await expect(periodGroup.getByRole("button", { name: "Quartal", exact: true })).toHaveCount(0);
  await periodGroup.getByRole("button", { name: "Tag", exact: true }).click();
  await calendar.getByTestId("calendar-entry").filter({ hasText: courseTypeName }).click();
  const detail = page.getByTestId("admin-course-detail");
  await expect(detail).toContainText("Erfasst");
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Liste" }).click();
  await expect(courseRow).toBeVisible();
  // Filter zurücksetzen, damit folgende Tests alle Studios sehen
  await page.getByLabel("Studio-Filter").selectOption({ label: "Alle Studios" });
});
