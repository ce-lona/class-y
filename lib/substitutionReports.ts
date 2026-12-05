import { createClient } from "@/lib/supabase/client";
import { t } from "@/i18n";

/**
 * Vertretungsmeldungen (Migration 20261205120000_substitution_reports.sql).
 *
 * „Ich habe vertreten“ (i_substituted) meldet die Vertretung, „Ich wurde vertreten“
 * (was_substituted) die eingeteilte Person. Die Gegenseite bestätigt, je nach Firmen-Einstellung
 * gibt danach das Studio frei. Widerspruch ist nur eine Mitteilung an die meldende Person.
 */
export type SubstitutionReportDirection = "i_substituted" | "was_substituted";

export type SubstitutionReportStatus =
  | "pending_party"
  | "pending_studio"
  | "accepted"
  | "declined"
  | "rejected"
  | "withdrawn";

interface SubstitutionReportBase {
  id: string;
  studio_id: string;
  studio_name: string;
  course_plan_slot_id: string;
  date: string;
  start_time: string;
  end_time: string;
  course_type_name: string | null;
  slot_title: string | null;
  original_trainer_id: string;
  original_trainer_name: string;
  substitute_trainer_id: string | null;
  substitute_trainer_name: string | null;
  reported_by: string;
  direction: SubstitutionReportDirection;
  note: string | null;
  status: SubstitutionReportStatus;
  party_confirmed_at: string | null;
  confirmed_on_behalf: boolean;
  decline_note: string | null;
  declined_at: string | null;
  decided_at: string | null;
  decision_note: string | null;
  reminded_at: string | null;
  created_at: string;
  studio_approval: boolean;
  needs_participants: boolean;
}

/** Eigene Meldung (als eingeteilte Person oder Vertretung). */
export interface MySubstitutionReport extends SubstitutionReportBase {
  company_id: string;
  company_name: string;
  course_type_id: string | null;
  participant_count: number | null;
}

/** Meldung in Kurse › Vertretungen (Admins, Kurskoordination). */
export interface CompanySubstitutionReport extends SubstitutionReportBase {
  party_confirmed_by_name: string | null;
  decided_by_name: string | null;
  amount: number | null;
  month_billed: boolean;
  can_undo: boolean;
}

export interface SubstitutionCandidate {
  trainer_id: string;
  display_name: string;
}

/** Offen = es wartet noch jemand (Gegenseite oder Studio). */
export function isOpenReport(r: { status: SubstitutionReportStatus }): boolean {
  return r.status === "pending_party" || r.status === "pending_studio";
}

/** Wer muss bestätigen? Bei „Ich habe vertreten“ die eingeteilte Person, sonst die Vertretung. */
export function reportPartyId(r: Pick<SubstitutionReportBase, "direction" | "original_trainer_id" | "substitute_trainer_id">): string | null {
  return r.direction === "i_substituted" ? r.original_trainer_id : r.substitute_trainer_id;
}

export function reportPartyName(
  r: Pick<SubstitutionReportBase, "direction" | "original_trainer_name" | "substitute_trainer_name">,
): string | null {
  return r.direction === "i_substituted" ? r.original_trainer_name : r.substitute_trainer_name;
}

export function reporterName(
  r: Pick<SubstitutionReportBase, "direction" | "original_trainer_name" | "substitute_trainer_name">,
): string | null {
  return r.direction === "i_substituted" ? r.substitute_trainer_name : r.original_trainer_name;
}

/** Vorname für kurze Texte („Wartet auf Tom“). */
export function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

export async function getMySubstitutionReports(range?: { from?: string; to?: string }): Promise<MySubstitutionReport[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_substitution_reports", {
    p_from: range?.from ?? null,
    p_to: range?.to ?? null,
  });
  if (error) throw error;
  return (data ?? []) as MySubstitutionReport[];
}

