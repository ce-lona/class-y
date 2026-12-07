import { createClient } from "@/lib/supabase/client";

export type SubstitutionStatus = "pending" | "accepted" | "declined" | "cancelled";

export interface CompanyColleague {
  trainer_id: string;
  display_name: string;
}

export interface MySubstitution {
  id: string;
  course_plan_slot_id: string;
  date: string;
  studio_id: string;
  studio_name: string;
  company_id: string;
  company_name: string;
  weekday: number;
  start_time: string;
  end_time: string;
  course_type_id: string;
  course_type_name: string;
  original_trainer_id: string;
  original_trainer_name: string;
  /** NULL bei offener Ausschreibung, solange niemand übernommen hat. */
  substitute_trainer_id: string | null;
  substitute_trainer_name: string | null;
  status: SubstitutionStatus;
  notes: string | null;
  direction: "incoming" | "outgoing";
  created_at: string;
}

export async function getCompanyColleagues(companyId: string): Promise<CompanyColleague[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_colleagues", {
    target_company_id: companyId,
  });
  if (error) throw error;
  return (data ?? []) as CompanyColleague[];
}

export async function getMySubstitutions(range?: {
  from?: string;
  to?: string;
}): Promise<MySubstitution[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_substitutions", {
    p_from: range?.from ?? null,
    p_to: range?.to ?? null,
  });
  if (error) throw error;
  return (data ?? []) as MySubstitution[];
}

export async function requestSubstitution(input: {
  slotId: string;
  date: string;
  substituteTrainerId: string;
  notes?: string | null;
  /** Studio-Verwaltung: für wen die Vertretung gesucht wird (Team Teach); sonst die eingeteilte Person. */
  originalTrainerId?: string | null;
}): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("request_substitution", {
    p_slot_id: input.slotId,
    p_date: input.date,
    p_substitute_trainer_id: input.substituteTrainerId,
    p_notes: input.notes?.trim() || null,
    ...(input.originalTrainerId ? { p_original_trainer_id: input.originalTrainerId } : {}),
  });
  if (error) throw error;
  return data as string;
}

export async function respondSubstitution(input: {
  assignmentId: string;
  decision: "accepted" | "declined";
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("respond_substitution", {
    p_assignment_id: input.assignmentId,
    p_decision: input.decision,
  });
  if (error) throw error;
}

export async function cancelSubstitutionRequest(assignmentId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("cancel_substitution_request", {
    p_assignment_id: assignmentId,
  });
  if (error) throw error;
}

/**
 * Wer bei einer Ausschreibung aktiv Bescheid bekommt (Spalte open_audience):
 * filter = alle, deren Filter passt (Standard, für Trainer:innen die einzige Option),
 * selected = ausgewählte Personen, studio = Rundfrage an alle im Studio, none = niemanden aktiv.
 */
export type OpenSubAudience = "filter" | "selected" | "studio" | "none";

/** Offene Vertretung ausschreiben; Empfänger-Auswahl nur für Firmen-Admins und Kurskoordination. */
export async function openSubstitution(input: {
  slotId: string;
  date: string;
  notes?: string | null;
  originalTrainerId?: string | null;
  audience?: OpenSubAudience;
  recipientIds?: string[];
}): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("open_substitution", {
    p_slot_id: input.slotId,
    p_date: input.date,
    p_notes: input.notes?.trim() || null,
    p_original_trainer_id: input.originalTrainerId ?? null,
    p_audience: input.audience ?? "filter",
    p_recipient_ids: input.audience === "selected" ? (input.recipientIds ?? []) : null,
  });
  if (error) throw error;
  return data as string;
}

/** Kandidat:in für eine Ausschreibung (Vorschau im Dialog „Vertretung finden“). */
export interface OpenSubAudienceCandidate {
  user_id: string;
  name: string;
  /** Wirksame Vereinbarung für das Studio (kann übernehmen). */
  is_trainer: boolean;
  /** Firmen-Admin oder Kurskoordination des Studios (nur bei der Rundfrage dabei). */
  is_manager: boolean;
  /** Format laut Vereinbarung und eigener Filter passen. */
  filter_match: boolean;
  push: boolean;
  mail: boolean;
}

export async function previewOpenSubAudience(input: {
  slotId: string;
  date: string;
  originalTrainerId?: string | null;
}): Promise<OpenSubAudienceCandidate[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("preview_open_sub_audience", {
    p_slot_id: input.slotId,
    p_date: input.date,
    p_original_trainer_id: input.originalTrainerId ?? null,
  });
  if (error) throw error;
  return (data ?? []) as OpenSubAudienceCandidate[];
}

