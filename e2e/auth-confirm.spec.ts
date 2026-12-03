import { test, expect } from "@playwright/test";
import {
  ensureAdminHasCompany,
  fillNewPassword,
  findTeamRow,
  getInviteLink,
  loginAsPlatformAdmin,
  openEmailLink,
} from "./helpers";

// Links aus Einladungs- und Reset-Mails: Das bloße Öffnen (GET, z. B. durch Link-Vorschauen oder
// Virenscanner) darf den Einmal-Token nicht verbrauchen. Erst der Button auf /auth/accept löst ein.

test("GET /auth/confirm zeigt die Zwischenseite und behält die Parameter", async ({ page }) => {
  await page.goto("/auth/confirm?token_hash=abc123&type=invite&next=/reset-password");
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/auth/accept" &&
      url.searchParams.get("token_hash") === "abc123" &&
      url.searchParams.get("type") === "invite" &&
      url.searchParams.get("next") === "/reset-password",
  );
  await expect(page.getByRole("heading", { name: "Einladung annehmen" })).toBeVisible();
  await expect(page.locator('input[name="token_hash"]')).toHaveValue("abc123");
  await expect(page.locator('input[name="type"]')).toHaveValue("invite");
  await expect(page.locator('input[name="next"]')).toHaveValue("/reset-password");
});

test("Reset-Links bekommen den passenden Text", async ({ page }) => {
  await page.goto("/auth/confirm?token_hash=abc123&type=recovery&next=/reset-password");
  await expect(page.getByRole("heading", { name: "Passwort zurücksetzen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Weiter zum neuen Passwort" })).toBeVisible();
});

test("Weiterleitung bleibt auf demselben Host (Cookie-Host = Host von /reset-password)", async ({ request, baseURL }) => {
  const res = await request.get("/auth/confirm?token_hash=abc123&type=invite&next=/reset-password", {
    maxRedirects: 0,
  });
  expect(res.status()).toBe(307);
  const location = new URL(res.headers()["location"], baseURL);
  expect(location.origin).toBe(new URL(baseURL!).origin);
  expect(location.pathname).toBe("/auth/accept");
});

test("ungültiger Link führt auf die Fehlerseite mit Weg zum neuen Link", async ({ page }) => {
  await page.goto("/auth/confirm?token_hash=ungueltig&type=invite&next=/reset-password");
  await page.getByRole("button", { name: "Einladung annehmen" }).click();
  await page.waitForURL(/\/auth\/error/);
  await expect(page.getByRole("heading", { name: "Link ungültig oder abgelaufen" })).toBeVisible();
  await expect(page.getByText("Jeder Link funktioniert nur einmal.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Neuen Link anfordern" })).toHaveAttribute("href", "/forgot-password");
});

test("Zwischenseite ohne Parameter leitet auf die Fehlerseite", async ({ page }) => {
  await page.goto("/auth/accept");
  await page.waitForURL(/\/auth\/error/);
});

// Echter Reset-Link aus Mailpit (lokaler Stack nötig): Ein Vorab-Abruf verbraucht ihn nicht.
test("Vorab-Abruf (Link-Vorschau) verbraucht den Reset-Link nicht", async ({ page, request }) => {
  const email = process.env.E2E_PLATFORM_ADMIN_EMAIL;
  test.skip(!email, "E2E_PLATFORM_ADMIN_EMAIL fehlt");
  await page.goto("/forgot-password");
  await page.getByLabel("E-Mail-Adresse").fill(email!);
  await page.getByRole("button", { name: "Reset-Link senden" }).click();
  await expect(page.getByText(/ist jetzt eine E-Mail mit einem Reset-Link unterwegs/)).toBeVisible();
  await expect(page.getByText(email!, { exact: true })).toBeVisible();

  const link = await getInviteLink(email!);
  // Simulierter Scanner: ruft den Link inkl. Weiterleitungen ab, ohne zu klicken.
  const prefetch = await request.get(link);
  expect(prefetch.ok()).toBeTruthy();

  await openEmailLink(page, link);
  await page.waitForURL(/\/reset-password/);
  await expect(page.getByRole("heading", { name: "Neues Passwort setzen" })).toBeVisible();
  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"))).toBeTruthy();

  // Derselbe Link noch einmal (z. B. Doppelklick): Token verbraucht, aber angemeldet -> weiter zum
  // Ziel statt „Link ungültig“.
  await openEmailLink(page, link);
  await page.waitForURL(/\/reset-password/);
  await expect(page.getByRole("heading", { name: "Neues Passwort setzen" })).toBeVisible();
});

