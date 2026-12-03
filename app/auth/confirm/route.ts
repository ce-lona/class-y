import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";

const OTP_TYPES: EmailOtpType[] = ["invite", "recovery", "email", "email_change", "signup", "magiclink"];

// Nur relative Pfade innerhalb der App zulassen (kein "//host" o. Ä.).
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

/**
 * Öffentliche Adresse der Anfrage. Hinter Caddy (Hetzner, Docker) sieht der Next-Server nur
 * HOSTNAME=0.0.0.0:3000; request.nextUrl hätte Weiterleitungen sonst auf https://0.0.0.0:3000
 * geschickt („Website nicht erreichbar“). Caddy reicht den echten Host durch und setzt
 * X-Forwarded-Proto.
 */
function publicUrl(request: NextRequest, pathname: string, search = ""): URL {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? request.nextUrl.protocol.replace(/:$/, "");
  const url = new URL(`${proto}://${host}`);
  url.pathname = pathname;
  url.search = search;
  return url;
}

/**
 * GET löst den Einmal-Link NICHT ein. Mail-Programme, Link-Vorschauen und Virenscanner rufen Links
 * oft schon vorab auf und würden den Token sonst verbrauchen („Link ungültig oder abgelaufen“).
 * Stattdessen geht es auf die Zwischenseite /auth/accept (gleicher Host, Parameter bleiben erhalten);
 * erst deren Button schickt den POST unten.
 */
export function GET(request: NextRequest) {
  return NextResponse.redirect(publicUrl(request, "/auth/accept", request.nextUrl.search));
}

/**
 * POST von /auth/accept: Token einlösen. Die Weiterleitung ist relativ zum aufgerufenen Host, das
 * Session-Cookie landet also auf derselben Host-Variante (z. B. www.class-y.de), auf der danach
 * /reset-password läuft.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" && value !== "" ? value : null;
  };
  const code = field("code");
  const tokenHash = field("token_hash");
  const type = field("type") as EmailOtpType | null;

  const redirectTo = publicUrl(request, safeNext(field("next")));

  // Session-Cookies ausdrücklich auf die Redirect-Antwort schreiben (nicht nur über next/headers),
  // ohne domain-Option -> Host-Cookie genau für den aufgerufenen Host.
  const pendingCookies: { name: string; value: string; options: Record<string, unknown> }[] = [];
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { flowType: "pkce" },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          pendingCookies.push(...cookiesToSet);
        },
      },
    },
  );
  const finish = (url: URL) => {
    const response = NextResponse.redirect(url, 303);
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, options);
    }
    return response;
  };

  // PKCE-Flow: vom Browser ausgelöst (z. B. "Passwort vergessen").
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return finish(redirectTo);
    }
  }

  // token_hash-Flow: serverseitig ausgelöste Einladungen bzw. Reset-Mails (supabase/templates/*.html).
  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      return finish(redirectTo);
    }
  }

  // Token schon verbraucht, aber der Browser ist bereits angemeldet: typisch für einen Doppelklick auf
  // den Button (der erste POST meldet an, der zweite scheitert und würde sonst mit „Link ungültig“
  // gewinnen). Dann einfach weiter zum Ziel, z. B. /reset-password zum Festlegen des Passworts.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    return finish(redirectTo);
  }

  redirectTo.pathname = "/auth/error";
  return finish(redirectTo);
}
