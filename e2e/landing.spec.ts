import { expect, test } from "@playwright/test";

// Startseite ohne Anmeldung: Video, Demo per E-Mail, Preisrechner mit Listenpreisen, Englisch.
// Die Edge Function liegt auf der Supabase-Domain; gemockte Antworten brauchen CORS-Header.
const CORS = { "Access-Control-Allow-Origin": "*" };

// Mit Aufzeichnung, damit sich der Ablauf als Video anschauen lässt.
// Service Worker aus, sonst laufen Fetches an ihm vorbei und page.route sieht sie nicht.
test.use({ video: "on", serviceWorkers: "block" });

test.describe("Landing Page", () => {
  test("zeigt Hero, Video und Demo-Mail", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Kurse planen, erfassen, abrechnen.");
    await expect(page.getByRole("banner").getByRole("link", { name: "Anmelden" })).toHaveAttribute("href", "/login");

    // Demo-Buttons springen zum Kontaktformular.
    await expect(page.getByRole("banner").getByRole("link", { name: "Demo-Termin anfragen" })).toHaveAttribute("href", "#kontakt");

    // Mail-Adresse bleibt als Alternative zum Formular, auch im Footer.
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
    await expect(page.getByTestId("contact-form")).toContainText("Request a demo");
  });

  test("Kontaktformular: Demo-Anfrage mit gemocktem Versand", async ({ page }) => {
    let payload: Record<string, unknown> | null = null;
    await page.route("**/functions/v1/send-contact-request", async (route) => {
      payload = route.request().postDataJSON();
      await route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
    await page.goto("/");
    await page.getByRole("banner").getByRole("link", { name: "Demo-Termin anfragen" }).click();
    const form = page.getByTestId("contact-form");
    await expect(form.getByRole("button", { name: "Demo-Termin", exact: true })).toHaveAttribute("aria-pressed", "true");

    // Honeypot ist für Menschen nicht erreichbar.
    await expect(page.locator("#contact-website")).toHaveAttribute("tabindex", "-1");

    await form.getByLabel("Dein Name").fill("Erika Beispiel");
    await form.getByLabel("Studio / Firma").fill("Muster.Fit GmbH");
    await form.getByLabel("E-Mail").fill("erika@example.com");
    await form.getByRole("button", { name: "2–3" }).click();
    await form.getByLabel(/Wunschtermin/).fill("Di vormittags");
    await form.getByRole("button", { name: "Demo-Termin anfragen" }).click();

    await expect(page.getByTestId("contact-success")).toContainText("Danke, wir melden uns!");
    expect(payload).toMatchObject({
      topic: "demo",
      name: "Erika Beispiel",
      company: "Muster.Fit GmbH",
      email: "erika@example.com",
      studios: "2-3",
      preferred_time: "Di vormittags",
      website: "",
      locale: "de",
    });
    expect(typeof payload!.elapsed_ms).toBe("number");
  });

  test("Kontaktformular: Pflichtfelder, Honeypot und Fehler", async ({ page }) => {
    const bodies: Record<string, unknown>[] = [];
    await page.route("**/functions/v1/send-contact-request", async (route) => {
      bodies.push(route.request().postDataJSON());
      await route.fulfill({
        status: 429,
        headers: CORS,
        contentType: "application/json",
        body: JSON.stringify({ error: "rate_limited" }),
      });
    });
    await page.goto("/#kontakt");
    const form = page.getByTestId("contact-form");
    await form.getByRole("button", { name: "Allgemeine Frage" }).click();

    // Leer absenden: freundliche Hinweise, keine Anfrage.
    await form.getByRole("button", { name: "Frage senden" }).click();
    await expect(form).toContainText("Bitte gib deinen Namen an.");
    await expect(form).toContainText("Bitte gib eine gültige E-Mail-Adresse an.");
    await expect(form).toContainText("Bitte schreib uns deine Frage.");
    expect(bodies).toHaveLength(0);

    await form.getByLabel("Dein Name").fill("Max Muster");
    await form.getByLabel("E-Mail").fill("max@example.com");
    await form.getByLabel("Nachricht").fill("Gibt es eine Testphase?");
    // Bots füllen das versteckte Feld; der Wert geht mit, die Function verwirft die Anfrage still.
    await page.locator("#contact-website").fill("https://spam.example", { force: true });
    await form.getByRole("button", { name: "Frage senden" }).click();

    await expect(page.getByTestId("contact-error")).toContainText("mehrere Anfragen");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ topic: "question", website: "https://spam.example", studios: null });
  });
});
