import type { MetadataRoute } from "next";
import { SITE_URL } from "@/constants/site";

// App-Bereiche bleiben crawlbar, damit Suchmaschinen ihr `X-Robots-Tag: noindex` (proxy.ts) sehen;
// ein Disallow würde das verhindern. Nur API und Auth-Callbacks sind gesperrt.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
