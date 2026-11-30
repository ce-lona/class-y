import { createClient } from "@/lib/supabase/client";
import type { HelpRole } from "@/hooks/useWorkspace";

export type SupportTopic = "question" | "problem" | "idea" | "other";
export type SupportMailStatus = "pending" | "sent" | "failed" | "not_configured";

export const SUPPORT_ATTACHMENT_MAX_BYTES = 3 * 1024 * 1024;
export const SUPPORT_ATTACHMENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/heic",
];
export const SUPPORT_MESSAGE_MAX_LENGTH = 5000;

export interface SendSupportMessageInput {
  topic: SupportTopic;
  message: string;
  role: HelpRole;
  includeTechInfo: boolean;
  attachment: File | null;
}

async function fileToBase64(file: File): Promise<string> {
  const buffer = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < buffer.length; i += 0x8000) {
    binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function functionError(error: unknown): Promise<Error> {
  if (error && typeof error === "object" && "context" in error && error.context instanceof Response) {
    const body = await error.context.json().catch(() => null);
    return new Error(body?.error ?? "generic");
  }
  return error instanceof Error ? error : new Error("generic");
}

export async function sendSupportMessage(
  input: SendSupportMessageInput,
): Promise<{ id: string; delivered: boolean }> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke("send-support-message", {
    body: {
      topic: input.topic,
      message: input.message,
      role: input.role,
      context: input.includeTechInfo
        ? { page: window.location.pathname, userAgent: navigator.userAgent }
        : null,
      attachment: input.attachment
        ? {
            name: input.attachment.name,
            type: input.attachment.type,
            base64: await fileToBase64(input.attachment),
          }
        : null,
    },
  });
  if (error) throw await functionError(error);
  return { id: data.id, delivered: data.delivered };
}

export async function getSupportRecipients(): Promise<string[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("support_recipients")
    .select("email")
    .order("created_at");
  if (error) throw error;
  return (data ?? []).map((r) => r.email as string);
}

export async function addSupportRecipient(email: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("add_support_recipient", { p_email: email });
  if (error) throw error;
}

export async function removeSupportRecipient(email: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("remove_support_recipient", { p_email: email });
  if (error) throw error;
}

export interface SupportMessage {
  id: string;
  topic: SupportTopic;
  message: string;
  role: HelpRole;
  attachment_name: string | null;
  mail_status: SupportMailStatus;
  created_at: string;
  answered_at: string | null;
  sender_email: string | null;
  sender_name: string | null;
  /** Wer als beantwortet markiert hat (Name oder E-Mail). */
  answered_by_name: string | null;
  /** Erste Firma der Absender:in (Admin, Kurskoordination oder aktive Vereinbarung), nach Name. */
  company_id: string | null;
  company_name: string | null;
  company_count: number;
  note_count: number;
}

/** Interne Notiz eines Plattform-Admins zu einer Support-Nachricht. */
export interface SupportNote {
  id: string;
  body: string;
  created_at: string;
  author_id: string | null;
  author_name: string | null;
}

export type SupportInboxState = "open" | "answered" | "all";
export type SupportInboxFilter = "all" | "undelivered" | SupportTopic;

export interface SupportInboxQuery {
  state: SupportInboxState;
  filter: SupportInboxFilter;
  search: string;
}

export interface SupportInboxCounts {
  open: number;
  answered: number;
  all: number;
  undelivered: number;
  question: number;
  problem: number;
  idea: number;
  other: number;
  /** Offene Nachrichten, die nicht per E-Mail zugestellt wurden (ohne Suche). */
  undelivered_open: number;
}

export const SUPPORT_INBOX_PAGE_SIZE = 20;

export function isUndelivered(status: SupportMailStatus): boolean {
  return status === "failed" || status === "not_configured";
}

/** Eine Seite des Posteingangs (RLS + Funktion: nur Plattform-Admins). */
export async function getSupportInboxPage(
  query: SupportInboxQuery,
  offset: number,
): Promise<SupportMessage[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("support_inbox", {
    p_state: query.state,
    p_filter: query.filter,
    p_search: query.search.trim() || null,
    p_limit: SUPPORT_INBOX_PAGE_SIZE,
    p_offset: offset,
  });
  if (error) throw error;
  return (data ?? []) as SupportMessage[];
}

/**
 * Alle Nachrichten (offen und beantwortet) für die Support-Liste; Filter, Suche und Zähler laufen
 * im Client. Lädt seitenweise mit der größten erlaubten Seite (100), bis nichts mehr kommt.
 */
export async function getAllSupportMessages(): Promise<SupportMessage[]> {
  const supabase = createClient();
  const pageSize = 100;
  const all: SupportMessage[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.rpc("support_inbox", {
      p_state: "all",
      p_filter: "all",
      p_search: null,
      p_limit: pageSize,
      p_offset: offset,
    });
    if (error) throw error;
    const page = (data ?? []) as SupportMessage[];
    all.push(...page);
    if (page.length < pageSize) return all;
  }
}

export async function getSupportInboxCounts(
  query: Pick<SupportInboxQuery, "state" | "search">,
): Promise<SupportInboxCounts> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("support_inbox_counts", {
    p_state: query.state,
    p_search: query.search.trim() || null,
  });
  if (error) throw error;
  return data as SupportInboxCounts;
}

export async function setSupportMessageAnswered(id: string, answered: boolean): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_support_message_answered", {
    p_id: id,
    p_answered: answered,
  });
  if (error) throw error;
}

/** Interne Notizen zu einer Nachricht, älteste zuerst (nur Plattform-Admins). */
export async function getSupportNotes(messageId: string): Promise<SupportNote[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("support_message_notes", { p_message_id: messageId });
  if (error) throw error;
  return (data ?? []) as SupportNote[];
}

export async function addSupportNote(messageId: string, body: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("add_support_message_note", {
    p_message_id: messageId,
    p_body: body,
  });
  if (error) throw error;
}

export async function markOnboardingSeen(role: HelpRole): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("mark_onboarding_seen", { p_role: role });
  if (error) throw error;
}
