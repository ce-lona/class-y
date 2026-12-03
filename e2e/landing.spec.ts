import { expect, test } from "@playwright/test";

// Startseite ohne Anmeldung: Video, Demo per E-Mail, Preisrechner mit Listenpreisen, Englisch.
// Mit Aufzeichnung, damit sich der Ablauf als Video anschauen lässt.
test.use({ video: "on" });

test.describe("Landing Page", () => {
  test("zeigt Hero, Video und Demo-Mail", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Kurse planen, erfassen, abrechnen.");
    await expect(page.getByRole("banner").getByRole("link", { name: "Anmelden" })).toHaveAttribute("href", "/login");

    const mailto = await page.getByTestId("demo-mailto").getAttribute("href");
    expect(mailto).toMatch(/^mailto:info@class-y\.de\?subject=/);
    const body = decodeURIComponent(mailto!.split("body=")[1]);
    for (const field of ["Name:", "Studio / Firma:", "Anzahl Studios:", "Wunschtermin"]) {
      expect(body).toContain(field);
    }

    // Kontakt: schlichter mailto-Link ohne vorbereiteten Text, auch im Footer.
    await expect(page.locator("#kontakt")).toContainText("Noch Fragen?");
    await expect(page.getByTestId("contact-mail")).toHaveAttribute("href", "mailto:info@class-y.de");
    await expect(page.getByTestId("footer-mail")).toHaveAttribute("href", "mailto:info@class-y.de");

    // Desktop: Querformat sichtbar, lädt erst beim Abspielen.
    const wide = page.getByTestId("video-wide");
    await expect(wide).toBeVisible();
    await expect(wide).toHaveAttribute("preload", "none");
    await expect(wide.locator("source")).toHaveAttribute("src", "/landing/video/werbevideo-1080p.mp4");
    await expect(page.getByTestId("video-tall")).toBeHidden();
    const res = await page.request.get("/landing/video/poster-quer.webp");
    expect(res.ok()).toBe(true);
  });

  test("Preisrechner rechnet mit den Listenpreisen", async ({ page }) => {
    await page.goto("/");
    await page.locator("#preise").scrollIntoViewIfNeeded();
    // Vorschlag: 1 Studio, 10 Freiberufliche, 2 Angestellte mit Nachweis, Pauschale 2,50 € an.
    await expect(page.getByTestId("calc-total")).toHaveText("52,00 €");
    await expect(page.getByTestId("calc-covered")).toHaveText("25,00 €");
    await expect(page.getByTestId("calc-remaining")).toHaveText("27,00 €");

    // 12 Studios: 8 bezahlte (ab dem 10. kostenlos), 3 kostenlose.
    await page.locator("#calc-studios").fill("12");
    await expect(page.getByTestId("calc-line-studios")).toContainText("8 weitere Studios");
    await expect(page.getByTestId("calc-line-studios")).toContainText("72,00 €");
    await expect(page.getByTestId("calc-line-free-studios")).toContainText("3 weitere Studios kostenlos");
    await expect(page.getByTestId("calc-total")).toHaveText("124,00 €");

    // Ohne Pauschale keine Gegenrechnung.
    await page.getByRole("group", { name: "Verwaltungspauschale weitergeben?" }).getByRole("button", { name: "Nein" }).click();
    await expect(page.getByTestId("calc-covered")).toHaveCount(0);
    await expect(page.locator("#calc-fee")).toHaveCount(0);
  });

  test("Handy: Hochformat-Video", async ({ browser }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      recordVideo: { dir: testInfo.outputPath("handy-video") },
    });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByTestId("video-tall")).toBeVisible();
    await expect(page.getByTestId("video-wide")).toBeHidden();
    await context.close();
  });

  test("Sprache Englisch über den Footer", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Plan, log and bill classes.");
    await expect(page.getByTestId("calc-total")).toHaveText("€52.00");
    const mailto = await page.getByTestId("demo-mailto").getAttribute("href");
    expect(decodeURIComponent(mailto!)).toContain("Preferred date and time:");
  });
});
