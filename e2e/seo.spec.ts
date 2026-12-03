import { expect, test } from "@playwright/test";

// Suchmaschinen: Startseite und Rechtstexte indexierbar, App-Bereiche per X-Robots-Tag nicht.
test.describe("SEO", () => {
  test("Startseite liefert Inhalt, Canonical und JSON-LD schon im Server-HTML", async ({ request }) => {
    const res = await request.get("/");
    expect(res.headers()["x-robots-tag"]).toBeUndefined();
    const html = await res.text();
    expect(html).toContain("Kurse tracken. Studios im Blick. Fertig.");
    expect(html).toContain('<link rel="canonical" href="https://www.class-y.de"/>');
    expect(html).toContain('property="og:image"');
    expect(html).toContain("application/ld+json");
  });

  test("robots.txt und sitemap.xml", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Sitemap: https://www.class-y.de/sitemap.xml");
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("<loc>https://www.class-y.de/impressum</loc>");
    expect(sitemap).not.toContain("/login");
  });

  test("App-Bereiche und Login sind noindex, Rechtstexte nicht", async ({ request }) => {
    for (const path of ["/login", "/overview", "/home", "/avv"]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.headers()["x-robots-tag"], path).toBe("noindex, nofollow");
    }
    const impressum = await request.get("/impressum");
    expect(impressum.headers()["x-robots-tag"]).toBeUndefined();
  });
});
