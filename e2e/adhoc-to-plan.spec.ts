import { test, expect, type Page } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

function isoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function setReview(page: Page, on: boolean) {
  await page.goto("/settings?section=courses");
  const card = page.getByTestId("course-settings");
  await expect(card).toBeVisible();
  await card.getByLabel("Abweichungen vom Kursplan prüfen").setChecked(on);
  const save = card.getByRole("button", { name: "Speichern" });
  if (await save.isEnabled()) {
    await save.click();
    await expect(card.getByText("Einstellungen gespeichert.")).toBeVisible();
  }
}

async function logAdHoc(
  trainer: Page,
  o: { studio: string; courseType: string; date: string; start: string; end: string; note: string },
) {
  await trainer.goto("/courses/log");
  await trainer.getByRole("tab", { name: "Ad-hoc" }).click();
  await trainer.locator("#adhoc-studio").click();
  await trainer.getByRole("listbox").getByRole("option", { name: new RegExp(o.studio) }).click();
  await trainer.locator("#adhoc-date").fill(o.date);
  await trainer.locator("#adhoc-start").fill(o.start);
  await trainer.locator("#adhoc-end").fill(o.end);
  await trainer.locator("#adhoc-course-type").click();
  await trainer.getByRole("option", { name: new RegExp(o.courseType) }).click();
  await trainer.getByLabel("Notizen (optional)").fill(o.note);
  await trainer.getByRole("button", { name: "Kurs speichern" }).click();
  await trainer.waitForURL("/courses");
}

test("Prüfliste: Ad-hoc-Kurs in den Kursplan übernehmen, gleiche Kurse werden zugeordnet", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  await setReview(page, true);

  const studioName = uniqueName("E2E Adhoc Studio");
  const courseTypeName = uniqueName("E2E Spinning");
  const lena = await createActiveTrainer(page, browser, testInfo, { name: uniqueName("E2E Lena") });

  // Studio, Kurstyp und Kursplan (gültig seit zwei Wochen) mit einem Kurs um 07:00
  await page.goto("/settings?section=studios");
  await page.getByRole("button", { name: "Neues Studio" }).click();
  await page.getByLabel("Name").fill(studioName);
  await page.getByRole("button", { name: "Studio anlegen" }).click();
  await expect(page.getByRole("main").getByText(studioName).first()).toBeVisible();

  await page.goto("/settings?section=courseTypes");
  await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
  await page.getByLabel("Kursname").fill(courseTypeName);
  await page.getByLabel("Standarddauer (Min.)").fill("60");
  await page.getByRole("button", { name: "Kurstyp anlegen" }).click();
  await expect(page.getByText(courseTypeName)).toBeVisible();

  await page.goto("/plans");
  await page.getByRole("button", { name: studioName }).click();
  await page.waitForURL(/[?&]studio=/);
  await page.getByRole("button", { name: "Kursplan anlegen" }).click();
  await page.locator("#plan-valid-from").fill(isoDate(-14));
  await page.locator("#slot-start").fill("07:00");
  await page.locator("#slot-end").fill("08:00");
  await page.locator("#slot-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  await page.locator("#slot-trainer").click();
  await page.getByRole("option", { name: new RegExp(lena.email) }).click();
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await page.getByRole("button", { name: "Vorschau & veröffentlichen" }).click();
  await page.getByTestId("plan-preview").getByRole("button", { name: "Jetzt veröffentlichen" }).click();
  await expect(page.getByText("Neue Kursplan-Version veröffentlicht.")).toBeVisible();

  // Lena trägt drei Kurse ohne Plan ein (gestern, damit sie schon „gegeben“ sein dürfen): zweimal dasselbe Muster (gestern und eine Woche davor,
  // 5 Minuten später), einmal zu einer anderen Uhrzeit.
  const base = { studio: studioName, courseType: courseTypeName };
  await logAdHoc(lena.trainer, { ...base, date: isoDate(-1), start: "12:00", end: "13:00", note: "E2E Muster heute" });
  await logAdHoc(lena.trainer, { ...base, date: isoDate(-8), start: "12:05", end: "13:00", note: "E2E Muster Vorwoche" });
  await logAdHoc(lena.trainer, { ...base, date: isoDate(-1), start: "18:00", end: "19:00", note: "E2E Abendkurs" });

  // Prüfliste: Kurs von heute in den Kursplan übernehmen
  await page.goto("/monitoring?view=review");
  const list = page.getByTestId("course-review-list");
  const today = list.getByRole("listitem").filter({ hasText: "E2E Muster heute" });
  await expect(today).toContainText("Ohne Plan");
  await expect(list.getByRole("listitem").filter({ hasText: "E2E Muster Vorwoche" })).toBeVisible();
  await today.getByRole("button", { name: "In Kursplan" }).click();

  const drawer = page.getByTestId("add-to-plan-drawer");
  await expect(drawer.locator("#atp-start")).toHaveValue("12:00");
  await expect(drawer.locator("#atp-end")).toHaveValue("13:00");
  await expect(drawer.locator("#atp-course-type")).toContainText(courseTypeName);
  await expect(drawer.getByTestId("add-to-plan-matches")).toContainText("Weitere 1 Kurse");
  await drawer.getByRole("button", { name: "Übernehmen" }).click();

  await expect(list.getByText("In den Kursplan übernommen. 2 Kurse zugeordnet.")).toBeVisible();
  await expect(list.getByRole("listitem").filter({ hasText: "E2E Muster heute" })).toHaveCount(0);
  await expect(list.getByRole("listitem").filter({ hasText: "E2E Muster Vorwoche" })).toHaveCount(0);
  await expect(list.getByRole("listitem").filter({ hasText: "E2E Abendkurs" })).toContainText("Ohne Plan");

  // Kursplan enthält jetzt den Kurs um 12:00
  await page.goto("/plans");
  await page.getByRole("button", { name: studioName }).click();
  await expect(page.getByRole("main").getByText("12:00").first()).toBeVisible();

  // Aufräumen
  await lena.context.close();
  await endTrainerContract(page, lena.email);
  await setReview(page, false);
});
