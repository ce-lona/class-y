import { test, expect } from "@playwright/test";
import {
  acceptContractOffer,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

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

function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

test("Trainer-Kurserfassung: Zeitleiste, Kurs bestätigen, Ad-hoc-Vertretung eintragen und entfernen", async ({
  page,
}) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const adminEmail = process.env.E2E_PLATFORM_ADMIN_EMAIL!;
  const studioName = uniqueName("E2E Trainer Studio");
  const courseTypeName = uniqueName("E2E HIIT");

  // 1. Sicherstellen, dass der Account einen aktiven Vertrag hat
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
    await page.getByLabel("Betrag (€)").fill("50,00");
    await page.getByLabel("Gültig ab").fill("2026-01-01");
    await page.getByRole("button", { name: "Angebot senden" }).click();
    await expect(page.getByText(/Angebot gesendet/)).toBeVisible();

    await page.goto("/profile?tab=contracts");
    await acceptContractOffer(page, page.getByRole("listitem").filter({ hasText: "50,00" }).first());
    await expect(page.getByText("Aktiv").first()).toBeVisible();
  }

  // 2. Studio + Kurstyp + Plan-Slot für den heutigen Wochentag anlegen
  await page.goto("/studios");
  await page.getByRole("button", { name: "Neues Studio" }).click();
  await page.getByLabel("Name").fill(studioName);
  await page.getByRole("button", { name: "Studio anlegen" }).click();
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
  await page.locator("#slot-weekday").click();
  await page.getByRole("option", { name: todayWeekdayDE() }).click();
  // Kurz nach Mitternacht: „gegeben“ geht erst ab Kursbeginn.
  await page.locator("#slot-start").fill("00:00");
  await page.locator("#slot-end").fill("00:45");
  await page.locator("#slot-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  // Explizit den eigenen Account wählen: Standard ist die erste aktive Trainer:in der Company.
  await page.locator("#slot-trainer").click();
  await page.getByRole("option", { name: adminEmail }).click();
  await page.getByRole("button", { name: "Hinzufügen" }).click();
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
  await expect(nextMonthRow.getByRole("button", { name: "Ausgefallen" })).toBeVisible();
  await expect(nextMonthRow.getByRole("button", { name: "Bestätigen" })).toHaveCount(0);

  // Kalender-Ansicht zeigt denselben Kurs, ein Klick öffnet das Detail mit denselben Aktionen
  await page.getByRole("tab", { name: "Kalender" }).click();
  await expect(page.getByTestId("trainer-week-grid")).toContainText(courseTypeName);
  await page.getByTestId("trainer-week-grid").getByText(courseTypeName).first().click();
  const detail = page.getByTestId("course-detail");
  await expect(detail.getByRole("button", { name: "Vertreten" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Als gegeben markieren" })).toBeVisible();
  // „Ausgefallen“ klappt die optionale Notiz auf (ohne zu speichern)
  await detail.getByRole("button", { name: "Ausgefallen" }).click();
  await expect(detail.getByTestId("cancel-course-panel")).toBeVisible();
  await expect(detail.getByLabel("Notiz (optional)")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Liste" }).click();
  await page.getByRole("button", { name: "Heute", exact: true }).click();
  await expect(periodLabel).toHaveText(thisMonthLabel ?? "");

  // 4. Ad-hoc-Vertretungskurs über /courses/log erfassen
  // Seit den Sidebar-Abschnitten steht „Kurs eintragen“ auch in der Navigation: auf den Seiteninhalt eingrenzen.
  await page.getByRole("main").getByRole("link", { name: "Kurs eintragen" }).click();
  await expect(page.getByRole("heading", { name: "Kurs eintragen" })).toBeVisible();
  await page.getByRole("tab", { name: "Ad-hoc" }).click();

  await page.locator("#adhoc-studio").click();
  await page.getByRole("listbox").getByRole("option", { name: new RegExp(studioName) }).click();
  await page.locator("#adhoc-start").fill("00:00");
  await page.locator("#adhoc-end").fill("00:50");
  await page.locator("#adhoc-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  await page.getByLabel("Das war eine Vertretung").check();
  await page.getByLabel("Notizen (optional)").fill("Spontane Vertretung E2E");
  await page.getByRole("button", { name: "Kurs speichern" }).click();

  await page.waitForURL("/courses");

  // 5. Die Ad-hoc-Session steht direkt in der Zeitleiste und lässt sich wieder entfernen
  const adHocRow = page.getByTestId("course-row").filter({ hasText: "Spontane Vertretung E2E" });
  await expect(adHocRow).toBeVisible();
  await expect(adHocRow).toContainText("Ad-hoc");
  await expect(adHocRow).toContainText("Vertretung");
  await expect(adHocRow).toContainText("Gegeben");

  await adHocRow.getByRole("button", { name: "Bearbeiten" }).click();
  await adHocRow.getByRole("button", { name: "Eintrag entfernen" }).click();
  await page.getByTestId("remove-entry-confirm").getByRole("button", { name: "Entfernen", exact: true }).click();
  await expect(adHocRow).toHaveCount(0);
});
