import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import webpush from "npm:web-push@3.6.7";
import {
  formatDateLong,
  formatDayMonth,
  formatMonth,
  type MailContent,
  oneLine,
  renderMailHtml,
  renderMailText,
} from "../_shared/mail-layout.ts";

// Verschickt Push und Mails zu Benachrichtigungen für Trainer:innen aus der Outbox
// notification_outbox (Migration 20261207130000_trainer_notifications): Vertretungen für mich,
// ausgeschriebene Vertretungen, neuer Beleg / letzter Prüftag (nur Push, Mails dazu laufen weiter
// über send-billing-notifications).
//
// AUS, bis jd es ausdrücklich einschaltet (keine automatischen Mails ohne Freigabe):
//   * Secret NOTIFICATIONS_ENABLED muss "true" sein, sonst antwortet die Function mit 503.
//   * notification_delivery.push_enabled / mail_enabled (DB) stehen auf false, dann liefert
//     get_pending_notifications nichts.
//   * Kein pg_cron-Job; Einplanen siehe Kopf der Migration.
//
// Aufruf durch notify_dispatch() mit Authorization: Bearer <NOTIFY_SECRET> (verify_jwt = false).
// Secrets: NOTIFY_SECRET, NOTIFICATIONS_ENABLED, APP_URL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT (wie course-end-push), SUPPORT_SMTP_* (wie send-billing-notifications).
// Texte bewusst ohne Beträge (wie die Beleg-Mails).
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const NOTIFY_SECRET = Deno.env.get("NOTIFY_SECRET") ?? "";
const ENABLED = Deno.env.get("NOTIFICATIONS_ENABLED") === "true";
const APP_URL = (Deno.env.get("APP_URL") ?? "https://www.class-y.de").replace(/\/+$/, "");

const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "";

const SMTP_HOST = Deno.env.get("SUPPORT_SMTP_HOST");
const SMTP_PORT = Number(Deno.env.get("SUPPORT_SMTP_PORT") ?? "465");
const SMTP_USER = Deno.env.get("SUPPORT_SMTP_USER");
const SMTP_PASS = Deno.env.get("SUPPORT_SMTP_PASS");
const SMTP_FROM = Deno.env.get("SUPPORT_SMTP_FROM") ?? SMTP_USER;
const SMTP_SECURE = (Deno.env.get("SUPPORT_SMTP_SECURE") ?? String(SMTP_PORT === 465)) !== "false";

const BATCH_SIZE = 100;
const SETTINGS_URL = `${APP_URL}/profile#notifications`;

