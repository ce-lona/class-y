import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

// Trainer:innen auf dem Handy: Start-Tab (Prototyp trainer-start-mobil.html), Seitentitel in der
// Kopfzeile, Avatar oben rechts öffnet das Profil, Leiste unten Start | Kurse | + | Plan | Abrechnung, Monatszeile
// mit Raster-Sheet, Filter-Pills, Demnächst | Vorbei, Kalender, Stundenplan Liste | Woche,
// Kurs eintragen (Datum-Modal, Ohne Plan), Abrechnung, Profil mit Sheets und App, Hilfe.
// Prototyp: design/prototypes/trainer-mobil.html.
test("Trainer mobil: Kopfzeile, Kurse, Stundenplan, Eintragen, Profil und Hilfe", async ({ page, browser }, testInfo) => {
  test.setTimeout(180_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const { trainer, context, email } = await createActiveTrainer(page, browser, testInfo, { name: uniqueName("E2E Mobi") });

  try {
    await trainer.setViewportSize({ width: 390, height: 844 });
    const header = trainer.getByTestId("mobile-header");
    const bar = trainer.getByTestId("trainer-bottom-bar");

    // Start: Handy landet auf /home, „Start“ unten aktiv, nächster Kurs, Zu erledigen, Woche, Abrechnung
    await trainer.goto("/");
    await trainer.waitForURL("/home");
    await expect(trainer.getByTestId("mobile-title")).toHaveText("Start");
    await expect(bar.getByRole("link", { name: "Start" })).toHaveAttribute("aria-current", "page");
    await expect(bar.getByRole("link", { name: "Profil" })).toHaveCount(0);
    const home = trainer.getByTestId("trainer-home-mobile");
    await expect(home.getByTestId("trainer-home-next")).toBeVisible();
    await expect(home.getByTestId("trainer-home-todo")).toBeVisible();
    await expect(home.getByTestId("trainer-home-week").getByRole("button", { pressed: true })).toHaveCount(1);
    await expect(home.getByTestId("trainer-home-billing")).toContainText("Geplant im");
    await expect(header.getByTestId("mobile-avatar")).toBeVisible();

    // Kurse: Titel oben, „Kurse“ unten aktiv, kein Avatar-Menü
    await bar.getByRole("link", { name: "Kurse" }).click();
    await expect(trainer).toHaveURL(/\/courses$/);
    await expect(trainer.getByTestId("mobile-title")).toHaveText("Kurse");
    await expect(bar.getByRole("link", { name: "Kurse" })).toHaveAttribute("aria-current", "page");
    await expect(header.getByRole("button", { name: "Konto-Menü" })).toHaveCount(0);

    // Monatszeile: Tippen öffnet das Monatsraster, ein Monat wechselt den Zeitraum
    const monthLabel = trainer.getByTestId("mobile-month-label");
    const thisMonth = await monthLabel.textContent();
    await monthLabel.click();
    await trainer.getByRole("dialog", { name: "Monat wählen" }).getByRole("button", { name: /^Jan/ }).click();
    await expect(monthLabel).not.toHaveText(thisMonth ?? "");
    await monthLabel.click();
    await trainer.getByRole("dialog", { name: "Monat wählen" }).getByRole("button", { name: "Dieser Monat" }).click();
    await expect(monthLabel).toHaveText(thisMonth ?? "");

    // Filter-Pill „Status“ öffnet die Auswahl
    await trainer.getByTestId("filter-status").click();
    await trainer.getByRole("listbox").getByRole("option", { name: /Geplant/ }).click();
    await expect(trainer.getByTestId("filter-status")).toContainText("Geplant");
    await trainer.getByTestId("filter-status").click();
    await trainer.getByRole("listbox").getByRole("option", { name: /^Alle/ }).click();

    // Kalender über die Kopfzeile (neue Person ohne Kurse: Demnächst | Vorbei prüft trainer-courses)
    await header.getByRole("tab", { name: "Kalender" }).click();
    await expect(trainer.getByTestId("mobile-month-calendar")).toBeVisible();
    await header.getByRole("tab", { name: /^Liste/ }).click();

    // Kurs eintragen über +: Datum als Modal, „Kurs ohne Plan erfassen“ klappt auf
    await bar.getByRole("button", { name: "Kurs eintragen" }).click();
    const sheet = trainer.getByTestId("log-course-sheet");
    await expect(sheet.getByRole("button", { name: "Heute" })).toHaveAttribute("aria-pressed", "true");
    await sheet.getByTestId("log-date-pick").click();
    const dateModal = trainer.getByTestId("log-date-modal");
    await expect(dateModal).toBeVisible();
    await dateModal.getByRole("button", { name: "Schließen" }).click();
    await expect(dateModal).toHaveCount(0);
    await sheet.getByRole("button", { name: "Kurs ohne Plan erfassen" }).click();
    await expect(sheet.locator("#adhoc-start")).toBeVisible();
    await expect(sheet.getByTestId("log-save")).toContainText("speichern");
    await sheet.getByRole("button", { name: "Schließen" }).first().click();

    // Stundenplan: Liste | Woche
    await bar.getByRole("link", { name: "Plan" }).click();
    await expect(trainer.getByTestId("mobile-title")).toHaveText("Stundenplan");
    await header.getByRole("tab", { name: "Woche" }).click();
    await expect(trainer.getByTestId("schedule-week").or(trainer.getByText("Diese Woche sind keine festen Kurse für dich geplant."))).toBeVisible();

    // Abrechnung: Export als Icon oben
    await bar.getByRole("link", { name: "Abrechnung" }).click();
    await expect(trainer.getByTestId("mobile-title")).toHaveText("Abrechnung");
    await expect(trainer.getByTestId("billing-mobile-toggle")).toBeVisible();

    // Profil: Zeilen öffnen Sheets, § 19 UStG als Pills, App mit Darstellung und Abmelden
    await header.getByTestId("mobile-avatar").click();
    await expect(header.getByTestId("mobile-avatar")).toHaveAttribute("aria-current", "page");
    await trainer.getByTestId("profile-row-billing").click();
    const billingSheet = trainer.getByRole("dialog");
    await billingSheet.getByRole("button", { name: "Stammdaten bearbeiten" }).click();
    await expect(billingSheet.getByRole("radiogroup", { name: "Kleinunternehmer nach § 19 UStG" })).toBeVisible();
    await billingSheet.getByRole("button", { name: "Abbrechen" }).click();
    await billingSheet.getByRole("button", { name: "Schließen" }).click();
    const app = trainer.getByTestId("profile-app");
    await expect(app.getByRole("radiogroup", { name: "Darstellung" })).toBeVisible();
    await expect(app.getByRole("button", { name: "Abmelden" })).toBeVisible();

    // Hilfe: Zurück statt Logo, Kontakt als Sheet
    await header.getByRole("link", { name: "Hilfe" }).click();
    await expect(trainer.getByTestId("mobile-title")).toHaveText("Hilfe");
    await trainer.getByTestId("help-tiles").getByRole("button", { name: /Schreib uns/ }).click();
    await expect(trainer.getByTestId("help-contact-sheet").getByLabel("Deine Nachricht")).toBeVisible();
  } finally {
    await context.close();
    await endTrainerContract(page, email);
  }
});
