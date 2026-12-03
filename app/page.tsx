import type { Metadata } from "next";
import { cookies } from "next/headers";
import { HomePage } from "@/components/landing/home-page";
import { SITE_URL } from "@/constants/site";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// Supabase (@supabase/ssr) speichert die Sitzung als Cookie `sb-<ref>-auth-token` (ggf. in .0/.1 geteilt).
const AUTH_COOKIE = /^sb-.+-auth-token(\.\d+)?$/;

// Strukturierte Daten für Suchmaschinen: Anbieterin (Impressum) und Website.
const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "class-y",
      url: SITE_URL,
      logo: `${SITE_URL}/icons/icon-512.png`,
      email: "info@class-y.de",
      address: {
        "@type": "PostalAddress",
        addressLocality: "Berlin",
        addressCountry: "DE",
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "class-y",
      inLanguage: "de-DE",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      name: "class-y",
      url: SITE_URL,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web, iOS, Android (PWA)",
      description:
        "Kurstracking, Monitoring und Gutschriften für Gyms, Studios und ihre Trainer:innen.",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

export default async function Home() {
  const hasAuthCookie = (await cookies()).getAll().some((c) => AUTH_COOKIE.test(c.name));
  return (
    <>
      <script
        type="application/ld+json"
        // JSON.stringify + "<"-Escape, damit kein </script> aus Daten das Tag beendet.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <HomePage hasAuthCookie={hasAuthCookie} />
    </>
  );
}
