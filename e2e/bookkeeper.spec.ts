import { test, expect, type Page } from "@playwright/test";
import {
  fillNewPassword,
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueEmail,
  uniqueName,
  openEmailLink,
} from "./helpers";

// Rolle „Buchhaltung“ gegen den lokalen Stack (supabase start inkl. Edge Functions, Mailpit):
// Admin legt die Buchhaltung OHNE Mail an und bekommt einen Einladungslink → Buchhaltung setzt ihr
// Passwort, sieht nur „Abrechnung“, Admin-Routen leiten auf /billing um, Belege nur lesend,
// Monats-Export lässt sich herunterladen, Überweisung/Lohnliste ohne Schreibaktionen.

const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function mailCount(email: string): Promise<number> {
  const search = await fetch(
    `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
  ).then((r) => r.json());
  return search.messages?.length ?? 0;
}

async function logAdHocCourse(page: Page, studioName: string, courseTypeName: string, date: string) {
  await page.goto("/courses/log");
  await page.getByRole("tab", { name: "Ad-hoc" }).click();
  await page.locator("#adhoc-studio").click();
  await page.getByRole("listbox").getByRole("option", { name: new RegExp(studioName) }).click();
  await page.locator("#adhoc-date").fill(date);
  await page.locator("#adhoc-start").fill("00:00");
  await page.locator("#adhoc-end").fill("00:45");
  await page.locator("#adhoc-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  await page.getByRole("button", { name: "Kurs speichern" }).click();
  await page.waitForURL("/courses");
}

test("Buchhaltung: ohne Mail anlegen, nur Abrechnung sehen und herunterladen", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const bookkeeperEmail = uniqueEmail("e2e-buchhaltung");
  const bookkeeperName = uniqueName("E2E Buchhaltung");
  const studioName = uniqueName("E2E BK-Studio");
  const courseTypeName = uniqueName("BK-Kurs");
  const today = isoDate(new Date());

  // 1. Admin: Studio, Kurstyp, Trainer:in mit einem Kurs im laufenden Monat (Daten für den Export)
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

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

  const { trainer, context: trainerContext, email: trainerEmail } = await createActiveTrainer(
    page,
    browser,
    testInfo,
  );
  try {
    await page.goto("/trainers");
    const row = page.getByRole("row").filter({ hasText: trainerEmail });
    const confirm = row.getByRole("button", { name: "Bestätigen" });
    if (await confirm.isVisible()) {
      await confirm.click();
      await expect(confirm).toHaveCount(0);
    }
    await logAdHocCourse(trainer, studioName, courseTypeName, today);
  } finally {
    await trainerContext.close();
  }

  // 2. Admin legt die Buchhaltung an – Checkbox „Einladungs-Mail“ bleibt aus
  await page.goto("/team");
  await page.getByRole("button", { name: "Person hinzufügen" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: /^Buchhaltung/ }).click();
  await page.locator("#bookkeeper-name").fill(bookkeeperName);
  await page.locator("#bookkeeper-email").fill(bookkeeperEmail);
  await expect(page.getByLabel("Einladungs-Mail jetzt senden")).not.toBeChecked();
  await page.getByRole("button", { name: "Hinzufügen", exact: true }).click();

  const linkBox = page.getByTestId("bookkeeper-invite-link");
  await expect(linkBox).toBeVisible();
  const inviteLink = await linkBox.getByRole("textbox").inputValue();
  expect(inviteLink).toContain("/auth/confirm?token_hash=");
  await page.getByRole("dialog").getByRole("button", { name: "Schließen", exact: true }).first().click();

  // Personal-Liste zeigt die Rolle; „In Buchhaltung bearbeiten“ öffnet die Verwaltung mit der Einladung
  const teamRow = page.getByTestId("team-row").filter({ hasText: bookkeeperEmail });
  await expect(teamRow).toContainText("Buchhaltung");
  await teamRow.click();
  await page.getByRole("dialog").getByRole("button", { name: "In Buchhaltung bearbeiten" }).click();
  const card = page.getByTestId("bookkeeper-card").filter({ hasText: bookkeeperEmail });
  await expect(card).toContainText(bookkeeperName);
  await expect(card).toContainText("Einladung offen");
  await page.keyboard.press("Escape");

  // Es darf keine Mail an die Buchhaltung gegangen sein.
  await page.waitForTimeout(2_000);
  expect(await mailCount(bookkeeperEmail)).toBe(0);

  // 3. Buchhaltung: Passwort über den Link setzen
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
    recordVideo: { dir: testInfo.outputPath("bookkeeper-video") },
  });
  const bookkeeper = await context.newPage();
  try {
    await openEmailLink(bookkeeper, inviteLink);
    await fillNewPassword(bookkeeper, `E2e-${Date.now()}`);
    await bookkeeper.getByRole("button", { name: "Neues Passwort setzen" }).click();
    await bookkeeper.waitForURL("/billing");

    // Navigation: nur Abrechnung (plus Hilfe/Profil), keine Einstellungen
    const nav = bookkeeper.getByRole("navigation", { name: "Hauptnavigation" });
    await expect(nav.getByRole("link", { name: "Abrechnung" })).toBeVisible();
    for (const name of ["Übersicht", "Kurse", "Kurspläne", "Personal"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
    await expect(bookkeeper.getByRole("link", { name: "Einstellungen" })).toHaveCount(0);

    // Admin-Routen leiten auf /billing um
    for (const path of ["/overview", "/team", "/trainers", "/plans", "/monitoring", "/settings"]) {
      await bookkeeper.goto(path);
      await bookkeeper.waitForURL("/billing");
    }

    // Belege nur lesend: Hinweis, kein „Erstellen“, keine Korrekturwünsche
    await expect(bookkeeper.getByTestId("billing-read-only")).toBeVisible();
    await expect(bookkeeper.getByTestId("issue-billing-documents")).toHaveCount(0);
    await expect(bookkeeper.getByRole("heading", { name: "Korrekturwünsche" })).toHaveCount(0);

    // Monats-Export der ganzen Company herunterladen (laufender Monat)
    await bookkeeper.getByRole("tab", { name: /Export/ }).click();
    const monthLabel = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" }).format(new Date());
    await bookkeeper.getByLabel("Monat").click();
    const listbox = bookkeeper.getByRole("listbox");
    await expect(listbox).toBeVisible();
    await listbox.getByRole("option", { name: new RegExp(monthLabel) }).click();
    const csvButton = bookkeeper.getByRole("button", { name: "CSV (Einzelkurse)" });
    await expect(csvButton).toBeEnabled();
    const [download] = await Promise.all([bookkeeper.waitForEvent("download"), csvButton.click()]);
    expect(download.suggestedFilename()).toMatch(/\.csv$/);

    // Überweisung (SEPA) und Lohnliste: Downloads sichtbar, „als bezahlt markieren“ nicht
    await bookkeeper.getByRole("tab", { name: "Überweisung" }).click();
    await expect(bookkeeper.getByTestId("download-sepa")).toBeVisible();
    await expect(bookkeeper.getByTestId("download-payment-csv")).toBeVisible();
    await expect(bookkeeper.getByTestId("mark-paid")).toHaveCount(0);
    await bookkeeper.getByRole("tab", { name: "Lohnliste" }).click();
    await expect(bookkeeper.getByTestId("download-payroll")).toBeVisible();
  } finally {
    await context.close();
  }

  // 4. Aufräumen: Buchhaltung entfernen, Vertrag beenden
  await page.goto("/team");
  await page.getByTestId("team-row").filter({ hasText: bookkeeperEmail }).click();
  await page.getByRole("dialog").getByRole("button", { name: "In Buchhaltung bearbeiten" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByTestId("bookkeeper-card")
    .filter({ hasText: bookkeeperEmail })
    .getByRole("button", { name: "Entfernen" })
    .click();
  await expect(page.getByTestId("bookkeeper-card").filter({ hasText: bookkeeperEmail })).toHaveCount(0);
  await endTrainerContract(page, trainerEmail);
});
