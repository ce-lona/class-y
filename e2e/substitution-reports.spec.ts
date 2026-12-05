import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  createStudioInSettings,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  showPastCourses,
  uniqueName,
} from "./helpers";

const WEEKDAYS_DE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * Vertretungen melden und bestätigen (Migration 20261205120000_substitution_reports.sql):
 * Marco meldet über „Kurs eintragen“, dass er Lena vertreten hat. Lena bestätigt unter „Bitte
 * bestätigen“, der Admin gibt unter Kurse › Vertretungen die Übergabe frei. Danach zählt der Kurs
 * bei Marco und ist bei Lena durchgestrichen.
 */
test("Vertretung melden, bestätigen und freigeben", async ({ page, browser }, testInfo) => {
  test.setTimeout(240_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const studioName = uniqueName("E2E Vertretung Studio");
  const courseTypeName = uniqueName("E2E Spinning");
  let lena: Awaited<ReturnType<typeof createActiveTrainer>> | undefined;
  let marco: Awaited<ReturnType<typeof createActiveTrainer>> | undefined;

  try {
    lena = await createActiveTrainer(page, browser, testInfo, { name: uniqueName("E2E Lena") });
    marco = await createActiveTrainer(page, browser, testInfo, { name: uniqueName("E2E Marco") });

    // Studio, Kurstyp und Kursplan: Lenas Kurs heute um 00:00 (hat also schon begonnen)
    await page.goto("/settings?section=studios");
    await createStudioInSettings(page, studioName);
    await page.goto("/settings?section=courseTypes");
    await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
    await page.getByLabel("Kursname").fill(courseTypeName);
    await page.getByLabel("Eigene Dauer (Min.)").fill("45");
    await page.getByLabel("Eigene Dauer (Min.)").press("Enter");
    await page.getByRole("button", { name: "Kurstyp anlegen" }).click();
    await expect(page.getByText(courseTypeName)).toBeVisible();

    // Studio gibt Übergaben frei (Standard)
    await page.goto("/settings?section=courses");
    const approval = page.getByTestId("substitution-approval-setting").getByRole("radio", { name: "Studio gibt frei" });
    if ((await approval.getAttribute("aria-checked")) !== "true") await approval.click();

    await page.goto("/plans");
    await page.getByRole("button", { name: studioName }).click();
    await page.waitForURL(/[?&]studio=/);
    await page.getByRole("button", { name: "Kursplan anlegen" }).click();
    await page.locator("#plan-valid-from").fill(todayISO());
    await page.getByRole("button", { name: "Kurs hinzufügen" }).click();
    await page.getByRole("radio", { name: WEEKDAYS_DE[new Date().getDay()] }).click();
    await page.locator("#slot-start").fill("00:00");
    await page.locator("#slot-end").fill("00:45");
    await page.locator("#slot-course-type").click();
    await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
    await page.locator("#slot-trainer").click();
    await page.getByRole("option", { name: new RegExp(lena.email) }).click();
    await page.getByTestId("slot-add-dialog").getByRole("button", { name: "Hinzufügen", exact: true }).click();
    await page.getByRole("button", { name: "Vorschau & veröffentlichen" }).click();
    await page.getByTestId("plan-preview").getByRole("button", { name: "Jetzt veröffentlichen" }).click();
    await expect(page.getByText("Neue Kursplan-Version veröffentlicht.")).toBeVisible();

    // 1. Marco meldet die Vertretung über „Kurs eintragen“ › „Kurs von Kolleg:innen vertreten“
    const marcoPage = marco.trainer;
    await marcoPage.goto("/courses/log");
    await marcoPage.getByTestId("log-colleagues").getByRole("button", { name: "Kurs von Kolleg:innen vertreten" }).click();
    await marcoPage.getByTestId("log-slot").filter({ hasText: courseTypeName }).click();
    await expect(marcoPage.getByTestId("log-report-info")).toContainText("wird gefragt, ob das stimmt");
    await marcoPage.locator("#log-notes").fill("Lena war krank");
    await expect(marcoPage.getByTestId("log-save")).toContainText("Vertretung melden");
    await marcoPage.getByTestId("log-save").click();
    await marcoPage.waitForURL("/courses");
    await expect(marcoPage.getByTestId("subst-reports-card")).toContainText(/Wartet auf/);

    // 2. Lena bestätigt unter „Bitte bestätigen“
    const lenaPage = lena.trainer;
    await lenaPage.goto("/courses");
    const confirmCard = lenaPage.getByTestId("subst-confirm-card");
    await expect(confirmCard).toContainText("dich vertreten?");
    await expect(confirmCard).toContainText("Lena war krank");
    await confirmCard.getByTestId("subst-confirm-yes").click();
    await expect(confirmCard).toHaveCount(0);

    // 3. Admin gibt unter Kurse › Vertretungen die Übergabe frei
    await page.goto("/monitoring?view=substitutions");
    const row = page.getByTestId("subst-admin-row").filter({ hasText: courseTypeName });
    await expect(row).toContainText("Wartet auf Studio");
    await row.getByRole("button", { name: "Übergabe bestätigen" }).click();
    await page.getByTestId("subst-approve-confirm").click();
    await page.getByTestId("subst-filter").getByRole("radio", { name: /Erledigt/ }).click();
    await expect(page.getByTestId("subst-admin-row").filter({ hasText: courseTypeName })).toContainText("Übergeben");

    // 4. Der Kurs zählt bei Marco (Vertretung) und ist bei Lena durchgestrichen
    await marcoPage.goto("/courses");
    await showPastCourses(marcoPage);
    await expect(marcoPage.getByTestId("course-row").filter({ hasText: courseTypeName })).toContainText("Vertretung für");
    await lenaPage.goto("/courses");
    await showPastCourses(lenaPage);
    await expect(
      lenaPage.getByTestId("course-row").filter({ hasText: courseTypeName }),
    ).toContainText("Vertreten von");
  } finally {
    await lena?.context.close().catch(() => {});
    await marco?.context.close().catch(() => {});
    if (lena) await endTrainerContract(page, lena.email).catch(() => {});
    if (marco) await endTrainerContract(page, marco.email).catch(() => {});
  }
});
