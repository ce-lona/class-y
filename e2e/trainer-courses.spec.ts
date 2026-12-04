import { test, expect } from "@playwright/test";
import {
  createStudioInSettings,
  ensureAdminHasCompany,
  ensureOwnActiveContract,
  loginAsPlatformAdmin,
  uniqueName, logAdHocCourse } from "./helpers";

const WEEKDAYS_DE: Record<number, string> = {
  1: "Montag",
  2: "Dienstag",
  3: "Mittwoch",
  4: "Donnerstag",
  5: "Freitag",
  6: "Samstag",
  7: "Sonntag",
};

// Uhrzeitunabhängig: Browser und Datumsangaben laufen in Europe/Berlin wie die Datenbank
// („gegeben“ ab Kursbeginn Ortszeit). Sonst liegen zwischen 23 und 24 Uhr UTC Browser-Datum und
// Datenbank-Datum auseinander.
test.use({ timezoneId: "Europe/Berlin" });

function berlinToday(): { iso: string; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return { iso: `${get("year")}-${get("month")}-${get("day")}`, weekday: weekdays.indexOf(get("weekday")) + 1 };
}

function todayWeekdayDE(): string {
  return WEEKDAYS_DE[berlinToday().weekday];
}

function todayISO(): string {
  return berlinToday().iso;
}

