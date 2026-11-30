import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
} from "./helpers";

// Hilfe & Support gegen den lokalen Stack (`supabase start`, `supabase functions serve` für
// send-support-message und invite-trainer, Mailpit). Ohne SUPPORT_SMTP_*-Secrets wird die
// Nachricht nur gespeichert, der Posteingang zeigt sie trotzdem.

test("Support: Empfänger pflegen, Nachricht senden, im Posteingang beantworten", async ({ page }) => {
  const extra = `e2e-support-${Date.now()}@example.test`;
  const text = `E2E-Supportnachricht ${Date.now()}`;

  await loginAsPlatformAdmin(page);
  // Empfänger stehen in den Plattform-Einstellungen
  await page.goto("/platform-settings");
  await expect(page.getByRole("heading", { name: "Plattform-Einstellungen", level: 1 })).toBeVisible();

  // Empfänger hinzufügen (ungültige Adresse wird abgelehnt). Eine feste Basisadresse sorgt dafür,
  // dass die Testadresse am Ende entfernt werden kann (die letzte Adresse ist nicht löschbar).
  const input = page.getByLabel("Neue Empfänger-Adresse");
  const addRecipient = async (value: string) => {
    if (!(await input.isVisible())) await page.getByRole("button", { name: "Hinzufügen" }).click();
    await input.fill(value);
    await page.getByRole("button", { name: "Hinzufügen" }).click();
  };
  const recipients = page.getByRole("list", { name: "Support-Empfänger" });
  const base = "e2e-support-base@example.test";
  await expect(recipients.or(page.getByText("Noch keine Adresse"))).toBeVisible();
  if ((await recipients.getByText(base).count()) === 0) {
    await addRecipient(base);
    await expect(recipients.getByText(base)).toBeVisible();
  }
  await addRecipient("keine-mail");
  await expect(page.getByText("Das sieht nicht nach einer E-Mail-Adresse aus.")).toBeVisible();
  await addRecipient(extra);
  await expect(recipients.getByText(extra)).toBeVisible();

  // Nachricht über das Kontaktformular senden
  await page.getByRole("link", { name: "Hilfe" }).click();
  await expect(page.getByRole("heading", { name: "Hilfe & Support", level: 1 })).toBeVisible();
  await page.getByText("Etwas funktioniert nicht").click();
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  await expect(page.getByText("Bitte schreib ein paar Worte.")).toBeVisible();
  await page.getByLabel("Deine Nachricht").fill(text);
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  await expect(page.getByText("Danke, deine Nachricht ist angekommen.")).toBeVisible();

  // Support-Liste zeigt die Nachricht unter „Offen“; Klick öffnet sie im Seitenpanel
  await page.goto("/support");
  await expect(page.getByRole("heading", { name: "Support", level: 1 })).toBeVisible();
  const item = page.getByTestId("support-message").filter({ hasText: text });
  const detail = page.getByTestId("support-detail");
  await expect(item).toBeVisible();
  await item.click();
  await expect(detail.getByText(text)).toBeVisible();

  // Interne Notiz anlegen, erscheint im Verlauf unter der Nachricht
  const note = `E2E-Notiz ${Date.now()}`;
  await detail.getByRole("textbox", { name: "Interne Notiz" }).fill(note);
  await detail.getByRole("button", { name: "Notiz speichern" }).click();
  await expect(detail.getByTestId("support-note").filter({ hasText: note })).toBeVisible();

  await detail.getByRole("button", { name: "Als beantwortet markieren" }).click();
  await page.keyboard.press("Escape");
  // Liste startet bei „Offen“; die Status-Pill „Beantwortet“ zeigt die erledigte Nachricht
  await expect(item).toHaveCount(0);
  await page.getByRole("group", { name: "Bearbeitungsstand" }).getByRole("button", { name: /^Beantwortet/ }).click();
  await item.click();
  await expect(detail.getByRole("button", { name: "Wieder als offen markieren" })).toBeVisible();

  // Testadresse wieder entfernen (mit Rückfrage)
  await page.goto("/platform-settings");
  await recipients.getByRole("button", { name: `${extra} entfernen` }).click();
  await recipients.getByRole("button", { name: "Ja" }).click();
  await expect(recipients.getByText(extra)).toHaveCount(0);
});

test("Onboarding: Willkommens-Dialog und Rundgang für neue Trainer:innen", async ({
  page,
  browser,
}, testInfo) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const { trainer, context, email } = await createActiveTrainer(page, browser, testInfo, {
    showOnboarding: true,
  });
  try {
    await trainer.goto("/courses");
    const welcome = trainer.getByRole("dialog", { name: "Willkommen bei class-y!" });
    await expect(welcome).toBeVisible();
    await welcome.getByRole("button", { name: "Rundgang starten" }).click();

    const tour = trainer.getByRole("dialog", { name: "Meine Kurse" });
    await expect(tour).toContainText("Schritt 1 von 5");
    for (let i = 0; i < 4; i++) {
      await trainer.getByRole("button", { name: "Weiter" }).click();
    }
    await expect(trainer.getByText("Schritt 5 von 5")).toBeVisible();
    await trainer.getByRole("button", { name: "Fertig" }).click();
    await expect(trainer.getByText("Fertig! Den Rundgang findest du jederzeit unter „Hilfe“.")).toBeVisible();

    // Dialog erscheint nicht erneut; Rundgang lässt sich unter Hilfe neu starten
    await trainer.reload();
    await expect(trainer.getByRole("link", { name: "Hilfe" })).toBeVisible();
    await expect(trainer.getByRole("dialog", { name: "Willkommen bei class-y!" })).toHaveCount(0);
    await trainer.getByRole("link", { name: "Hilfe" }).click();
    await expect(trainer.getByRole("button", { name: "Kurse erfassen" })).toBeVisible();
    await expect(trainer.getByRole("button", { name: "Studio anlegen" })).toHaveCount(0);
    await trainer.getByRole("button", { name: "Rundgang starten" }).click();
    await expect(trainer.getByText("Schritt 1 von 5")).toBeVisible();
    await trainer.getByRole("button", { name: "Beenden" }).click();
    await expect(trainer.getByText("Schritt 1 von 5")).toHaveCount(0);
  } finally {
    await context.close();
    await endTrainerContract(page, email);
  }
});