test("/reset-password ohne Session zeigt Hinweis, Login leitet zurück, /auth/error & Profil verlinken", async ({
  page,
}) => {
  await page.goto("/reset-password");
  await expect(page.getByRole("heading", { name: "Anmeldung erforderlich" })).toBeVisible();
  const loginLink = page.getByRole("link", { name: "Anmelden" });
  await expect(loginLink).toHaveAttribute("href", "/login?next=/reset-password");
  await expect(page.getByRole("link", { name: "Neuen Link anfordern" })).toHaveAttribute(
    "href",
    "/forgot-password",
  );

  const email = process.env.E2E_PLATFORM_ADMIN_EMAIL;
  const password = process.env.E2E_PLATFORM_ADMIN_PASSWORD;
  test.skip(!email || !password, "E2E_PLATFORM_ADMIN_EMAIL / _PASSWORD fehlen");

  await loginLink.click();
  await page.waitForURL(/\/login\?next=/);
  await page.getByLabel("E-Mail-Adresse").fill(email!);
  await page.getByLabel("Passwort", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await page.waitForURL(/\/reset-password/);
  await expect(page.getByRole("heading", { name: "Neues Passwort setzen" })).toBeVisible();
  await expect(page.getByText(`Konto: ${email}`)).toBeVisible();

  // /auth/error für bereits Angemeldete führt direkt zu /reset-password.
  await page.goto("/auth/error");
  await expect(page.getByRole("heading", { name: "Du bist bereits angemeldet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Passwort festlegen" })).toHaveAttribute(
    "href",
    "/reset-password",
  );

  // Profil bietet direkten Link „Passwort ändern“.
  await page.goto("/profile");
  await expect(page.getByTestId("profile-change-password")).toHaveAttribute(
    "href",
    "/reset-password",
  );
});

const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

async function mailCountFor(email: string): Promise<number> {
  const res = await fetch(
    `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
  ).then((r) => r.json());
  return (res.messages ?? []).length;
}

test("Personen-Panel: Zugangslink erneut senden & gmail/googlemail-Fallback", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(!process.env.E2E_PLATFORM_ADMIN_EMAIL, "E2E_PLATFORM_ADMIN_EMAIL fehlt");

  const local = `e2e-gm-${Date.now()}`;
  const googlemail = `${local}@googlemail.com`;
  const gmail = `${local}@gmail.com`;
  const trainerPw = `GmTest!${Date.now()}`;

  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  await page.goto("/trainers");
  await page.getByRole("button", { name: "Vereinbarung anbieten" }).click();
  await page.getByLabel("E-Mail-Adresse der Person").fill(googlemail);
  await page.getByLabel("Betrag (€)").fill("35,00");
  await page.getByLabel("Gültig ab").fill(new Date().toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Angebot senden" }).click();
  await expect(page.getByText("Einladung und Angebot gesendet.")).toBeVisible();

  await getInviteLink(googlemail);
  const initialCount = await mailCountFor(googlemail);
  expect(initialCount).toBeGreaterThanOrEqual(1);

  // Im Personen-Panel (Personal) den Zugangslink erneut senden.
  await page.goto("/team");
  const row = await findTeamRow(page, googlemail);
  await expect(row).toBeVisible();
  await row.click();
  const panel = page.getByTestId("person-panel");
  await expect(panel).toBeVisible();

  await page.waitForTimeout(1200);
  await panel.getByTestId("panel-resend-access-link").click();
  await expect(page.getByText(`Einladungslink an ${googlemail} gesendet.`)).toBeVisible();
  await expect.poll(() => mailCountFor(googlemail), { timeout: 10_000 }).toBeGreaterThan(initialCount);

  // Trainerin nimmt Einladung an und setzt Passwort.
  const trainerCtx = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const trainer = await trainerCtx.newPage();
    await openEmailLink(trainer, await getInviteLink(googlemail));
    await fillNewPassword(trainer, trainerPw);
    await trainer.getByRole("button", { name: "Neues Passwort setzen" }).click();
    await trainer.waitForURL((url) => !url.pathname.startsWith("/reset-password"));

    // Frischer Kontext: Login mit @gmail.com-Schreibweise funktioniert automatisch.
    const loginCtx = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: { cookies: [], origins: [] },
    });
    try {
      const loginPage = await loginCtx.newPage();
      await loginPage.goto("/login");
      await loginPage.getByLabel("E-Mail-Adresse").fill(gmail);
      await loginPage.getByLabel("Passwort", { exact: true }).fill(trainerPw);
      await loginPage.getByRole("button", { name: "Anmelden" }).click();
      await loginPage.waitForURL((url) => !url.pathname.startsWith("/login"));
    } finally {
      await loginCtx.close();
    }

    // „Passwort vergessen“ mit @gmail.com schickt Reset-Mail an das @googlemail.com-Konto.
    const beforeReset = await mailCountFor(googlemail);
    const resetCtx = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: { cookies: [], origins: [] },
    });
    try {
      const resetPage = await resetCtx.newPage();
      await resetPage.waitForTimeout(1200);
      await resetPage.goto("/forgot-password");
      await resetPage.getByLabel("E-Mail-Adresse").fill(gmail);
      await resetPage.getByRole("button", { name: "Reset-Link senden" }).click();
      await expect(resetPage.getByText(gmail, { exact: true })).toBeVisible();
      await expect.poll(() => mailCountFor(googlemail), { timeout: 10_000 }).toBeGreaterThan(beforeReset);
    } finally {
      await resetCtx.close();
    }
  } finally {
    await trainerCtx.close();
  }
});
