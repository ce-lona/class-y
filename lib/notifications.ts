import { createClient } from "@/lib/supabase/client";

/**
 * Benachrichtigungen für Trainer:innen (Stufe 1, Prototyp design/prototypes/benachrichtigungen.html).
 * In der App immer an (Glocke + Hinweis unten rechts); Push und Mail je Anlass einstellbar.
 * Abrechnungs-Mails bleiben in profiles.mail_* (lib/profiles.ts).
 */
export interface NotificationSettings {
  user_id: string;
  sub_direct_push: boolean;
  sub_direct_mail: boolean;
  sub_open_push: boolean;
  sub_open_mail: boolean;
  doc_ready_push: boolean;
  review_reminder_push: boolean;
  quiet_enabled: boolean;
  /** „HH:MM:SS“ aus der Datenbank. */
  quiet_from: string;
  quiet_to: string;
  setup_done_at: string | null;
}

export type NotificationSettingsPatch = Partial<
  Omit<NotificationSettings, "user_id" | "setup_done_at">
> & { setup_done?: boolean };

/** Zeile in „Wann kannst du?“ / „Wann kannst du nicht?“: Tage 1 = Mo … 7 = So, Zeiten „HH:MM“. */
export interface TimeRow {
  days: number[];
  from: string;
  to: string;
}

export interface OpenSubFilter {
  studio_ids: string[];
  course_type_ids: string[];
  course_type_group_ids: string[];
  availability: TimeRow[];
  blockers: TimeRow[];
  slot_ids: string[];
  only_slots: boolean;
  skip_conflicts: boolean;
  min_lead_days: number | null;
}

export const EMPTY_FILTER: OpenSubFilter = {
  studio_ids: [],
  course_type_ids: [],
  course_type_group_ids: [],
  availability: [],
  blockers: [],
  slot_ids: [],
  only_slots: false,
  skip_conflicts: true,
  min_lead_days: null,
};

export type NotificationEvent =
  | "sub_request"
  | "sub_accepted"
  | "sub_declined"
  | "sub_open_taken"
  | "sub_report"
  | "sub_report_reminder"
  | "sub_open"
  | "doc_ready"
  | "review_reminder";

/** Daten zu einer Nachricht, Texte entstehen erst in der App (DE/EN). Keine Beträge. */
export interface NotificationData {
  course?: string;
  date?: string;
  start?: string;
  end?: string;
  studio?: string;
  company?: string;
  person?: string;
  direction?: string;
  kind?: string;
  month?: string;
  review_due?: string;
  /** Ausschreibung: filter, selected, studio (Rundfrage). */
  audience?: string;
}

export interface AppNotification {
  id: string;
  company_id: string | null;
  category: "sub_direct" | "sub_open" | "doc_ready" | "review_reminder";
  event: NotificationEvent;
  ref_type: string | null;
  ref_id: string | null;
  data: NotificationData;
  url: string | null;
  read_at: string | null;
  done_at: string | null;
  created_at: string;
}

export interface FilterPreview {
  matched: number;
  total: number;
  month: string;
}

function hhmm(value: string): string {
  return value.slice(0, 5);
}

function normalizeRows(rows: unknown): TimeRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => {
    const row = r as Partial<TimeRow>;
    return { days: [...(row.days ?? [])].sort(), from: row.from ?? "", to: row.to ?? "" };
  });
}

export async function getMyNotificationSettings(): Promise<NotificationSettings> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_notification_settings");
  if (error) throw error;
  const s = data as NotificationSettings;
  return { ...s, quiet_from: hhmm(s.quiet_from), quiet_to: hhmm(s.quiet_to) };
}

/**
 * Ob Push/Mail schon verschickt werden (Schalter notification_delivery). Solange nicht, startet der
 * Einrichtungsassistent nicht von selbst und das Profil zeigt einen Hinweis.
 */
export async function getNotificationDeliveryLive(): Promise<boolean> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_notification_delivery_live");
  if (error) throw error;
  return data === true;
}

export async function saveMyNotificationSettings(patch: NotificationSettingsPatch): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("save_my_notification_settings", { p: patch });
  if (error) throw error;
}

export async function getMyOpenSubFilter(): Promise<OpenSubFilter> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_open_sub_filter");
  if (error) throw error;
  const f = data as OpenSubFilter;
  return {
    studio_ids: f.studio_ids ?? [],
    course_type_ids: f.course_type_ids ?? [],
    course_type_group_ids: f.course_type_group_ids ?? [],
    availability: normalizeRows(f.availability),
    blockers: normalizeRows(f.blockers),
    slot_ids: f.slot_ids ?? [],
    only_slots: Boolean(f.only_slots),
    skip_conflicts: f.skip_conflicts ?? true,
    min_lead_days: f.min_lead_days ?? null,
  };
}

export async function saveMyOpenSubFilter(filter: OpenSubFilter): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("save_my_open_sub_filter", { p: filter });
  if (error) throw error;
}

/** Wie oft hätte der (noch nicht gespeicherte) Filter im Vormonat benachrichtigt? */
export async function previewOpenSubFilter(filter: OpenSubFilter): Promise<FilterPreview> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("preview_open_sub_filter", { p: filter });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as FilterPreview | undefined;
  return row ?? { matched: 0, total: 0, month: "" };
}

export async function getMyNotifications(): Promise<AppNotification[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_notifications");
  if (error) throw error;
  return (data ?? []) as AppNotification[];
}

/** Gelesen markieren; ohne IDs alle. */
export async function markMyNotificationsRead(ids?: string[]): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("mark_my_notifications_read", { p_ids: ids ?? null });
  if (error) throw error;
}

/** Neue Nachrichten live (Realtime auf app_notifications, RLS: nur eigene). */
export function subscribeMyNotifications(userId: string, onInsert: (n: AppNotification) => void): () => void {
  const supabase = createClient();
  const channel = supabase
    .channel(`app-notifications-${userId}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "app_notifications", filter: `user_id=eq.${userId}` },
      (payload) => onInsert(payload.new as AppNotification)
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

/** „Kann“ und „Kann nicht“ überschneiden sich (dann gilt „Kann nicht“). */
export function timeRowsOverlap(a: TimeRow[], b: TimeRow[]): boolean {
  const min = (v: string, fallback: number) => {
    if (!v) return fallback;
    const [h, m] = v.split(":").map(Number);
    return h * 60 + m;
  };
  return a.some((x) =>
    b.some(
      (y) =>
        x.days.some((d) => y.days.includes(d)) &&
        min(x.from, 0) < min(y.to, 1440) &&
        min(y.from, 0) < min(x.to, 1440)
    )
  );
}

export function filterIsEmpty(f: OpenSubFilter): boolean {
  return (
    f.studio_ids.length === 0 &&
    f.course_type_ids.length === 0 &&
    f.course_type_group_ids.length === 0 &&
    f.availability.length === 0 &&
    f.blockers.length === 0 &&
    f.slot_ids.length === 0 &&
    !f.only_slots &&
    f.min_lead_days === null
  );
}

export function notificationErrorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "message" in error
    ? String((error as { message: unknown }).message)
    : "";
}
