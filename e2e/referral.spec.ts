import { expect, test } from "@playwright/test";
import { createActiveTrainer, endTrainerContract, ensureAdminHasCompany, loginAsPlatformAdmin } from "./helpers";

// class-y Empfehlungsbonus. Öffentliche Seite /empfehlungsbonus (Ziel des Buttons auf lonavel.com):
// ohne Login erreichbar, Bedingungen sichtbar, Empfehlung per vorbereiteter E-Mail, auf Englisch
// umschaltbar, indexierbar. Dazu der einmalige Hinweis nach dem Login für reine Trainer:innen.
// Mit Aufzeichnung, damit sich die Abläufe als Video anschauen lassen.
test.use({ video: "on" });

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

  test("Hinweis nach dem Login: Später erinnern, dann Zeig mir mehr", async ({ page, browser }, testInfo) => {
    // Zwei Browser und Aufräumen am Ende: auf dem CI-Dev-Server knapp über 30 s.
    test.setTimeout(60_000);
    await loginAsPlatformAdmin(page);
    await ensureAdminHasCompany(page);
    const { trainer, context, email } = await createActiveTrainer(page, browser, testInfo, {
      showOnboarding: true,
      showNotices: true,
    });
    try {
      // Erst der Willkommens-Dialog, der Hinweis wartet so lange.
      await trainer.goto("/home");
      const welcome = trainer.getByRole("dialog", { name: "Willkommen bei class-y!" });
      await expect(welcome).toBeVisible();
      const notice = trainer.getByRole("dialog", { name: "100 € für deine Studio-Empfehlung" });
      await expect(notice).toHaveCount(0);
      await welcome.getByRole("button", { name: "Später" }).click();

      // Später erinnern: weg, auch nach Neuladen im selben Tab.
      await expect(notice).toBeVisible();
      await expect(notice).toContainText("Gilt nur für Studios, die class-y noch nicht nutzen.");
      await notice.getByRole("button", { name: "Später erinnern" }).click();
      await expect(notice).toHaveCount(0);
      await trainer.reload();
      await expect(trainer.getByTestId("trainer-home")).toBeVisible();
      await expect(notice).toHaveCount(0);

      // Neuer Tab = nächster Login: wieder da. Zeig mir mehr führt zu den Bedingungen.
      const second = await context.newPage();
      await second.goto("/home");
      const again = second.getByRole("dialog", { name: "100 € für deine Studio-Empfehlung" });
      await expect(again).toBeVisible();
      await again.getByRole("button", { name: "Zeig mir mehr" }).click();
      await second.waitForURL("**/empfehlungsbonus");
      await expect(second.getByRole("heading", { name: "Teilnahmebedingungen" })).toBeVisible();

      // Danach nie wieder, auch nicht in einem neuen Tab.
      const third = await context.newPage();
      await third.goto("/home");
      await expect(third.getByTestId("trainer-home")).toBeVisible();
      await third.waitForTimeout(1500);
      await expect(third.getByTestId("referral-notice")).toHaveCount(0);
    } finally {
      await endTrainerContract(page, email);
      await context.close();
    }
  });
});
