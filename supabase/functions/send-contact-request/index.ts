import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

// Kontaktformular auf der Startseite (www.class-y.de/#kontakt), ohne Anmeldung (verify_jwt = false).
// Schickt die Anfrage per SMTP an CONTACT_TO (Standard info@class-y.de), Reply-To = Absender:in.
// Es wird nichts gespeichert außer gesalzenen Hashes von IP und E-Mail für das Rate-Limit
// (contact_request_allowed, Einträge höchstens 24 Stunden). Keine Kopie an die Absender:in,
// damit das Formular nicht zum Mailversand an fremde Adressen missbraucht werden kann.
//
// Spamschutz ohne Drittanbieter: Honeypot-Feld `website`, Mindest-Ausfüllzeit (elapsed_ms) und
// Rate-Limit. Bots bekommen bei Honeypot/zu schnell trotzdem „ok“, damit sie nichts lernen.
//
// SMTP über dieselben Secrets wie send-support-message: SUPPORT_SMTP_HOST, _PORT (Standard 465),
// _USER, _PASS, _FROM, _SECURE. Optional CONTACT_TO und CONTACT_HASH_SALT (sonst Service-Key).
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const SMTP_HOST = Deno.env.get("SUPPORT_SMTP_HOST");
const SMTP_PORT = Number(Deno.env.get("SUPPORT_SMTP_PORT") ?? "465");
const SMTP_USER = Deno.env.get("SUPPORT_SMTP_USER");
const SMTP_PASS = Deno.env.get("SUPPORT_SMTP_PASS");
const SMTP_FROM = Deno.env.get("SUPPORT_SMTP_FROM") ?? SMTP_USER;
const SMTP_SECURE = (Deno.env.get("SUPPORT_SMTP_SECURE") ?? String(SMTP_PORT === 465)) !== "false";
const CONTACT_TO = Deno.env.get("CONTACT_TO") ?? "info@class-y.de";
const HASH_SALT = Deno.env.get("CONTACT_HASH_SALT") ?? SUPABASE_SERVICE_ROLE_KEY;

/** Wer schneller als 3 Sekunden absendet, ist kein Mensch. */
const MIN_ELAPSED_MS = 3000;
const LIMITS = { name: 120, company: 160, email: 200, phone: 40, preferred: 200, message: 4000 };
const STUDIO_COUNTS = ["1", "2-3", "4-9", "10+"];
const TOPICS: Record<string, string> = { demo: "Demo-Termin", question: "Allgemeine Frage" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Aufruf nur von der eigenen Website (und lokal). Andere Origins bekommen keinen CORS-Header.
const ALLOWED_ORIGINS = [
  "https://www.class-y.de",
  "https://class-y.de",
  ...(Deno.env.get("CONTACT_ALLOWED_ORIGINS") ?? "").split(",").map((o) => o.trim()).filter(Boolean),
];

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed =
    origin && (ALLOWED_ORIGINS.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin));
  return {
    ...(allowed ? { "Access-Control-Allow-Origin": origin! } : {}),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function oneLine(value: unknown, max: number): string {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

function multiLine(value: unknown, max: number): string {
  return String(value ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${HASH_SALT}:${value}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") ?? "";
  return forwarded.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("Origin"));
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "invalid_input" }, 400);

  // Honeypot oder zu schnell: still „ok“ antworten, nichts senden.
  const elapsed = Number(body.elapsed_ms);
  if (oneLine(body.website, 200) !== "" || !Number.isFinite(elapsed) || elapsed < MIN_ELAPSED_MS) {
    return json({ ok: true });
  }

  const topic = String(body.topic ?? "");
  const name = oneLine(body.name, LIMITS.name);
  const company = oneLine(body.company, LIMITS.company);
  const email = oneLine(body.email, LIMITS.email).toLowerCase();
  const phone = oneLine(body.phone, LIMITS.phone);
  const studios = String(body.studios ?? "");
  const preferred = oneLine(body.preferred_time, LIMITS.preferred);
  const message = multiLine(body.message, LIMITS.message);
  const locale = body.locale === "en" ? "en" : "de";

  if (!(topic in TOPICS) || !name || !EMAIL_RE.test(email)) return json({ error: "invalid_input" }, 400);
  if (topic === "question" && !message) return json({ error: "invalid_input" }, 400);
  if (studios && !STUDIO_COUNTS.includes(studios)) return json({ error: "invalid_input" }, 400);

  if (!SMTP_HOST || !SMTP_FROM) {
    console.error("contact request: SMTP not configured");
    return json({ error: "not_configured" }, 503);
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const allowed = await admin.rpc("contact_request_allowed", {
    p_ip_hash: await sha256(`ip:${clientIp(req)}`),
    p_email_hash: await sha256(`mail:${email}`),
  });
  if (allowed.error) {
    console.error("contact request: rate limit check failed", allowed.error.message);
    return json({ error: "generic" }, 500);
  }
  if (allowed.data !== true) return json({ error: "rate_limited" }, 429);

  const lines = [
    `Anliegen: ${TOPICS[topic]}`,
    `Name: ${name}`,
    `Studio / Firma: ${company || "–"}`,
    `E-Mail: ${email}`,
    `Telefon: ${phone || "–"}`,
  ];
  if (topic === "demo") {
    lines.push(`Anzahl Studios: ${studios || "–"}`, `Wunschtermin: ${preferred || "–"}`);
  }
  lines.push(
    "",
    message || "(keine Nachricht)",
    "",
    "—",
    `Sprache der Seite: ${locale === "en" ? "Englisch" : "Deutsch"}`,
    `Gesendet: ${new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" })}`,
    "Über das Kontaktformular auf www.class-y.de. Antworten gehen direkt an die Absender:in.",
  );

  try {
    const transport = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: SMTP_USER && SMTP_PASS ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    });
    await transport.sendMail({
      from: { name: "class-y Kontaktformular", address: SMTP_FROM },
      to: CONTACT_TO,
      replyTo: { name, address: email },
      subject: `[class-y Kontakt] ${TOPICS[topic]} von ${name}${company ? ` (${company})` : ""}`,
      text: lines.join("\n"),
    });
    return json({ ok: true });
  } catch (err) {
    console.error("contact request mail failed", err);
    return json({ error: "send_failed" }, 502);
  }
});
