import { test, expect } from "@playwright/test";
import { ensureAdminHasCompany, loginAsPlatformAdmin } from "./helpers";

// E-Mail-Benachrichtigungen zu Gutschriften: Firmen-Schalter in Einstellungen → Abrechnung (neue
// Belege, Erinnerung, Korrekturwünsche mit Auswahl der Empfänger:innen), Mails zu neuen Belegen und
// Erinnerungen zusätzlich persönlich (Profil → Benachrichtigungen). Der Versand selbst ist per pgTAP getestet.

test("Abrechnungs-Mails in den Einstellungen: Schalter und Empfänger:innen", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  await page.goto("/settings?section=billing");
  const mails = page.getByTestId("billing-mails");
  await expect(mails.getByRole("heading", { name: "E-Mails" })).toBeVisible();
  // Firmen-Schalter für Mails an Trainer:innen (zusätzlich persönlich im Profil abschaltbar).
  await expect(mails.getByRole("switch", { name: "Neue Belege an Trainer:innen" })).toHaveAttribute("aria-checked", "true");
  const reminder = mails.getByRole("switch", { name: "Erinnerung am letzten Prüftag" });
  await expect(reminder).toHaveAttribute("aria-checked", "true");
  await reminder.click();
  await expect(reminder).toHaveAttribute("aria-checked", "false");
  await page.reload();
  const reminderAfterReload = page.getByTestId("billing-mails").getByRole("switch", { name: "Erinnerung am letzten Prüftag" });
  await expect(reminderAfterReload).toHaveAttribute("aria-checked", "false");
  await reminderAfterReload.click();
  await expect(reminderAfterReload).toHaveAttribute("aria-checked", "true");

  const toggle = mails.getByRole("switch", { name: "Korrekturwünsche und Kommentare" });
  const coordinators = mails.getByRole("button", { name: "Koordinator:innen des Studios" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(coordinators).toHaveAttribute("aria-pressed", "true");

  await coordinators.click();
  await expect(coordinators).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(page.getByTestId("billing-mails").getByRole("button", { name: "Koordinator:innen des Studios" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // Zurück auf den Standard.
  await page.getByTestId("billing-mails").getByRole("button", { name: "Koordinator:innen des Studios" }).click();
  await expect(page.getByTestId("billing-mails").getByRole("button", { name: "Koordinator:innen des Studios" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Abrechnungs-Mails persönlich im Profil abbestellen", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  // „Korrekturwünsche und Kommentare“ steht nur bei Personen mit Admin-Rolle.
  await ensureAdminHasCompany(page);

  await page.goto("/profile");
  const section = page.locator("#mail-preferences");
  await expect(section.getByRole("heading", { name: "Benachrichtigungen" })).toBeVisible();
  const correction = () => page.locator("#mail-preferences").getByLabel("Korrekturwünsche und Kommentare");

  // Abbestellen (Ausgangszustand ggf. aus einem abgebrochenen Lauf zurücksetzen)
  if (!(await correction().isChecked())) {
    await correction().check();
    await expect(correction()).toBeChecked();
    await expect(correction()).toBeEnabled();
  }
  await correction().uncheck();
  await expect(section.getByText("Gespeichert.")).toBeVisible();

  await page.reload();
  await expect(correction()).not.toBeChecked();

  // Wieder einschalten
  await correction().check();
  await expect(page.locator("#mail-preferences").getByText("Gespeichert.")).toBeVisible();
  await page.reload();
  await expect(correction()).toBeChecked();
});
