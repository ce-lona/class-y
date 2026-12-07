import { test, expect, type Page } from "@playwright/test";
import {
  createActiveTrainer,
  createStudioInSettings,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName, logAdHocCourse, showPastCourses } from "./helpers";

const WEEKDAYS_DE: Record<number, string> = {
  1: "Montag",
  2: "Dienstag",
  3: "Mittwoch",
  4: "Donnerstag",
  5: "Freitag",
  6: "Samstag",
  7: "Sonntag",
};

function todayWeekdayDE(): string {
  const jsDay = new Date().getDay();
  return WEEKDAYS_DE[jsDay === 0 ? 7 : jsDay];
}

/**
 * Wochentag im Kursplan-Dialog auf heute stellen. Der Dialog startet mit Montag; ist heute Montag,
 * wird nicht geklickt (nach „Kursspecial“ liegt dessen Schalter beim Klick auf „Mo“ im Weg).
 */
async function pickTodayWeekday(page: Page) {
  const radio = page.getByRole("radio", { name: todayWeekdayDE() });
  if ((await radio.getAttribute("aria-checked")) !== "true") await radio.click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
}

function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Einstellungen › Kurse: Teilnehmerzahl und Bezahltes Team Teach per Slider setzen (speichert direkt). */
async function configureCourseSettings(
  page: Page,
  settings: { participants: "Aus" | "Optional" | "Pflicht"; teamTeach: boolean; openSlots?: boolean },
) {
  await page.goto("/settings?section=courses");
  const card = page.getByTestId("course-settings");
  await expect(card).toBeVisible();
  const partRadio = card
    .getByRole("radiogroup", { name: "Teilnehmerzahl" })
    .getByRole("radio", { name: settings.participants });
  if ((await partRadio.getAttribute("aria-checked")) !== "true") {
    await partRadio.click();
    await expect(card.getByLabel("Einstellungen gespeichert.")).toBeVisible();
  }
  const ttLabel = settings.teamTeach ? "An" : "Aus";
  const ttRadio = card
    .getByRole("radiogroup", { name: "Bezahltes Team Teach" })
    .getByRole("radio", { name: ttLabel });
  if ((await ttRadio.getAttribute("aria-checked")) !== "true") {
    await ttRadio.click();
    await expect(card.getByLabel("Einstellungen gespeichert.")).toBeVisible();
  }
  if (settings.openSlots !== undefined) {
    const osRadio = card
      .getByRole("radiogroup", { name: "Offene Kursslots" })
      .getByRole("radio", { name: settings.openSlots ? "An" : "Aus" });
    if ((await osRadio.getAttribute("aria-checked")) !== "true") {
      await osRadio.click();
      await expect(card.getByLabel("Einstellungen gespeichert.")).toBeVisible();
    }
  }
}