export interface PendingNotification {
  id: string;
  channel: "push" | "mail";
  user_id: string;
  email: string;
  name: string | null;
  locale: string;
  category: "sub_direct" | "sub_open" | "doc_ready" | "review_reminder";
  event:
    | "sub_request"
    | "sub_accepted"
    | "sub_declined"
    | "sub_open_taken"
    | "sub_report"
    | "sub_report_reminder"
    | "sub_open"
    | "doc_ready"
    | "review_reminder";
  data: Record<string, string | null | undefined>;
  url: string | null;
  subscriptions: { endpoint: string; p256dh: string; auth: string }[] | null;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

/** „Do 11.12., 18:00“ */
function when(d: PendingNotification["data"]): string {
  const date = d.date ? new Date(`${d.date}T12:00:00Z`) : null;
  const day = date ? `${WEEKDAYS[date.getUTCDay()]} ${formatDayMonth(d.date!)}` : "";
  return [day, d.start ?? ""].filter(Boolean).join(", ");
}

function firstName(name: string | null): string {
  return oneLine(name).split(/\s+/)[0] ?? "";
}

/** Kurztext für Push und Betreff. */
export function buildPush(n: PendingNotification): { title: string; body: string } {
  const d = n.data;
  const course = oneLine(d.course, 60);
  const studio = oneLine(d.studio, 60);
  const person = oneLine(d.person, 60);
  const at = `${course} · ${when(d)} · ${studio}`;
  switch (n.event) {
    case "sub_open":
      return {
        title: `${d.audience === "studio" ? "Rundfrage: " : ""}Vertretung gesucht · ${course}`,
        body: `${when(d)} · ${studio}. Wer zuerst übernimmt, bekommt den Kurs.`,
      };
    case "sub_request":
      return { title: "Anfrage an dich", body: `${person} fragt: ${at}` };
    case "sub_accepted":
      return { title: "Deine Anfrage wurde angenommen", body: `${person} übernimmt ${at}` };
    case "sub_declined":
      return { title: "Deine Anfrage wurde abgelehnt", body: `${person} kann ${at} nicht übernehmen` };
    case "sub_open_taken":
      return { title: "Vertretung gefunden", body: `${person} übernimmt ${at}` };
    case "sub_report":
    case "sub_report_reminder":
      return {
        title: n.event === "sub_report" ? "Vertretung bestätigen" : "Erinnerung: Vertretung bestätigen",
        body: d.direction === "i_substituted" ? `${person} meldet: hat dich vertreten, ${at}` : `${person} meldet: du hast vertreten, ${at}`,
      };
    case "doc_ready":
      return {
        title: d.kind === "statement" ? "Neuer Tätigkeitsnachweis" : "Neue Gutschrift",
        body: `${oneLine(d.company, 60)} · ${d.month ? formatMonth(d.month) : ""}`,
      };
    case "review_reminder":
      return {
        title: "Heute letzter Prüftag",
        body: `${d.kind === "statement" ? "Tätigkeitsnachweis" : "Gutschrift"} ${d.month ? formatMonth(d.month) : ""} · ${oneLine(d.company, 60)}`,
      };
  }
}

/** Mail (nur sub_direct und sub_open). */
export function buildMail(n: PendingNotification): { subject: string; content: MailContent } {
  const d = n.data;
  const company = oneLine(d.company, 80);
  const course = oneLine(d.course, 60);
  const studio = oneLine(d.studio, 60);
  const person = oneLine(d.person, 60);
  const hello = firstName(n.name) ? `Hallo ${firstName(n.name)}, ` : "";
  const facts = {
    heading: course,
    rows: [
      { label: "Datum", value: d.date ? formatDateLong(d.date) : "" },
      { label: "Uhrzeit", value: [d.start, d.end].filter(Boolean).join("–") },
      { label: "Studio", value: studio },
      ...(person && n.event === "sub_open" ? [{ label: "Eingeteilt", value: person }] : []),
      ...(d.note ? [{ label: "Notiz", value: oneLine(d.note, 200) }] : []),
    ],
  };
  const link = `${APP_URL}${n.url ?? "/courses"}`;
  const base = {
    companyName: company,
    companyLogoUrl: null,
    footer: [
      `Diese Nachricht wurde automatisch im Auftrag von ${company} verschickt.`,
      "Welche Nachrichten du bekommst, stellst du in deinem Profil unter Benachrichtigungen ein.",
    ],
    footerLinks: [{ label: "Benachrichtigungen ändern", url: SETTINGS_URL }],
  };
  const push = buildPush(n);

  if (n.event === "sub_open") {
    return {
      subject: `Vertretung gesucht: ${course} am ${when(d)} (${studio})`,
      content: {
        ...base,
        preheader: `${company} sucht eine Vertretung.`,
        eyebrow: "Vertretung gesucht",
        title: `${hello}für diesen Kurs wird eine Vertretung gesucht`,
        paragraphs: [`${company} sucht eine Vertretung. Wer zuerst übernimmt, bekommt den Kurs.`],
        facts,
        buttons: [{ label: n.url === "/overview" ? "In class-y ansehen" : "In class-y übernehmen", url: link }],
        // Empfänger-Auswahl beim Ausschreiben (open_audience): Filter, ausgewählt oder Rundfrage.
        afterButtons:
          d.audience === "selected"
            ? "Du bekommst diese Mail, weil das Studio dich für diese Vertretung ausgewählt hat."
            : d.audience === "studio"
              ? "Du bekommst diese Mail, weil das Studio alle im Studio fragt (Rundfrage)."
              : "Du bekommst diese Mail, weil die Ausschreibung zu deinem Filter passt.",
      },
    };
  }
  if (n.event === "sub_request") {
    return {
      subject: `Anfrage: ${course} am ${when(d)} (${studio})`,
      content: {
        ...base,
        eyebrow: "Anfrage an dich",
        title: `${hello}${person} fragt, ob du vertreten kannst`,
        paragraphs: [`${person} fragt, ob du diesen Kurs übernimmst. Bitte antworte in class-y.`],
        facts,
        buttons: [{ label: "Annehmen oder ablehnen", url: link }],
      },
    };
  }
  return {
    subject: push.title,
    content: {
      ...base,
      eyebrow: "Vertretung",
      title: `${hello}${push.title.charAt(0).toLowerCase()}${push.title.slice(1)}`,
      paragraphs: [push.body],
      facts,
      buttons: [{ label: "In class-y ansehen", url: link }],
    },
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!NOTIFY_SECRET || !safeEqual(req.headers.get("Authorization") ?? "", `Bearer ${NOTIFY_SECRET}`)) {
    return json({ error: "unauthorized" }, 401);
  }
  if (!ENABLED) return json({ error: "disabled" }, 503);

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  // Letzter Prüftag: In-App + Push einreihen (einmal je Beleg).
  const { error: remindError } = await admin.rpc("enqueue_review_reminder_notifications");
  if (remindError) console.error("enqueue_review_reminder_notifications failed", remindError);

  const { data, error } = await admin.rpc("get_pending_notifications", { p_limit: BATCH_SIZE });
  if (error) {
    console.error("get_pending_notifications failed", error);
    return json({ error: "pending_failed" }, 500);
  }
  const pending = (data ?? []) as PendingNotification[];

  const pushReady = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
  if (pushReady) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  const transport =
    SMTP_HOST && SMTP_FROM
      ? nodemailer.createTransport({
          host: SMTP_HOST,
          port: SMTP_PORT,
          secure: SMTP_SECURE,
          auth: SMTP_USER && SMTP_PASS ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
        })
      : null;

  let sent = 0;
  let failed = 0;
  for (const n of pending) {
    let sendError: string | null = null;
    try {
      if (n.channel === "push") {
        if (!pushReady) throw new Error("vapid_not_configured");
        const { title, body } = buildPush(n);
        const payload = JSON.stringify({ title, body, url: n.url ?? "/courses", tag: `${n.event}:${n.data.slot_id ?? ""}:${n.data.date ?? ""}` });
        let delivered = 0;
        for (const s of n.subscriptions ?? []) {
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
              TTL: 60 * 60 * 12,
            });
            delivered++;
          } catch (err) {
            const status = (err as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) {
              await admin.rpc("remove_push_subscription", { p_endpoint: s.endpoint });
            } else {
              console.error("push failed", status);
            }
          }
        }
        if (delivered === 0 && (n.subscriptions ?? []).length > 0) throw new Error("push_not_delivered");
      } else {
        if (!transport) throw new Error("smtp_not_configured");
        const mail = buildMail(n);
        await transport.sendMail({
          from: { name: "class-y", address: SMTP_FROM! },
          to: n.email,
          subject: mail.subject,
          text: renderMailText(mail.content),
          html: renderMailHtml(mail.content, APP_URL),
        });
      }
      sent++;
    } catch (err) {
      failed++;
      sendError = err instanceof Error ? err.message : String(err);
      console.error("notification failed", n.id, sendError);
    }
    const { error: markError } = await admin.rpc("mark_notification_sent", { p_id: n.id, p_error: sendError });
    if (markError) console.error("mark_notification_sent failed", n.id, markError);
  }

  return json({ sent, failed });
});
