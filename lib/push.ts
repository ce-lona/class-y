import { createClient } from "@/lib/supabase/client";

/** Öffentlicher VAPID-Schlüssel; ohne Wert ist Push in dieser Umgebung nicht eingerichtet. */
export const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    VAPID_PUBLIC_KEY !== ""
  );
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Ist dieses Gerät abonniert? */
export async function getDeviceSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

/** Dieses Gerät für Push nach Kursende anmelden (fragt die Erlaubnis im Browser ab). */
export async function subscribeDevice(): Promise<void> {
  if (!isPushSupported()) throw new Error("push_not_supported");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("push_permission_denied");
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    }));
  const json = subscription.toJSON();
  const supabase = createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys?.p256dh,
    p_auth: json.keys?.auth,
    p_user_agent: navigator.userAgent,
  });
  if (error) throw error;
}

/** Dieses Gerät abmelden (Abo im Browser und in der Datenbank löschen). */
export async function unsubscribeDevice(): Promise<void> {
  const subscription = await getDeviceSubscription();
  if (!subscription) return;
  const supabase = createClient();
  await supabase.from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
  await subscription.unsubscribe();
}

export async function setPushCourseEnd(enabled: boolean): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_push_course_end", { p_enabled: enabled });
  if (error) throw error;
}