export async function getCompanySubstitutionReports(
  companyId: string,
  studioId: string | null,
): Promise<CompanySubstitutionReport[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_substitution_reports", {
    target_company_id: companyId,
    p_studio_id: studioId,
  });
  if (error) throw error;
  return ((data ?? []) as CompanySubstitutionReport[]).map((r) => ({
    ...r,
    amount: r.amount === null ? null : Number(r.amount),
  }));
}

export async function getSubstitutionCandidates(slotId: string, date: string): Promise<SubstitutionCandidate[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_substitution_candidates", { p_slot_id: slotId, p_date: date });
  if (error) throw error;
  return ((data ?? []) as SubstitutionCandidate[]).sort((a, b) => a.display_name.localeCompare(b.display_name, "de"));
}

export async function reportSubstitution(input: {
  slotId: string;
  date: string;
  direction: SubstitutionReportDirection;
  substituteTrainerId?: string | null;
  note?: string | null;
  participantCount?: number | null;
  courseTypeId?: string | null;
}): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("report_substitution", {
    p_slot_id: input.slotId,
    p_date: input.date,
    p_direction: input.direction,
    p_substitute_trainer_id: input.substituteTrainerId ?? null,
    p_note: input.note?.trim() || null,
    p_proposal: {
      participant_count: input.participantCount ?? null,
      course_type_id: input.courseTypeId ?? null,
    },
  });
  if (error) throw error;
  return data as string;
}

export async function respondSubstitutionReport(input: {
  reportId: string;
  accept: boolean;
  note?: string | null;
  participantCount?: number | null;
}): Promise<SubstitutionReportStatus> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("respond_substitution_report", {
    p_report_id: input.reportId,
    p_accept: input.accept,
    p_note: input.note?.trim() || null,
    p_participant_count: input.participantCount ?? null,
  });
  if (error) throw error;
  return data as SubstitutionReportStatus;
}

export async function withdrawSubstitutionReport(reportId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("withdraw_substitution_report", { p_report_id: reportId });
  if (error) throw error;
}

export async function adminConfirmSubstitutionReport(input: {
  reportId: string;
  participantCount?: number | null;
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("admin_confirm_substitution_report", {
    p_report_id: input.reportId,
    p_participant_count: input.participantCount ?? null,
  });
  if (error) throw error;
}

export async function decideSubstitutionReport(input: {
  reportId: string;
  decision: "approve" | "reject" | "assign";
  note?: string | null;
  substituteTrainerId?: string | null;
  participantCount?: number | null;
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("decide_substitution_report", {
    p_report_id: input.reportId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
    p_substitute_trainer_id: input.substituteTrainerId ?? null,
    p_participant_count: input.participantCount ?? null,
  });
  if (error) throw error;
}

export async function remindSubstitutionReport(reportId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("remind_substitution_report", { p_report_id: reportId });
  if (error) throw error;
}

export async function undoSubstitutionReport(reportId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("undo_substitution_report", { p_report_id: reportId });
  if (error) throw error;
}

/** Fehlercode aus einer RPC-Exception (raise exception '…'). */
export function substitutionReportErrorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "message" in error
    ? String((error as { message: unknown }).message)
    : "";
}

/** Verständliche Meldung zu einem Fehler der Vertretungs-RPCs. */
export function substitutionReportErrorMessage(error: unknown): string {
  const code = substitutionReportErrorCode(error);
  const E = t.substReports.errors;
  if (code.includes("report_exists")) return E.exists;
  if (code.includes("already_logged")) return E.alreadyLogged;
  if (code.includes("substitute_not_cleared")) return E.notCleared;
  if (code.includes("participants_required") || code.includes("invalid_participants")) return E.participants;
  if (code.includes("course_type_required")) return E.courseType;
  if (code.includes("course_not_started")) return E.notStarted;
  if (code.includes("report_not_pending") || code.includes("report_not_decided")) return E.notPending;
  if (code.includes("month_billed") || code.includes("month_invoiced")) return E.billed;
  return E.generic;
}
