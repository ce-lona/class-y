import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { INDEXABLE_PATHS } from "@/constants/site";

// Metadaten-Routen (robots.txt, sitemap.xml, Open-Graph-Bild, Manifest) bleiben ohne noindex.
const OPEN_FILES = /^\/(robots\.txt|sitemap\.xml|manifest\.webmanifest|opengraph-image.*)$/;

export async function proxy(request: NextRequest) {
  const response = await updateSession(request);
  // Nur Startseite und Rechtstexte gehören in Suchmaschinen; App-Bereiche, Login und die
  // personalisierte AVV nicht. Als Header, weil viele App-Seiten Client-Komponenten ohne Metadaten sind.
  const path = request.nextUrl.pathname;
  if (!(INDEXABLE_PATHS as readonly string[]).includes(path) && !OPEN_FILES.test(path)) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: ["/((?!api/health|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)"],
};
