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

// Profil › „E-Mail ändern“: Bestätigungslinks gehen an alte UND neue Adresse (Secure email change);
// erst wenn beide bestätigt sind, gilt die neue Login-Adresse.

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
  await page.getByRole("button", { name: "Bestätigungslinks senden" }).click();
  await expect(page.getByText("Das ist schon deine Adresse.")).toBeVisible();
});

// Lokaler Stack mit Mailpit nötig (wie die anderen Einladungs-Tests).
test("Trainer:in ändert die Login-Adresse selbst, mit Bestätigung beider Adressen", async ({
  page,
  browser,
}, testInfo) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const name = uniqueName("E2E Mailwechsel");
  const { trainer, context, email: oldEmail } = await createActiveTrainer(page, browser, testInfo, { name });
  const newEmail = uniqueEmail("e2e-neu");

  await trainer.goto("/profile");
  await trainer.getByTestId("profile-change-email").click();
  await trainer.getByLabel("Neue E-Mail-Adresse").fill(newEmail);
  await trainer.getByRole("button", { name: "Bestätigungslinks senden" }).click();
  await expect(trainer.getByTestId("change-email-sent")).toContainText(oldEmail);
  await expect(trainer.getByTestId("change-email-sent")).toContainText(newEmail);

  await trainer.goto("/profile");
  await expect(trainer.getByTestId("profile-email-pending")).toContainText(newEmail);

  // Erst der Link an die neue Adresse. Mit „Secure email change“ ist der Wechsel danach noch
  // offen (pending); das lokale Supabase in CI schließt ihn teils schon nach diesem Link ab
  // (PKCE-Token). Beides zulassen; ist er offen, folgt der Link an die bisherige Adresse.
  await openEmailLink(trainer, await getInviteLink(newEmail));
  await trainer.waitForURL(/\/email-confirmed/);
  const pending = trainer.getByTestId("email-confirmed-pending");
  const done = trainer.getByTestId("email-confirmed-done");
  await expect(pending.or(done)).toBeVisible();
  if (await pending.isVisible()) {
    await openEmailLink(trainer, await getInviteLink(oldEmail));
    await trainer.waitForURL(/\/email-confirmed/);
  }
  await expect(done).toContainText(newEmail);

  await trainer.goto("/profile");
  await expect(trainer.getByText(newEmail, { exact: true }).first()).toBeVisible();
  await expect(trainer.getByTestId("profile-email-pending")).toHaveCount(0);
  await context.close();

  await endTrainerContract(page, name);
});
