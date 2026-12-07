import { expect, test, type Page } from "@playwright/test";
import {
  createActiveTrainer,
  createStudioInSettings,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

const WEEKDAYS_DE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

async function createCourseType(page: Page, name: string) {
  await page.goto("/settings?section=courseTypes");
  await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
  await page.getByLabel("Kursname").fill(name);
  await page.getByLabel("Eigene Dauer (Min.)").fill("45");
  await page.getByLabel("Eigene Dauer (Min.)").press("Enter");
  await page.getByRole("button", { name: "Kurstyp anlegen" }).click();
  await expect(page.getByText(name)).toBeVisible();
}

async function addSlot(page: Page, start: string, end: string, courseType: string, trainerEmail: string) {
  await page.getByRole("button", { name: "Kurs hinzufügen" }).click();
  await page.getByRole("radio", { name: WEEKDAYS_DE[new Date().getDay()] }).click();
  await page.locator("#slot-start").fill(start);
  await page.locator("#slot-end").fill(end);
  await page.locator("#slot-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseType) }).click();
  await page.locator("#slot-trainer").click();
  await page.getByRole("option", { name: new RegExp(trainerEmail) }).click();
  await page.getByTestId("slot-add-dialog").getByRole("button", { name: "Hinzufügen", exact: true }).click();
}

/** Kurse › Kalender › Tag › Kurs › „Vertretung finden“. */
async function openFindSub(page: Page, courseType: string) {
  await page.goto("/monitoring");
  await page.getByRole("tab", { name: "Kalender" }).click();
  await page.getByRole("group", { name: "Zeitraum" }).getByRole("button", { name: "Tag", exact: true }).click();
  await page.getByTestId("monitoring-calendar").getByTestId("calendar-entry").filter({ hasText: courseType }).click();
  await page.getByTestId("admin-course-find-sub").click();
  const drawer = page.getByRole("dialog", { name: "Vertretung finden" });
  await expect(drawer.getByTestId("find-sub-form")).toBeVisible();
  return drawer;
}

/**
 * Benachrichtigungen Stufe 2 (Migration 20261207150000_open_sub_audience.sql, Plan
 * design/prototypes/benachrichtigungen-PLAN.md Abschnitt 2):
 * - Admin: „Vertretung finden“ › „An alle ausschreiben“ mit Empfänger-Auswahl und Zahlen,
 *   danach „Link kopieren“ (Kurzlink /v/<code>).
 * - Trainer: Liste „Offene Vertretungen“ mit der Zeile „N weitere passen nicht zu deinem Filter –
 *   anzeigen“ (Grund in der gedimmten Zeile), Rundfrage mit Badge, Kurzlink führt zur Ausschreibung.
 * Push/Mail werden nicht verschickt (Versand bis zur Freigabe aus).
 */
test.use({ video: "on" });

test("Ausschreiben mit Empfänger-Auswahl, Liste mit „weitere“, Rundfrage und Kurzlink", async ({ page, browser }, testInfo) => {
  test.setTimeout(240_000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const studioName = uniqueName("E2E Ausschreiben Studio");
  const typeFilter = uniqueName("E2E Pump");
  const typeStudio = uniqueName("E2E Rundfrage-Yoga");
  const marcoName = uniqueName("E2E Marco");
  let lena: Awaited<ReturnType<typeof createActiveTrainer>> | undefined;
  let marco: Awaited<ReturnType<typeof createActiveTrainer>> | undefined;

  try {
    lena = await createActiveTrainer(page, browser, testInfo, { name: uniqueName("E2E Lena") });
    marco = await createActiveTrainer(page, browser, testInfo, { name: marcoName });
    const marcoPage = marco.trainer;

    // Marco kann nur vormittags: Lenas Abendkurse passen nicht zu seinem Filter.
    await marcoPage.goto("/profile");
    await marcoPage.getByTestId("open-filter").click();
    const filter = marcoPage.getByRole("dialog", { name: "Welche Ausschreibungen?" });
    await filter.getByTestId("filter-can").getByRole("button", { name: "Vormittags bis 12" }).click();
    await filter.getByTestId("filter-save").click();
    await expect(filter).toHaveCount(0);

    // Studio, zwei Formate, Kursplan: Lena gibt heute Abend beide Kurse.
    await page.goto("/settings?section=studios");
    await createStudioInSettings(page, studioName);
    await createCourseType(page, typeFilter);
    await createCourseType(page, typeStudio);
    await page.goto("/plans");
    await page.getByRole("button", { name: studioName }).click();
    await page.waitForURL(/[?&]studio=/);
    await page.getByRole("button", { name: "Kursplan anlegen" }).click();
    await page.locator("#plan-valid-from").fill(todayISO());
    await addSlot(page, "23:00", "23:45", typeFilter, lena.email);
    await addSlot(page, "22:00", "22:45", typeStudio, lena.email);
    await page.getByRole("button", { name: "Vorschau & veröffentlichen" }).click();
    await page.getByTestId("plan-preview").getByRole("button", { name: "Jetzt veröffentlichen" }).click();
    await expect(page.getByText("Neue Kursplan-Version veröffentlicht.")).toBeVisible();

    // 1. Admin schreibt den ersten Kurs aus: „Alle, deren Filter passt“ (Standard), dann Link kopieren.
    let drawer = await openFindSub(page, typeFilter);
    const audience = drawer.getByTestId("find-sub-audience");
    await expect(audience.getByTestId("find-sub-audience-filter")).toHaveAttribute("aria-checked", "true");
    await expect(drawer.getByTestId("find-sub-channels")).toContainText("Push");
    // Ausgewählte Personen: ohne Auswahl gesperrt, Marco auswählen zählt 1.
    await audience.getByTestId("find-sub-audience-selected").click();
    await expect(drawer.getByTestId("find-sub-count-selected")).toHaveText("0");
    await drawer.getByTestId("find-sub-people").getByRole("checkbox", { name: marcoName }).check();
    await expect(drawer.getByTestId("find-sub-count-selected")).toHaveText("1");
    // Zurück zum Standard und ausschreiben.
    await audience.getByTestId("find-sub-audience-filter").click();
    await drawer.getByTestId("find-sub-submit").click();
    await expect(drawer.getByTestId("find-sub-done")).toContainText("Ausgeschrieben.");
    await drawer.getByTestId("find-sub-copy").click();
    await expect(drawer.getByTestId("find-sub-copy")).toContainText("Kopiert");
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    expect(shared).toContain(typeFilter);
    const code = shared.match(/\/v\/([A-Z2-9]{4,8})/)?.[1];
    expect(code).toBeTruthy();
    await drawer.getByRole("button", { name: "Fertig" }).click();

    // 2. Admin schreibt den zweiten Kurs als Rundfrage aus.
    drawer = await openFindSub(page, typeStudio);
    await drawer.getByTestId("find-sub-audience-studio").click();
    await drawer.getByTestId("find-sub-submit").click();
    await expect(drawer.getByTestId("find-sub-done")).toBeVisible();
    await drawer.getByRole("button", { name: "Fertig" }).click();

    // 3. Marco: Rundfrage steht in der Liste (mit Badge), der andere Kurs hinter „weitere“ mit Grund.
    await marcoPage.goto("/courses");
    const panel = marcoPage.getByTestId("open-substitutions");
    const rundfrage = panel.getByTestId("open-substitution").filter({ hasText: typeStudio });
    await expect(rundfrage).toHaveAttribute("data-matches", "true");
    await expect(rundfrage.getByTestId("open-substitution-rundfrage")).toHaveText("Rundfrage");
    await expect(panel.getByTestId("open-substitution").filter({ hasText: typeFilter })).toHaveCount(0);
    const more = panel.getByTestId("open-substitutions-more");
    await expect(more).toContainText("passt nicht zu deinem Filter");
    await more.click();
    const dimmed = panel.getByTestId("open-substitutions-hidden").getByTestId("open-substitution").filter({ hasText: typeFilter });
    await expect(dimmed).toContainText("Uhrzeit nicht in „Wann kannst du?“");
    await expect(more).toContainText("ausblenden");
    await more.click();
    await expect(panel.getByTestId("open-substitutions-hidden")).toHaveCount(0);

    // „Kann nicht“ bei der Rundfrage: landet hinter „weitere“, „Wieder zeigen“ holt sie zurück.
    await rundfrage.getByTestId("open-substitution-cant").click();
    await expect(panel.getByTestId("open-substitution").filter({ hasText: typeStudio })).toHaveCount(0);
    await more.click();
    const declined = panel.getByTestId("open-substitutions-hidden").getByTestId("open-substitution").filter({ hasText: typeStudio });
    await expect(declined).toContainText("„Kann nicht“");
    await declined.getByTestId("open-substitution-show-again").click();
    await expect(panel.getByTestId("open-substitution").filter({ hasText: typeStudio })).toHaveAttribute("data-matches", "true");

    // 4. Kurzlink: führt nach dem Login zur Ausschreibung, die hervorgehoben (und aufgeklappt) ist.
    await marcoPage.goto(`/v/${code}`);
    await marcoPage.waitForURL(/\/courses\?open=/);
    const focused = marcoPage.locator('[data-testid="open-substitution"][data-focused="true"]');
    await expect(focused).toContainText(typeFilter);
    // Unbekannter Code: Hinweis statt Weiterleitung.
    await marcoPage.goto("/v/ZZZZ9");
    await expect(marcoPage.getByTestId("open-sub-link")).toHaveAttribute("data-target", "none");
  } finally {
    await lena?.context.close().catch(() => {});
    await marco?.context.close().catch(() => {});
    if (lena) await endTrainerContract(page, lena.email).catch(() => {});
    if (marco) await endTrainerContract(page, marco.email).catch(() => {});
  }
});
