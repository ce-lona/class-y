import { test, expect } from "@playwright/test";
import { getInviteLink, openEmailLink } from "./helpers";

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
