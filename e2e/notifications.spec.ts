import { expect, test } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  ensureOwnActiveContract,
  loginAsPlatformAdmin,
} from "./helpers";

// Gleicher Schlüssel wie NOTIFY_SETUP_FORCE_STORAGE_KEY in components/notifications/notify-setup-wizard.tsx.
const NOTIFY_SETUP_FORCE_STORAGE_KEY = "class-y:e2e-notify-setup-live";

// Benachrichtigungen für Trainer:innen (Stufe 1, Prototyp design/prototypes/benachrichtigungen.html):
// Profil-Matrix je Anlass und Kanal, Ruhezeit, Filter für ausgeschriebene Vertretungen, Glocke und
// der Einrichtungsassistent nach dem Login. Push und Mails werden hier nicht verschickt (Versand ist
// bis zur Freigabe aus); geprüft wird, was gespeichert wird und was die App zeigt.
test.use({ video: "on" });

test("Profil: Matrix, Ruhezeit und Filter für Ausschreibungen speichern", async ({ page }) => {
  test.setTimeout(60_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  await ensureOwnActiveContract(page, process.env.E2E_PLATFORM_ADMIN_EMAIL!);

  await page.goto("/profile");
  const card = page.getByTestId("notification-settings");
  await expect(card.getByText("In der App immer an.")).toBeVisible();
  // Versand ist bis zur Freigabe aus: Hinweis im Profil.
  await expect(card.getByTestId("notify-delivery-off")).toBeVisible();
  // WhatsApp gibt es in Phase 1 nicht.
  await expect(card.getByText("WhatsApp")).toHaveCount(0);

  // Mail für „Vertretungen für mich“ umschalten, bleibt nach dem Neuladen.
  const directMail = () => page.getByTestId("notify-sub-direct-mail");
  const before = await directMail().isChecked();
  await directMail().setChecked(!before);
  await expect(card.getByText("Gespeichert.")).toBeVisible();
  await page.reload();
  await expect(directMail()).toBeChecked({ checked: !before });
  await directMail().setChecked(before);
  await expect(card.getByText("Gespeichert.")).toBeVisible();

  // Ruhezeit: Uhrzeit ändern, bleibt nach dem Neuladen; danach zurück auf 22:00.
  await page.getByTestId("quiet-from").fill("21:30");
  await expect(card.getByText(/Keine Push-Nachrichten von 21:30 bis/)).toBeVisible();
  await expect(card.getByText("Gespeichert.")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("quiet-from")).toHaveValue("21:30");
  await page.getByTestId("quiet-from").fill("22:00");
  await expect(card.getByText("Gespeichert.")).toBeVisible();

  // Filter: „Abends ab 18“ wählen, „Kann nicht“ überschneidet sich → Hinweis; ohne Überschneidung speichern.
  await page.getByTestId("open-filter").click();
  const drawer = page.getByRole("dialog", { name: "Welche Ausschreibungen?" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText("Unabhängig von diesem Filter kann dich das Studio weiter direkt anfragen.", { exact: false })).toBeVisible();
  // Ausgangszustand: alles, was passt (ggf. aus einem abgebrochenen Lauf zurücksetzen).
  const evening = drawer.getByTestId("filter-can").getByRole("button", { name: "Abends ab 18" });
  if ((await evening.getAttribute("aria-pressed")) === "true") await evening.click();
  await evening.click();
  await expect(evening).toHaveAttribute("aria-pressed", "true");
  await drawer.getByRole("button", { name: "Zeit, in der du nicht kannst" }).click();
  await expect(drawer.getByTestId("filter-overlap")).toBeVisible();
  await drawer.getByTestId("filter-cant").getByRole("button", { name: "Zeile entfernen" }).click();
  await expect(drawer.getByTestId("filter-overlap")).toHaveCount(0);
  await expect(drawer.getByTestId("filter-preview")).toBeVisible();
  await drawer.getByTestId("filter-save").click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByTestId("filter-summary")).toContainText("kann:");

  // Wieder zurück auf „alles, was passt“.
  await page.getByTestId("open-filter").click();
  await drawer.getByTestId("filter-can").getByRole("button", { name: "Abends ab 18" }).click();
  await drawer.getByTestId("filter-save").click();
  await expect(page.getByTestId("filter-summary")).toHaveText("Alles, was zu dir passt");

  // Glocke in der Sidebar, Einstellungen-Link führt hierher.
  await page.locator("[data-testid=\"notification-bell\"]:visible").click();
  const panel = page.getByTestId("notification-panel");
  await expect(panel.getByRole("heading", { name: "Benachrichtigungen" })).toBeVisible();
  await panel.getByRole("link", { name: "Einstellungen" }).click();
  await expect(panel).toHaveCount(0);
  await expect(card).toBeVisible();
});

test("Einrichtungsassistent: Später einrichten, dann So wie empfohlen", async ({ page, browser }, testInfo) => {
  test.setTimeout(90_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const { trainer, context, email } = await createActiveTrainer(page, browser, testInfo, {
    showOnboarding: true,
    showNotices: true,
  });
  try {
    await trainer.goto("/home");
    // Erst Willkommen und Empfehlungsbonus, dann der Assistent.
    await trainer.getByRole("dialog", { name: "Willkommen bei class-y!" }).getByRole("button", { name: "Später" }).click();
    await trainer.getByRole("dialog", { name: "100 € für deine Studio-Empfehlung" }).getByRole("button", { name: "Überspringen" }).click();

    const wizard = trainer.getByRole("dialog", { name: "Wie sollen wir dir Bescheid geben?" });
    // Solange Push/Mail aus sind, startet der Assistent nicht von selbst.
    await expect(trainer.getByTestId("trainer-home")).toBeVisible();
    await trainer.waitForTimeout(1500);
    await expect(wizard).toHaveCount(0);

    // Für den Rest so tun, als wäre der Versand an (Flag nur für Tests).
    await trainer.evaluate((key) => window.localStorage.setItem(key, "1"), NOTIFY_SETUP_FORCE_STORAGE_KEY);
    await trainer.reload();
    await expect(wizard).toBeVisible();
    await expect(wizard.getByRole("button", { name: "Jetzt einrichten" })).toBeVisible();
    await wizard.getByRole("button", { name: "Später einrichten" }).click();
    await expect(wizard).toHaveCount(0);
    await trainer.reload();
    await expect(trainer.getByTestId("trainer-home")).toBeVisible();
    await expect(trainer.getByTestId("notify-setup")).toHaveCount(0);

    // Nächster Login (neuer Tab): wieder da. „So wie empfohlen“ speichert und zeigt die Zusammenfassung.
    const second = await context.newPage();
    await second.goto("/home");
    const again = second.getByRole("dialog", { name: "Wie sollen wir dir Bescheid geben?" });
    await expect(again).toBeVisible();
    await again.getByRole("button", { name: "So wie empfohlen" }).click();
    const done = second.getByTestId("notify-setup-done");
    await expect(done).toBeVisible();
    await expect(done).toContainText("Alles, was zu dir passt");
    await second.getByTestId("notify-setup-finish").click();
    await expect(second.getByTestId("notify-setup")).toHaveCount(0);

    // Danach nicht mehr automatisch; im Profil über „Einrichtung starten“ mit den Schritten.
    const third = await context.newPage();
    await third.goto("/profile");
    await expect(third.getByTestId("notification-settings")).toBeVisible();
    await third.waitForTimeout(1500);
    await expect(third.getByTestId("notify-setup")).toHaveCount(0);
    await expect(third.getByTestId("notify-sub-direct-mail")).toBeChecked();

    await third.getByTestId("notify-setup-start").click();
    const steps = third.getByTestId("notify-setup");
    await expect(steps.getByRole("heading", { name: "Wie sollen wir dich erreichen?" })).toBeVisible();
    await third.getByTestId("notify-setup-next").click();
    await steps.getByTestId("notify-setup-mode-can").click();
    await third.getByTestId("notify-setup-next").click();
    await steps.getByTestId("preset-evening").click();
    await third.getByTestId("notify-setup-next").click();
    await expect(steps.getByRole("heading", { name: "Welche Studios und Formate?" })).toBeVisible();
    await third.getByTestId("notify-setup-next").click();
    await expect(third.getByTestId("notify-setup-done")).toContainText("kann:");
    await third.getByTestId("notify-setup-finish").click();
    await expect(third.getByTestId("filter-summary")).toContainText("kann:");
  } finally {
    await endTrainerContract(page, email);
    await context.close();
  }
});
