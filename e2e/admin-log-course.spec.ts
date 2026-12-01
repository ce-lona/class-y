import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  showPastCourses,
  uniqueName,
} from "./helpers";

/**
 * Admins tragen einen Zusatzkurs (ohne Plan-Termin) für eine Trainer:in ein („Kurs eintragen“ in
 * der Kursliste, „Welcher Kurs?“ › Zusatzkurs). Die Trainer:in sieht den Kurs mit „Eingetragen von …“.
 */
test("Admin trägt Kurs für Trainer:in ein", async ({ page, browser }, testInfo) => {
  // Trainer:in anlegen, Studio, Kurstyp, zwei Eintragungen und Aufräumen dauern länger als 30 s.
  test.setTimeout(180_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const trainerName = uniqueName("E2E Tina");
  const studioName = uniqueName("E2E Log Studio");
  const courseTypeName = uniqueName("E2E Zusatz");
  const tina = await createActiveTrainer(page, browser, testInfo, { name: trainerName });

  try {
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

    // Kursliste, auf das neue Studio gefiltert: Studio ist im Formular vorgewählt.
    await page.goto("/monitoring");
    await page.getByLabel("Studio-Filter").selectOption({ label: studioName });
    await page.getByRole("button", { name: "Kurs eintragen" }).click();
    const form = page.getByTestId("admin-log-course-form");
    await expect(form).toBeVisible();

    // Trainer:in per Suche wählen
    await form.locator("#admin-log-trainer").click();
    await page.getByRole("textbox", { name: "Name oder E-Mail suchen" }).fill(trainerName);
    await page.getByRole("option", { name: new RegExp(trainerName) }).click();

    // Neues Studio ohne Kursplan: „Welcher Kurs?“ bietet nur den Zusatzkurs (vorgewählt).
    const extra = form.getByRole("radio", { name: /Zusatzkurs/ });
    await expect(extra).toHaveAttribute("aria-checked", "true");

    // Heute 00:00: hat sicher schon begonnen. Ende folgt aus der Kursdauer.
    await form.getByRole("textbox", { name: "Beginn", exact: true }).fill("00:00");
    const typePills = form.getByRole("radiogroup", { name: "Kurstyp" });
    if (await typePills.isVisible()) {
      await typePills.getByRole("radio", { name: courseTypeName }).click();
    } else {
      await form.locator("#admin-log-course-type").click();
      await page.getByRole("textbox", { name: "Kurstyp suchen" }).fill(courseTypeName);
      await page.getByRole("option", { name: courseTypeName }).click();
    }
    await form.getByRole("textbox", { name: "Ende", exact: true }).fill("01:00");
    const participants = form.getByLabel("Teilnehmer:innen", { exact: true });
    if (await participants.isVisible()) await participants.fill("9");
    await form.getByRole("button", { name: "Eintragen" }).click();
    await expect(form).toHaveCount(0);

    const row = page.getByRole("row").filter({ hasText: courseTypeName });
    await expect(row).toBeVisible();
    await expect(row).toContainText(trainerName);
    await expect(row).toContainText("Ad-hoc");
    await expect(row).toContainText("Eingetragen von");

    // Doppelt eintragen geht nicht
    await page.getByRole("button", { name: "Kurs eintragen" }).click();
    await form.locator("#admin-log-trainer").click();
    await page.getByRole("textbox", { name: "Name oder E-Mail suchen" }).fill(trainerName);
    await page.getByRole("option", { name: new RegExp(trainerName) }).click();
    await extra.click();
    await form.getByRole("textbox", { name: "Beginn", exact: true }).fill("00:00");
    if (await typePills.isVisible()) {
      await typePills.getByRole("radio", { name: courseTypeName }).click();
    } else {
      await form.locator("#admin-log-course-type").click();
      await page.getByRole("textbox", { name: "Kurstyp suchen" }).fill(courseTypeName);
      await page.getByRole("option", { name: courseTypeName }).click();
    }
    await form.getByRole("textbox", { name: "Ende", exact: true }).fill("01:00");
    if (await participants.isVisible()) await participants.fill("9");
    await form.getByRole("button", { name: "Eintragen" }).click();
    await expect(form.getByText(/gibt es für die Trainer:in schon/)).toBeVisible();
    await form.getByRole("button", { name: "Abbrechen" }).click();

    // Die Trainer:in sieht den Kurs mit Hinweis, wer ihn eingetragen hat.
    await tina.trainer.goto("/courses");
    // Der Kurs von heute 00:00 liegt schon unter „Vorbei“.
    await showPastCourses(tina.trainer);
    await expect(tina.trainer.getByText(courseTypeName).first()).toBeVisible();
    await expect(tina.trainer.getByText(/Eingetragen von/).first()).toBeVisible();
  } finally {
    await page.getByLabel("Studio-Filter").selectOption({ label: "Alle Studios" }).catch(() => {});
    await tina.context.close();
    await endTrainerContract(page, tina.email);
  }
});
