import { expect, test } from "@playwright/test";

// Öffentliche Seite /empfehlungsbonus (Ziel des Buttons auf lonavel.com): ohne Login erreichbar,
// Bedingungen sichtbar, Empfehlung per vorbereiteter E-Mail, auf Englisch umschaltbar, indexierbar.
// Mit Aufzeichnung, damit sich der Ablauf als Video anschauen lässt.
test.use({ video: "on", storageState: { cookies: [], origins: [] } });

test.describe("Empfehlungsbonus", () => {
  test("Seite ohne Login mit Bedingungen und E-Mail-Vorlage", async ({ page }) => {
    const res = await page.goto("/empfehlungsbonus");
    expect(res?.headers()["x-robots-tag"]).toBeUndefined();
    await expect(page).toHaveTitle(/class-y Empfehlungsbonus/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("100 € für deine Empfehlung");
    await expect(page.getByRole("heading", { name: "Teilnahmebedingungen" })).toBeVisible();
    await expect(page.getByText("erste class-y-Rechnung bezahlt hat")).toBeVisible();

    const mail = page.getByTestId("referral-mail");
    await expect(mail).toHaveAttribute("href", /^mailto:info@class-y\.de\?subject=Empfehlung%20f%C3%BCr%20class-y&body=/);
    await expect(page.getByRole("banner").getByRole("link", { name: "Anmelden" })).toHaveAttribute("href", "/login");
  });

  test("Englisch über den Footer", async ({ page }) => {
    await page.goto("/empfehlungsbonus");
    await page.getByRole("contentinfo").getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("€100 for your recommendation");
    await expect(page.getByRole("heading", { name: "Terms" })).toBeVisible();
  });

  test("steht in der Sitemap", async ({ request }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("<loc>https://www.class-y.de/empfehlungsbonus</loc>");
  });
});