test("Trainer-Kurserfassung: Zeitleiste, Kurs bestätigen, Ad-hoc-Vertretung eintragen und entfernen", async ({
  page,
}) => {
  // Langer Ablauf über viele Seiten; im Dev-Server der CI kompiliert jede Seite beim ersten Aufruf.
  test.setTimeout(180_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const adminEmail = process.env.E2E_PLATFORM_ADMIN_EMAIL!;
  const studioName = uniqueName("E2E Trainer Studio");
  const courseTypeName = uniqueName("E2E HIIT");

  // 1. Sicherstellen, dass der Account einen aktiven Vertrag hat
  await ensureOwnActiveContract(page, adminEmail, "50,00");

  // 2. Studio + Kurstyp + Plan-Slot für den heutigen Wochentag anlegen
  await page.goto("/studios");
  await createStudioInSettings(page, studioName);
  await expect(page.getByRole("link", { name: studioName })).toBeVisible();

  await page.goto("/settings?tab=config");
  await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
  await page.getByLabel("Kursname").fill(courseTypeName);
  await page.getByLabel("Eigene Dauer (Min.)").fill("45");
  await page.getByLabel("Eigene Dauer (Min.)").press("Enter");
  await page.getByRole("button", { name: "Kurstyp anlegen" }).click();
  await expect(page.getByText(courseTypeName)).toBeVisible();

  await page.goto("/plans");
  await page.getByRole("button", { name: studioName }).click();
  await page.waitForURL(/[?&]studio=/);
  await page.getByRole("button", { name: "Kursplan anlegen" }).click();
  await page.locator("#plan-valid-from").fill(todayISO());
  await page.getByRole("button", { name: "Kurs hinzufügen" }).click();
  await page.getByRole("radio", { name: todayWeekdayDE() }).click();
  // Kurz nach Mitternacht: „gegeben“ geht erst ab Kursbeginn.
  await page.locator("#slot-start").fill("00:00");
  await page.locator("#slot-end").fill("00:45");
  await page.locator("#slot-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  // Explizit den eigenen Account wählen: Standard ist die erste aktive Trainer:in der Company.
  await page.locator("#slot-trainer").click();
  await page.getByRole("option", { name: adminEmail }).click();
  await page.getByTestId("slot-add-dialog").getByRole("button", { name: "Hinzufügen", exact: true }).click();
  await page.getByRole("button", { name: "Vorschau & veröffentlichen" }).click();
  await page.getByTestId("plan-preview").getByRole("button", { name: "Jetzt veröffentlichen" }).click();
  await expect(page.getByText("Neue Kursplan-Version veröffentlicht.")).toBeVisible();

  // 3. Trainer-Ansicht (/courses) & eigener Stundenplan (/courses/schedule)
  await page.goto("/courses/schedule");
  await expect(page.getByRole("heading", { name: "Mein Stundenplan" })).toBeVisible();
  await expect(page.getByText(courseTypeName).first()).toBeVisible();
  await expect(page.getByRole("main").getByText(studioName).first()).toBeVisible();

  // Eine Zeitleiste: der heutige Kurs steht unter „Zu bestätigen“ und wird direkt in der Zeile bestätigt
  await page.goto("/courses");
  const todayRow = page.getByTestId("course-row").filter({ hasText: courseTypeName }).first();
  await todayRow.getByRole("button", { name: "Bestätigen" }).click();
  // Bestätigt ist er vorbei: im aktuellen Monat zwischen „Demnächst“ und „Vorbei“ umschalten
  await page.getByTestId("list-direction").getByRole("radio", { name: "Vorbei" }).click();
  await expect(page.getByTestId("course-row").filter({ hasText: courseTypeName }).first()).toContainText("Gegeben");

  // 3b. In den nächsten Monat blättern (Standard ist der aktuelle Monat): derselbe Slot steht dort als anstehender Kurs,
  // "Vertreten" ist möglich, "Als gegeben markieren" für zukünftige Termine nicht.
  const periodLabel = page.getByTestId("period-label");
  await expect(page.getByRole("group", { name: "Zeitraum" }).getByRole("button", { name: "Monat", exact: true })).toHaveAttribute("aria-pressed", "true");
  const thisMonthLabel = await periodLabel.textContent();
  await page.getByRole("button", { name: "Nächster Zeitraum" }).click();
  await expect(periodLabel).not.toHaveText(thisMonthLabel ?? "");
  const nextMonthRow = page.getByTestId("course-row").filter({ hasText: courseTypeName }).first();
  await expect(nextMonthRow).toContainText("Geplant");
  // Schnellaktionen direkt in der Zeile, auch vor Kursbeginn
  await expect(nextMonthRow.getByRole("button", { name: "Vertreten" })).toBeVisible();
  await expect(nextMonthRow.getByRole("button", { name: "Nicht gegeben" })).toBeVisible();
  await expect(nextMonthRow.getByRole("button", { name: "Bestätigen" })).toHaveCount(0);

  // Kalender-Ansicht zeigt denselben Kurs, ein Klick öffnet das Detail mit denselben Aktionen
  await page.getByRole("tab", { name: "Kalender" }).click();
  await expect(page.getByTestId("trainer-week-grid")).toContainText(courseTypeName);
  await page.getByTestId("trainer-week-grid").getByText(courseTypeName).first().click();
  const detail = page.getByTestId("course-detail");
  await expect(detail.getByRole("button", { name: "Vertreten" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Als gegeben markieren" })).toBeVisible();
  // „Nicht gegeben“ klappt die optionale Notiz auf (ohne zu speichern)
  await detail.getByRole("button", { name: "Nicht gegeben" }).click();
  await expect(detail.getByTestId("cancel-course-panel")).toBeVisible();
  await expect(detail.getByLabel("Notiz (optional)")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Liste" }).click();
  await page.getByRole("button", { name: "Heute", exact: true }).click();
  await expect(periodLabel).toHaveText(thisMonthLabel ?? "");

  // 4. Kurs ohne Plan über /courses/log erfassen (Status ergibt sich aus der Zeit)
  // Seit den Sidebar-Abschnitten steht „Kurs eintragen“ auch in der Navigation: auf den Seiteninhalt eingrenzen.
  await page.getByRole("main").getByRole("link", { name: "Kurs eintragen" }).click();
  await expect(page.getByRole("heading", { name: "Kurs eintragen" })).toBeVisible();
  await logAdHocCourse(page, { studio: studioName, courseType: courseTypeName, start: "00:00", end: "00:50", note: "Ohne Plan E2E" });

  await page.waitForURL("/courses");

  // 5. Die Ad-hoc-Session steht direkt in der Zeitleiste und lässt sich wieder entfernen
  const adHocRow = page.getByTestId("course-row").filter({ hasText: "Ohne Plan E2E" });
  await expect(adHocRow).toBeVisible();
  await expect(adHocRow).toContainText("Ad-hoc");
  await expect(adHocRow).toContainText("Gegeben");

  await adHocRow.getByRole("button", { name: "Bearbeiten" }).click();
  await adHocRow.getByRole("button", { name: "Eintrag entfernen" }).click();
  await page.getByTestId("remove-entry-confirm").getByRole("button", { name: "Entfernen", exact: true }).click();
  await expect(adHocRow).toHaveCount(0);
});