test("Kurserfassung: Teilnehmerzahl, Kursspecial, Team Teach und Prüfliste", async ({ page, browser }, testInfo) => {
  test.setTimeout(240_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const studioName = uniqueName("E2E Feature Studio");
  const courseTypeName = uniqueName("E2E Bodypump");
  const specialTitle = uniqueName("E2E Special");

  let lena: Awaited<ReturnType<typeof createActiveTrainer>> | undefined;
  let marco: Awaited<ReturnType<typeof createActiveTrainer>> | undefined;

  try {
    // 1. Company-Einstellungen: Teilnehmerzahl Pflicht, Team Teach und offene Kursslots an (Prüfliste ist immer aktiv)
    await configureCourseSettings(page, { participants: "Pflicht", teamTeach: true, openSlots: true });

    // 2. Zwei Trainer:innen mit aktivem Vertrag
    const marcoName = uniqueName("E2E Marco");
    lena = await createActiveTrainer(page, browser, testInfo, { name: uniqueName("E2E Lena") });
    marco = await createActiveTrainer(page, browser, testInfo, { name: marcoName });

    // 3. Studio, Kurstyp und Kursplan mit regulärem Slot (Lena) und offenem Kursspecial
    await page.goto("/settings?section=studios");
    await createStudioInSettings(page, studioName);
    await expect(page.getByRole("main").getByText(studioName).first()).toBeVisible();

    await page.goto("/settings?section=courseTypes");
    await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
    await page.getByLabel("Kursname").fill(courseTypeName);
    await page.getByLabel("Eigene Dauer (Min.)").fill("60");
    await page.getByLabel("Eigene Dauer (Min.)").press("Enter");
    await page.getByRole("button", { name: "Kurstyp anlegen" }).click();
    await expect(page.getByText(courseTypeName)).toBeVisible();

    await page.goto("/plans");
    await page.getByRole("button", { name: studioName }).click();
    await page.waitForURL(/[?&]studio=/);
    await page.getByRole("button", { name: "Kursplan anlegen" }).click();
    await page.locator("#plan-valid-from").fill(todayISO());

    await page.getByRole("button", { name: "Kurs hinzufügen" }).click();
    await pickTodayWeekday(page);
    await page.locator("#slot-start").fill("00:00");
    await page.locator("#slot-end").fill("00:45");
    await page.locator("#slot-course-type").click();
    await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
    await page.locator("#slot-trainer").click();
    await page.getByRole("option", { name: new RegExp(lena.email) }).click();
    await page.getByTestId("slot-add-dialog").getByRole("button", { name: "Hinzufügen", exact: true }).click();

    // Alle Kurse auf 00:00 legen, damit „gegeben“ auch bei CI-Läufen direkt ab 00:00 UTC greift.
    // Kursspecial: feste Zeit, Format und Trainer:in offen
    await page.getByRole("button", { name: "Kurs hinzufügen" }).click();
    await page.getByLabel(/Kursspecial/).check();
    // Der Dialog startet bei jedem Kurs neu (Montag): Wochentag wie beim ersten Kurs auf heute.
    await pickTodayWeekday(page);
    await page.locator("#slot-title").fill(specialTitle);
    await page.locator("#slot-start").fill("00:00");
    await page.locator("#slot-end").fill("01:00");
    await expect(page.locator("#slot-course-type")).toContainText("Offen");
    await expect(page.locator("#slot-trainer")).toContainText("Offen");
    await page.getByTestId("slot-add-dialog").getByRole("button", { name: "Hinzufügen", exact: true }).click();
    await expect(page.getByText(specialTitle).first()).toBeVisible();

    await page.getByRole("button", { name: "Vorschau & veröffentlichen" }).click();
    const preview = page.getByTestId("plan-preview");
    await expect(preview).toContainText(specialTitle);
    await preview.getByRole("button", { name: "Jetzt veröffentlichen" }).click();
    await expect(page.getByText("Neue Kursplan-Version veröffentlicht.")).toBeVisible();
    await expect(page.getByText(specialTitle).first()).toBeVisible();

    // 4. Lena trägt ihren Kurs ein: Teilnehmerzahl ist Pflicht, Marco gibt im Team Teach mit
    const lenaPage = lena.trainer;
    await lenaPage.goto("/courses/log");
    await lenaPage.getByTestId("log-slot").filter({ hasText: courseTypeName }).click();
    await expect(lenaPage.locator("#log-participants")).toBeVisible();
    await lenaPage.getByTestId("log-save").click();
    await expect(lenaPage.getByText("Bitte die Teilnehmerzahl eintragen.")).toBeVisible();
    await lenaPage.locator("#log-participants").fill("18");
    await lenaPage.locator("#log-team-teach").click();
    await lenaPage.getByRole("option", { name: marcoName }).click();
    await lenaPage.getByTestId("log-save").click();
    await lenaPage.waitForURL("/courses");
    await showPastCourses(lenaPage);

    const lenaRow = lenaPage.getByTestId("course-row").filter({ hasText: "18 TN" });
    await expect(lenaRow).toContainText("18 TN");
    await expect(lenaRow).toContainText(/Team Teach mit .*wartet auf Bestätigung/);

    // 5. Marco bestätigt das Team Teach und füllt das offene Kursspecial
    const marcoPage = marco.trainer;
    await marcoPage.goto("/courses");
    const invites = marcoPage.getByTestId("team-teach-invites");
    await expect(invites).toContainText(courseTypeName);
    await invites.getByRole("button", { name: "Bestätigen" }).click();
    await expect(invites).toHaveCount(0);

    await marcoPage.goto("/courses/log");
    // Offenes Kursspecial steht unter „Kurs von Kolleg:innen vertreten“
    await marcoPage.getByTestId("log-colleagues").getByRole("button", { name: "Kurs von Kolleg:innen vertreten" }).click();
    const specialButton = marcoPage.getByTestId("log-slot").filter({ hasText: specialTitle });
    await expect(specialButton).toContainText("Offen");
    await specialButton.click();
    await marcoPage.getByTestId("special-course-type").click();
    await marcoPage.getByRole("listbox").getByRole("option", { name: new RegExp(courseTypeName) }).click();
    await marcoPage.locator("#log-participants").fill("25");
    await marcoPage.getByTestId("log-save").click();
    await marcoPage.waitForURL("/courses");
    await showPastCourses(marcoPage);
    await expect(marcoPage.getByTestId("course-row").filter({ hasText: "25 TN" })).toBeVisible();
    await expect(
      marcoPage.getByTestId("course-row").filter({ hasText: /Team Teach, eingetragen von/ }),
    ).toBeVisible();

    // 6. Lena gibt spontan einen Zusatzkurs ohne Plan
    await lenaPage.goto("/courses/log");
    await logAdHocCourse(lenaPage, { studio: studioName, courseType: courseTypeName, start: "00:00", end: "00:50", participants: "9", note: "E2E Zusatzkurs" });
    await lenaPage.waitForURL("/courses");

    // 7. Prüfliste: Team Teach und Zusatzkurs stehen an, das befüllte Special nicht
    await page.goto("/monitoring?view=review");
    const list = page.getByTestId("course-review-list");
    const teamTeachItem = list.getByRole("listitem").filter({ hasText: "Team Teach" }).filter({ hasText: studioName });
    const adHocItem = list.getByRole("listitem").filter({ hasText: "E2E Zusatzkurs" });
    await expect(teamTeachItem).toBeVisible();
    await expect(adHocItem).toContainText("Ohne Plan");
    await expect(list.getByRole("listitem").filter({ hasText: "25 TN" })).toHaveCount(0);

    await teamTeachItem.getByRole("button", { name: "Bestätigen" }).click();
    await expect(list.getByText(/1 bestätigt/)).toBeVisible();
    await adHocItem.getByRole("button", { name: "Ablehnen" }).click();
    await adHocItem.getByRole("button", { name: "Nicht abrechnen" }).click();
    await expect(list.getByText(/1 abgelehnt/)).toBeVisible();

    await list.getByRole("button", { name: "Abgelehnt" }).click();
    await expect(list.getByRole("listitem").filter({ hasText: "E2E Zusatzkurs" })).toBeVisible();
  } finally {
    // Aufräumen: Verträge beenden, Einstellungen garantiert zurück auf Standard setzen
    await lena?.context.close().catch(() => {});
    await marco?.context.close().catch(() => {});
    if (lena) await endTrainerContract(page, lena.email).catch(() => {});
    if (marco) await endTrainerContract(page, marco.email).catch(() => {});
    await configureCourseSettings(page, { participants: "Aus", teamTeach: false }).catch(() => {});
  }
});
