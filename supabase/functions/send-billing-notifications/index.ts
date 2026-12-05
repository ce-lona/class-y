import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import {
  formatDateLong,
  formatDayMonth,
  formatMonth,
  formatPeriod,
  type MailContent,
  oneLine,
  renderMailHtml,
  renderMailText,
} from "../_shared/mail-layout.ts";

// Verschickt die E-Mail-Benachrichtigungen zu Gutschriften und Tätigkeitsnachweisen aus der
// Outbox billing_notifications (Migration 20261128120000_billing_notifications).
// Aufruf alle 10 Minuten durch pg_cron (billing_notify_dispatch) mit
//   Authorization: Bearer <BILLING_NOTIFY_SECRET>
// Kein Nutzer-JWT (verify_jwt = false), daher prüft die Function das Secret selbst.
//
// Secrets:
//   BILLING_NOTIFY_SECRET  gemeinsames Secret mit dem Vault-Secret billing_notify_secret
//   APP_URL                Adresse der App für die Links in den Mails
//   SUPPORT_SMTP_*         derselbe SMTP-Zugang wie für send-support-message
// Abbestellen: Beleg-Mails und Erinnerung persönlich im Profil (seit 20261206121000 kein Firmen-
// Schalter mehr für Beleg-Mails), Erinnerung/Korrekturwünsche zusätzlich Company-weit; das prüft
// schon die Datenbank beim Einreihen bzw. Abholen.
// Ohne SMTP-Secrets bleiben die Mails in der Outbox liegen (höchstens 7 Tage).
// Layout: ../_shared/mail-layout.ts (class-y-Logo, Logo der Firma, Petrol).
// Die Mails nennen Nummer, Leistungszeitraum, Anzahl Kurse und Frist, aber bewusst keine Beträge,
// IBAN- oder Steuerdaten (Datenschutz, Entscheidung jd 01.12.2026).
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const NOTIFY_SECRET = Deno.env.get("BILLING_NOTIFY_SECRET") ?? "";
const APP_URL = (Deno.env.get("APP_URL") ?? "https://www.class-y.de").replace(/\/+$/, "");

const SMTP_HOST = Deno.env.get("SUPPORT_SMTP_HOST");
const SMTP_PORT = Number(Deno.env.get("SUPPORT_SMTP_PORT") ?? "465");
const SMTP_USER = Deno.env.get("SUPPORT_SMTP_USER");
const SMTP_PASS = Deno.env.get("SUPPORT_SMTP_PASS");
const SMTP_FROM = Deno.env.get("SUPPORT_SMTP_FROM") ?? SMTP_USER;
const SMTP_SECURE = (Deno.env.get("SUPPORT_SMTP_SECURE") ?? String(SMTP_PORT === 465)) !== "false";

const BATCH_SIZE = 50;
const PROFILE_URL = `${APP_URL}/profile#mail-preferences`;
/** Signierte Logo-Links in Mails halten ein Jahr (Postfächer laden Bilder auch später nach). */
const LOGO_URL_SECONDS = 60 * 60 * 24 * 365;

interface PendingNotification {
  id: string;
  kind: "document_ready" | "review_reminder" | "correction_request" | "correction_rejected";
  recipient_email: string;
  recipient_name: string | null;
  company_name: string;
  document_kind: "credit_note" | "cancellation" | "statement";
  document_number: string | null;
  document_version: number;
  replaces_number: string | null;
  month: string;
  review_due: string | null;
  comment_kind: "correction_request" | "comment" | null;
  comment_body: string | null;
  comment_author_name: string | null;
  trainer_name: string | null;
  /** Nur correction_rejected: optionaler Kommentar der Firma. */
  message: string | null;
  document_id: string;
  period_from: string | null;
  period_to: string | null;
  course_count: number | null;
  studio_count: number | null;
  company_logo_path: string | null;
  company_address: string | null;
  /** Nur correction_request: Punkte des Korrekturwunschs als Text („Kurs fehlt: Do 19.11. · …“). */
  correction_points: string[] | null;
}

