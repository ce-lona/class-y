import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  getInviteLink,
  loginAsPlatformAdmin,
  openEmailLink,
  uniqueEmail,
  uniqueName,
} from "./helpers";

// Profil › „E-Mail ändern“: ein Bestätigungslink an die neue Adresse (Secure email change aus),
// danach gilt sie; die bisherige Adresse bekommt einen Hinweis.

test("/change-email ohne Session zeigt Hinweis mit Login-Link", async ({ page }) => {
  await page.goto("/change-email");
  await expect(page.getByRole("heading", { name: "Anmeldung erforderlich" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Anmelden" })).toHaveAttribute("href", "/login?next=/change-email");
});

test("Links aus der E-Mail-ändern-Mail bekommen den passenden Text", async ({ page }) => {
  await page.goto("/auth/confirm?token_hash=abc123&type=email_change&next=/email-confirmed");
  await expect(page.getByRole("heading", { name: "E-Mail-Adresse bestätigen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Adresse bestätigen" })).toBeVisible();
});

test("Profil verlinkt „E-Mail ändern“, gleiche Adresse wird abgelehnt", async ({ page }) => {
  const email = process.env.E2E_PLATFORM_ADMIN_EMAIL;
  test.skip(!email, "E2E_PLATFORM_ADMIN_EMAIL fehlt");
  await loginAsPlatformAdmin(page);
  await page.goto("/profile");
  await page.getByTestId("profile-change-email").click();
  await page.waitForURL(/\/change-email/);
  await expect(page.getByRole("heading", { name: "E-Mail-Adresse ändern" })).toBeVisible();
  await expect(page.getByText(`Aktuell: ${email}`)).toBeVisible();
  await page.getByLabel("Neue E-Mail-Adresse").fill(email!.toUpperCase());
  await page.getByRole("button", { name: "Bestätigungslink senden" }).click();
  await expect(page.getByText("Das ist schon deine Adresse.")).toBeVisible();
});

// Lokaler Stack mit Mailpit nötig (wie die anderen Einladungs-Tests).
test("Trainer:in ändert die Login-Adresse selbst, mit Bestätigungslink an die neue Adresse", async ({
  page,
  browser,
}, testInfo) => {
  // Trainer:in anlegen + Vertrag annehmen + Wechsel + Aufräumen: deutlich über 30 s in CI.
  test.setTimeout(120_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const name = uniqueName("E2E Mailwechsel");
  const { trainer, context, email: oldEmail } = await createActiveTrainer(page, browser, testInfo, { name });
  const newEmail = uniqueEmail("e2e-neu");

  await trainer.goto("/profile");
  await trainer.getByTestId("profile-change-email").click();
  await trainer.getByLabel("Neue E-Mail-Adresse").fill(newEmail);
  await trainer.getByRole("button", { name: "Bestätigungslink senden" }).click();
  await expect(trainer.getByTestId("change-email-sent")).toContainText(newEmail);

  await trainer.goto("/profile");
  await expect(trainer.getByTestId("profile-email-pending")).toContainText(newEmail);

  // Ein Link an die neue Adresse reicht.
  await openEmailLink(trainer, await getInviteLink(newEmail));
  await trainer.waitForURL(/\/email-confirmed/);
  const done = trainer.getByTestId("email-confirmed-done");
  await expect(done).toContainText(newEmail);

  // Hinweis-Mail an die bisherige Adresse (Mailpit, lokaler Stack).
  const mailpit = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${oldEmail}" subject:"Anmelde-Adresse wurde geändert"`);
        const res = await fetch(`${mailpit}/api/v1/search?query=${query}`).then((r) => r.json());
        return (res.messages ?? []).length;
      },
      { message: `Hinweis-Mail an ${oldEmail}`, timeout: 15_000 },
    )
    .toBeGreaterThan(0);

  await trainer.goto("/profile");
  await expect(trainer.getByText(newEmail, { exact: true }).first()).toBeVisible();
  await expect(trainer.getByTestId("profile-email-pending")).toHaveCount(0);
  await context.close();

  await endTrainerContract(page, name);
});