/** Empfänger:innen je Option aus der Vorschau. */
export function openSubAudienceRecipients(
  candidates: OpenSubAudienceCandidate[],
  audience: OpenSubAudience,
  selectedIds: string[] = [],
): OpenSubAudienceCandidate[] {
  switch (audience) {
    case "filter":
      return candidates.filter((c) => c.is_trainer && c.filter_match);
    case "selected":
      return candidates.filter((c) => c.is_trainer && selectedIds.includes(c.user_id));
    case "studio":
      return candidates;
    default:
      return [];
  }
}

/** Kurzlink-Code zu einer offenen Ausschreibung (legt ihn beim ersten Mal an). */
export async function getOpenSubLink(assignmentId: string): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_open_sub_link", { p_assignment_id: assignmentId });
  if (error) throw error;
  return data as string;
}

/** Ausgeschriebene Vertretung übernehmen (wer zuerst kommt, bekommt den Kurs). */
export async function takeOpenSubstitution(assignmentId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("take_open_substitution", { p_assignment_id: assignmentId });
  if (error) throw error;
}

export interface OpenSubstitution {
  id: string;
  course_plan_slot_id: string;
  date: string;
  studio_id: string;
  studio_name: string;
  company_id: string;
  company_name: string;
  start_time: string;
  end_time: string;
  course_type_id: string;
  course_type_name: string;
  original_trainer_name: string;
  notes: string | null;
  created_at: string;
  /** Passt zum eigenen Filter (Profil › Benachrichtigungen › Ausgeschriebene Vertretungen). */
  matches: boolean;
  /** Warum nicht passend (null = passt). */
  reason: OpenSubReason | null;
  /** Rundfrage (studio): in der Liste mit Badge, auch für Formate außerhalb der Vereinbarung. */
  audience: OpenSubAudience;
}

/** Gründe aus open_sub_filter_reason (SQL), „other“ als Rückfall. */
export type OpenSubReason = "slots" | "studio" | "format" | "time" | "blocked" | "lead" | "conflict" | "other";

/** Offene Ausschreibungen in Studios, für die die Person freigegeben ist. */
export async function getOpenSubstitutions(): Promise<OpenSubstitution[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_open_substitutions");
  if (error) throw error;
  return (data ?? []) as OpenSubstitution[];
}

export interface CompanyOpenSubstitution {
  id: string;
  date: string;
  studio_id: string;
  studio_name: string;
  start_time: string;
  course_type_name: string;
  original_trainer_name: string;
  created_at: string;
}

/** Admins: offene Ausschreibungen der Company (Studio-Admins nur eigene Studios). */
export async function getCompanyOpenSubstitutions(companyId: string): Promise<CompanyOpenSubstitution[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_open_substitutions", {
    target_company_id: companyId,
  });
  if (error) throw error;
  return (data ?? []) as CompanyOpenSubstitution[];
}

/** Fehlercode aus einer Supabase-RPC-Exception (raise exception '…'). */
export function substitutionErrorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "message" in error
    ? String((error as { message: unknown }).message)
    : "";
}

/** Eigene Anzeige-Wünsche zu offenen Vertretungen: einzeln mit „Kann nicht“ ausgeblendet. */
export interface OpenSubstitutionPrefs {
  hiddenIds: string[];
}

export async function getOpenSubstitutionPrefs(): Promise<OpenSubstitutionPrefs> {
  const supabase = createClient();
  const { data, error } = await supabase.from("open_substitution_hidden").select("assignment_id");
  if (error) throw error;
  return { hiddenIds: (data ?? []).map((r) => r.assignment_id as string) };
}

export async function setOpenSubstitutionHidden(userId: string, assignmentId: string, hidden: boolean) {
  const supabase = createClient();
  const { error } = hidden
    ? await supabase.from("open_substitution_hidden").insert({ user_id: userId, assignment_id: assignmentId })
    : await supabase.from("open_substitution_hidden").delete().eq("assignment_id", assignmentId);
  if (error) throw error;
}

/**
 * Teilt offene Vertretungen in die Liste (passt zum Filter, nicht mit „Kann nicht“ ausgeblendet) und
 * die übrigen hinter der Zeile „N weitere passen nicht zu deinem Filter – anzeigen“.
 */
export function splitOpenSubstitutions(
  open: OpenSubstitution[] | undefined,
  prefs: OpenSubstitutionPrefs | undefined,
): { visible: OpenSubstitution[]; hidden: OpenSubstitution[]; declinedIds: Set<string> } {
  const declinedIds = new Set(prefs?.hiddenIds ?? []);
  const visible: OpenSubstitution[] = [];
  const hidden: OpenSubstitution[] = [];
  for (const o of open ?? []) {
    if (declinedIds.has(o.id) || o.matches === false) hidden.push(o);
    else visible.push(o);
  }
  return { visible, hidden, declinedIds };
}
