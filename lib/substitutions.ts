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
}): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("request_substitution", {
    p_slot_id: input.slotId,
    p_date: input.date,
    p_substitute_trainer_id: input.substituteTrainerId,
    p_notes: input.notes?.trim() || null,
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

/** Offene Vertretung: an alle für das Studio freigegebenen Kolleg:innen ausschreiben. */
export async function openSubstitution(input: { slotId: string; date: string; notes?: string | null }): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("open_substitution", {
    p_slot_id: input.slotId,
    p_date: input.date,
    p_notes: input.notes?.trim() || null,
  });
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
}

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

/** Eigene Anzeige-Wünsche zu offenen Vertretungen: einzeln ausgeblendet und gewählte Studios. */
export interface OpenSubstitutionPrefs {
  hiddenIds: string[];
  /** Leer = alle Studios. */
  studioIds: string[];
}

export async function getOpenSubstitutionPrefs(): Promise<OpenSubstitutionPrefs> {
  const supabase = createClient();
  const [hidden, studios] = await Promise.all([
    supabase.from("open_substitution_hidden").select("assignment_id"),
    supabase.from("open_substitution_studios").select("studio_id"),
  ]);
  if (hidden.error) throw hidden.error;
  if (studios.error) throw studios.error;
  return {
    hiddenIds: (hidden.data ?? []).map((r) => r.assignment_id as string),
    studioIds: (studios.data ?? []).map((r) => r.studio_id as string),
  };
}

export async function setOpenSubstitutionHidden(userId: string, assignmentId: string, hidden: boolean) {
  const supabase = createClient();
  const { error } = hidden
    ? await supabase.from("open_substitution_hidden").insert({ user_id: userId, assignment_id: assignmentId })
    : await supabase.from("open_substitution_hidden").delete().eq("assignment_id", assignmentId);
  if (error) throw error;
}

/** Studios für offene Vertretungen festlegen; leere Liste = alle Studios. */
export async function setOpenSubstitutionStudios(userId: string, studioIds: string[]) {
  const supabase = createClient();
  const { error: delError } = await supabase.from("open_substitution_studios").delete().eq("user_id", userId);
  if (delError) throw delError;
  if (studioIds.length === 0) return;
  const { error } = await supabase
    .from("open_substitution_studios")
    .insert(studioIds.map((studio_id) => ({ user_id: userId, studio_id })));
  if (error) throw error;
}

/** Teilt offene Vertretungen in sichtbare und ausgeblendete (einzeln oder per Studio-Auswahl). */
export function splitOpenSubstitutions(
  open: OpenSubstitution[] | undefined,
  prefs: OpenSubstitutionPrefs | undefined,
): { visible: OpenSubstitution[]; hidden: OpenSubstitution[] } {
  const hiddenIds = new Set(prefs?.hiddenIds ?? []);
  const studios = new Set(prefs?.studioIds ?? []);
  const visible: OpenSubstitution[] = [];
  const hidden: OpenSubstitution[] = [];
  for (const o of open ?? []) {
    if (hiddenIds.has(o.id) || (studios.size > 0 && !studios.has(o.studio_id))) hidden.push(o);
    else visible.push(o);
  }
  return { visible, hidden };
}
