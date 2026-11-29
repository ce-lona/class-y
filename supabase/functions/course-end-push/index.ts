import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

// Push nach Kursende (Migration 20261129130000_course_end_push).
// Aufruf alle 5 Minuten durch pg_cron (course_push_dispatch) mit
//   Authorization: Bearer <COURSE_PUSH_SECRET>
// Kein Nutzer-JWT (verify_jwt = false), daher prüft die Function das Secret selbst.
//
// Secrets (von Jennifer zu setzen, nichts davon steht im Repo):
//   COURSE_PUSH_SECRET  gemeinsames Secret mit dem Vault-Secret course_push_secret
//   VAPID_PUBLIC_KEY    öffentlicher VAPID-Schlüssel (derselbe wie NEXT_PUBLIC_VAPID_PUBLIC_KEY)
//   VAPID_PRIVATE_KEY   privater VAPID-Schlüssel
//   VAPID_SUBJECT       Kontakt, z. B. mailto:support@class-y.de
// Ohne VAPID-Secrets antwortet die Function mit 503 und verschickt nichts.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUSH_SECRET = Deno.env.get("COURSE_PUSH_SECRET") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "";

interface DuePush {
  course_plan_slot_id: string;
  date: string;
  trainer_id: string;
  course_type_name: string;
  studio_name: string;
  start_time: string;
  end_time: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!PUSH_SECRET || !timingSafeEqual(token, PUSH_SECRET)) return json({ error: "unauthorized" }, 401);
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    return json({ error: "vapid_not_configured" }, 503);
  }

  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const { data, error } = await supabase.rpc("get_due_course_pushes");
  if (error) return json({ error: error.message }, 500);
  const due = (data ?? []) as DuePush[];

  let sent = 0;
  const marked = new Set<string>();
  for (const push of due) {
    const time = push.start_time.slice(0, 5);
    const payload = JSON.stringify({
      title: "Kurs gegeben?",
      body: `${push.course_type_name} · ${push.studio_name} · ${time} Uhr`,
      slotId: push.course_plan_slot_id,
      date: push.date,
      // Die Aktionen öffnen /courses/confirm, dort wird mit der Sitzung der Person erfasst.
      url: `/courses/confirm?slot=${push.course_plan_slot_id}&date=${push.date}`,
    });
    try {
      await webpush.sendNotification(
        { endpoint: push.endpoint, keys: { p256dh: push.p256dh, auth: push.auth } },
        payload,
        { TTL: 60 * 60 * 6 },
      );
      sent++;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await supabase.rpc("remove_push_subscription", { p_endpoint: push.endpoint });
      } else {
        console.error("push failed", status);
      }
    }
    // Pro Kurs und Person nur einmal erinnern, auch bei mehreren Geräten.
    const key = `${push.course_plan_slot_id}|${push.date}|${push.trainer_id}`;
    if (!marked.has(key)) {
      marked.add(key);
      await supabase.rpc("mark_course_push_sent", {
        p_slot_id: push.course_plan_slot_id,
        p_date: push.date,
        p_trainer_id: push.trainer_id,
      });
    }
  }

  return json({ due: due.length, sent });
});