interface Mail {
  subject: string;
  content: MailContent;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

function firstName(name: string | null): string {
  return oneLine(name).split(/\s+/)[0] ?? "";
}

function hello(name: string | null): string {
  const first = firstName(name);
  return first ? `Hallo ${first}, ` : "";
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function courseFacts(n: PendingNotification) {
  const rows = [];
  if (n.document_number) {
    rows.push({ label: n.document_kind === "statement" ? "Nachweis-Nr." : "Gutschrift-Nr.", value: oneLine(n.document_number, 40) });
  }
  rows.push({ label: "Leistungszeitraum", value: formatPeriod(n.period_from, n.period_to) });
  if (n.course_count != null) {
    const courses = `${n.course_count} ${n.course_count === 1 ? "Kurs" : "Kurse"}`;
    const studios = (n.studio_count ?? 0) > 1 ? ` · ${n.studio_count} Studios` : "";
    rows.push({ label: "Kurse", value: courses + studios });
  }
  return rows;
}

function footer(n: PendingNotification): string[] {
  const company = oneLine(n.company_name);
  const address = oneLine(n.company_address, 160);
  const lines = [`Diese Nachricht wurde automatisch im Auftrag von ${company}${address ? `, ${address}` : ""} verschickt.`];
  // Beleg-Mails und Erinnerung lassen sich im Profil abschalten (Antworten auf Korrekturwünsche nicht).
  if (n.kind === "document_ready" || n.kind === "review_reminder") {
    lines.unshift("Diese Mail kannst du in deinem Profil unter Benachrichtigungen abschalten.");
  }
  return lines;
}

const trainerFooterLinks = [
  { label: "Benachrichtigungen im Profil ändern", url: PROFILE_URL },
];

export function buildMail(n: PendingNotification, companyLogoUrl: string | null): Mail {
  const company = oneLine(n.company_name);
  const month = formatMonth(n.month);
  const number = oneLine(n.document_number, 40);
  const billingUrl = `${APP_URL}/courses/billing`;
  const pdfUrl = `${APP_URL}/courses/billing?pdf=${encodeURIComponent(n.document_id)}`;
  const base = {
    companyName: company,
    companyLogoUrl,
    footer: footer(n),
    footerLinks: trainerFooterLinks,
  };
  // Variante A: Nach der Prüffrist wird ausgezahlt, Schweigen gilt nicht als Zustimmung.
  const deadline = (pronoun: "sie" | "ihn") =>
    `Bitte prüfe ${pronoun} bis ${n.review_due ? formatDateLong(n.review_due) : ""}.`;

  if (n.kind === "document_ready" && n.document_kind === "statement") {
    const version = n.document_version > 1 ? ` (Version ${n.document_version})` : "";
    return {
      subject: n.review_due
        ? `Tätigkeitsnachweis ${month}${version} – bitte bis ${formatDayMonth(n.review_due)} prüfen`
        : `Neuer Tätigkeitsnachweis für ${month}${version}`,
      content: {
        ...base,
        preheader: `${company} hat deinen Tätigkeitsnachweis für ${month} bereitgestellt.`,
        eyebrow: "Neuer Tätigkeitsnachweis",
        title: `${hello(n.recipient_name)}dein Tätigkeitsnachweis für ${month} ist da`,
        paragraphs: [
          `${company} hat deinen Tätigkeitsnachweis für ${month}${version} bereitgestellt. Schau ihn dir bitte an und melde dich, wenn etwas nicht stimmt.`,
        ],
        facts: { heading: "Dein Nachweis", rows: courseFacts(n) },
        notice: n.review_due
          ? {
              strong: deadline("ihn"),
              text: "Danach geht er an die Lohnabrechnung. Fehlende Kurse kommen auch später noch auf den nächsten Nachweis.",
            }
          : null,
        buttons: [
          { label: "Nachweis prüfen", url: billingUrl },
          { label: "PDF ansehen", url: pdfUrl, primary: false },
        ],
        afterButtons: `Stimmt etwas nicht? Öffne den Nachweis und tippe auf „Korrektur anfordern“. ${company} bekommt deine Nachricht direkt.`,
      },
    };
  }

  if (n.kind === "document_ready") {
    const replaces = n.replaces_number ? ` Sie ersetzt die Gutschrift Nr. ${oneLine(n.replaces_number, 40)}.` : "";
    const rows = courseFacts(n);
    return {
      subject: n.review_due
        ? `Gutschrift ${month} – bitte bis ${formatDayMonth(n.review_due)} prüfen`
        : `Neue Gutschrift für ${month}`,
      content: {
        ...base,
        preheader: `${company} hat dir die Gutschrift für ${month} ausgestellt.`,
        eyebrow: "Neue Gutschrift",
        title: `${hello(n.recipient_name)}deine Gutschrift für ${month} ist da`,
        paragraphs: [
          `${company} hat dir die Gutschrift für deine Kurse im ${month} ausgestellt.${replaces} Schau sie dir bitte an und gib sie frei oder melde dich, wenn etwas nicht stimmt.`,
        ],
        facts: { heading: "Deine Gutschrift", rows },
        notice: n.review_due
          ? { strong: deadline("sie"), text: "Danach wird sie ausgezahlt. Fehler kannst du auch später noch melden." }
          : null,
        buttons: [
          { label: "Gutschrift prüfen", url: billingUrl },
          { label: "PDF ansehen", url: pdfUrl, primary: false },
        ],
        afterButtons: `Stimmt etwas nicht, zum Beispiel ein fehlender Kurs? Öffne die Gutschrift und tippe auf „Korrektur anfordern“. ${company} bekommt deine Nachricht direkt.`,
      },
    };
  }

  if (n.kind === "review_reminder") {
    const isStatement = n.document_kind === "statement";
    const what = isStatement ? `deinen Tätigkeitsnachweis für ${month}` : `deine Gutschrift für ${month}`;
    const rows = courseFacts(n);
    return {
      subject: isStatement
        ? `Erinnerung: Tätigkeitsnachweis ${month} heute zuletzt prüfen`
        : `Erinnerung: Gutschrift ${number} heute zuletzt prüfen`,
      content: {
        ...base,
        preheader: `Heute endet die Prüffrist für ${what}.`,
        eyebrow: "Erinnerung",
        title: `${hello(n.recipient_name)}heute endet deine Prüffrist`,
        paragraphs: [
          `Heute ist der letzte Tag, um ${what} von ${company} zu prüfen. ${
            isStatement
              ? "Ab morgen geht er an die Lohnabrechnung. Fehlende Kurse kommen auch später noch auf den nächsten Nachweis."
              : "Ab morgen wird sie ausgezahlt. Fehler kannst du auch später noch melden."
          }`,
        ],
        facts: { heading: isStatement ? "Dein Nachweis" : "Deine Gutschrift", rows },
        notice: { strong: "Stimmt etwas nicht?", text: "Fordere bitte heute noch eine Korrektur an." },
        buttons: [
          { label: isStatement ? "Nachweis prüfen" : "Gutschrift prüfen", url: billingUrl },
          { label: "PDF ansehen", url: pdfUrl, primary: false },
        ],
      },
    };
  }

  if (n.kind === "correction_rejected") {
    const message = String(n.message ?? "").trim().slice(0, 2000);
    const isStatement = n.document_kind === "statement";
    const what = isStatement ? `deinem Tätigkeitsnachweis für ${month}` : `deiner Gutschrift Nr. ${number} (${month})`;
    return {
      subject: isStatement
        ? `Korrekturwunsch zum Tätigkeitsnachweis ${month} abgelehnt`
        : `Korrekturwunsch zu Gutschrift ${number} abgelehnt`,
      content: {
        ...base,
        eyebrow: "Korrekturwunsch",
        title: `${hello(n.recipient_name)}dein Korrekturwunsch wurde nicht übernommen`,
        paragraphs: [
          `${company} hat deinen Korrekturwunsch zu ${what} geprüft und nicht übernommen. Der Beleg bleibt unverändert und ist freigegeben.`,
          ...(message ? [`Kommentar von ${company}:`] : []),
        ],
        quote: message || null,
        buttons: [
          { label: "Zu deinen Belegen", url: billingUrl },
          { label: "PDF ansehen", url: pdfUrl, primary: false },
        ],
      },
    };
  }

  // correction_request → Admins/Koordination der Firma
  const author = oneLine(n.comment_author_name || n.trainer_name) || "Eine Person";
  const trainer = oneLine(n.trainer_name);
  const quote = String(n.comment_body ?? "").trim().slice(0, 2000);
  const points = (n.correction_points ?? []).filter(Boolean).slice(0, 30);
  const isStatement = n.document_kind === "statement";
  const about = isStatement
    ? `zum Tätigkeitsnachweis für ${month}${trainer && trainer !== author ? ` von ${trainer}` : ""}`
    : `zur Gutschrift Nr. ${number} (${month}${trainer && trainer !== author ? `, ${trainer}` : ""})`;
  return {
    subject: isStatement
      ? `Korrekturwunsch von ${author} zum Tätigkeitsnachweis ${month}`
      : `Korrekturwunsch von ${author} zu Gutschrift ${number}`,
    content: {
      ...base,
      eyebrow: "Korrekturwunsch",
      title: `${capitalize(author)} bittet um eine Korrektur`,
      paragraphs: [
        points.length > 0
          ? `${author} hat ${about} eine Korrektur angefordert. ${points.length === 1 ? "Der Punkt lässt" : "Die Punkte lassen"} sich unter „Vorschläge prüfen“ direkt übernehmen.`
          : `${author} hat ${about} eine Korrektur angefordert:`,
      ],
      quote: quote || null,
      facts:
        points.length > 0
          ? {
              heading: points.length === 1 ? "1 Punkt" : `${points.length} Punkte`,
              rows: points.map((p) => {
                const at = p.indexOf(": ");
                return at > 0
                  ? { label: oneLine(p.slice(0, at)), value: oneLine(p.slice(at + 2), 300) }
                  : { label: "Punkt", value: oneLine(p, 300) };
              }),
            }
          : null,
      buttons: [{ label: points.length > 0 ? "Vorschläge prüfen" : "Zur Abrechnung", url: `${APP_URL}/billing` }],
      footerLinks: [],
    },
  };
}

async function logoUrls(admin: SupabaseClient, pending: PendingNotification[]): Promise<Map<string, string>> {
  const paths = [...new Set(pending.map((n) => n.company_logo_path).filter((p): p is string => !!p))];
  const result = new Map<string, string>();
  if (paths.length === 0) return result;
  const { data, error } = await admin.storage.from("company-logos").createSignedUrls(paths, LOGO_URL_SECONDS);
  if (error) {
    console.error("company logo urls failed", error);
    return result;
  }
  for (const row of data ?? []) {
    if (row.path && row.signedUrl) result.set(row.path, row.signedUrl);
  }
  return result;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }
  if (!NOTIFY_SECRET || !safeEqual(req.headers.get("Authorization") ?? "", `Bearer ${NOTIFY_SECRET}`)) {
    return json({ error: "unauthorized" }, 401);
  }

  if (!SMTP_HOST || !SMTP_FROM) {
    // Ohne SMTP nichts abholen: die Mails bleiben ausstehend.
    return json({ configured: false, sent: 0, failed: 0 });
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const { data, error } = await admin.rpc("billing_pending_notifications", { p_limit: BATCH_SIZE });
  if (error) {
    console.error("billing_pending_notifications failed", error);
    return json({ error: "pending_failed" }, 500);
  }
  const pending = (data ?? []) as PendingNotification[];
  if (pending.length === 0) {
    return json({ configured: true, sent: 0, failed: 0 });
  }

  const logos = await logoUrls(admin, pending);
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: SMTP_USER && SMTP_PASS ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });

  let sent = 0;
  let failed = 0;
  for (const n of pending) {
    let sendError: string | null = null;
    try {
      const mail = buildMail(n, n.company_logo_path ? logos.get(n.company_logo_path) ?? null : null);
      await transport.sendMail({
        from: { name: "class-y", address: SMTP_FROM },
        to: n.recipient_email,
        subject: mail.subject,
        text: renderMailText(mail.content),
        html: renderMailHtml(mail.content, APP_URL),
      });
      sent++;
    } catch (err) {
      failed++;
      sendError = err instanceof Error ? err.message : String(err);
      console.error("billing notification failed", n.id, sendError);
    }
    const { error: markError } = await admin.rpc("mark_billing_notification", {
      p_id: n.id,
      p_error: sendError,
    });
    if (markError) console.error("mark_billing_notification failed", n.id, markError);
  }

  return json({ configured: true, sent, failed });
});
