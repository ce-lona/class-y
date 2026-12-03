// Öffentliche Adresse der App: Basis für Canonical-Links, Sitemap, robots.txt und Open Graph.
export const SITE_URL = "https://www.class-y.de";

// Seiten, die Suchmaschinen indexieren dürfen. Alles andere (App-Bereiche hinter dem Login,
// Login-/Passwort-Seiten, personalisierte AVV) bekommt in proxy.ts `X-Robots-Tag: noindex`.
export const INDEXABLE_PATHS = ["/", "/impressum", "/datenschutz", "/agb", "/empfehlungsbonus"] as const;
