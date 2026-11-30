import { createClient } from "@/lib/supabase/client";

import type { ParticipantsMode } from "@/lib/courseSettings";

export type SessionStatus = "planned" | "completed" | "cancelled";

export interface TrainerStudio {
  studio_id: string;
  studio_name: string;
  company_id: string;
  company_name: string;
  participants_mode: ParticipantsMode;
  team_teach: boolean;
}

export interface TrainerStudioSlot {
  slot_id: string;
  studio_id: string;
  studio_name: string;
  company_id: string;
  company_name: string;
  course_plan_id: string;
  plan_valid_from: string;
  weekday: number;
  start_time: string;
  end_time: string;
  /** Bei Kursspecials ggf. offen: wird beim Eintragen gewählt. */
  course_type_id: string | null;
  course_type_name: string | null;
  /** Bei Kursspecials ggf. offen: wer den Kurs gibt, trägt ihn ein. */
  scheduled_trainer_id: string | null;
  scheduled_trainer_name: string | null;
  is_special: boolean;
  title: string | null;
  /** Team Teach im Plan: zweite eingeplante Trainer:in. */
  team_teach_trainer_id: string | null;
  team_teach_trainer_name: string | null;
}

export interface MyCourseSession {
  id: string;
  studio_id: string;
  studio_name: string;
  company_id: string;
  company_name: string;
  course_plan_slot_id: string | null;
  course_type_id: string | null;
  course_type_name: string | null;
  date: string;
  start_time: string;
  end_time: string;
  trainer_id: string;
  is_substitution: boolean;
  scheduled_trainer_name: string | null;
  status: SessionStatus;
  notes: string | null;
  logged_at: string;
  locked_at: string | null;
  participant_count: number | null;
  /** Team Teach: Einladung, die ich zu diesem Kurs verschickt habe. */
  team_teach_invite_id: string | null;
  team_teach_partner_name: string | null;
  team_teach_status: "pending" | "accepted" | "declined" | null;
  /** Team Teach: Ich habe mitgegeben, eingeladen hat diese Person. */
  team_teach_lead_name: string | null;
  /** Von jemand anderem eingetragen (z. B. Admin bei überfälligem Termin). */
  logged_by_name: string | null;
}

export interface TeamTeachInvite {
  invite_id: string;
  session_id: string;
  studio_name: string;
  company_name: string;
  course_type_name: string | null;
  date: string;
  start_time: string;
  end_time: string;
  lead_name: string;
  created_at: string;
}

export interface LogCourseSessionInput {
  studio_id: string;
  course_plan_slot_id: string | null;
  course_type_id: string | null;
  date: string;
  start_time: string;
  end_time: string;
  is_substitution: boolean;
  /** „planned“ nur für Kurse, die noch nicht begonnen haben (DB-Trigger erzwingt das). */
  status: SessionStatus;
  notes?: string | null;
  participant_count?: number | null;
}

export interface UpdateCourseSessionStatusInput {
  sessionId: string;
  status: "completed" | "cancelled";
  notes?: string | null;
  participant_count?: number | null;
  course_type_id?: string | null;
}

export async function getTrainerStudios(): Promise<TrainerStudio[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_trainer_studios");
  if (error) throw error;
  return (data ?? []) as TrainerStudio[];
}

export async function getTrainerStudioSlots(): Promise<TrainerStudioSlot[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_trainer_studio_slots");
  if (error) throw error;
  return (data ?? []) as TrainerStudioSlot[];
}

export async function getMyCourseSessions(range?: {
  from?: string;
  to?: string;
}): Promise<MyCourseSession[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_course_sessions", {
    p_from: range?.from ?? null,
    p_to: range?.to ?? null,
  });
  if (error) throw error;
  return (data ?? []) as MyCourseSession[];
}

/** Trägt einen Kurs ein und gibt die ID des neuen Eintrags zurück. */
export async function logCourseSession(input: LogCourseSessionInput): Promise<string> {
  const supabase = createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    throw userError ?? new Error("not_authenticated");
  }

  const { data, error } = await supabase.from("course_sessions").insert({
    studio_id: input.studio_id,
    course_plan_slot_id: input.course_plan_slot_id,
    course_type_id: input.course_type_id,
    date: input.date,
    start_time: input.start_time,
    end_time: input.end_time,
    trainer_id: user.id,
    is_substitution: input.is_substitution,
    status: input.status,
    notes: input.notes?.trim() || null,
    participant_count: input.status === "completed" ? (input.participant_count ?? null) : null,
    logged_by: user.id,
  }).select("id").single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** Geplanten Eintrag nachträglich als gegeben bestätigen oder als ausgefallen markieren. */
export async function updateCourseSessionStatus(input: UpdateCourseSessionStatusInput): Promise<void> {
  const supabase = createClient();
  const patch: Record<string, unknown> = {
    status: input.status,
    participant_count: input.status === "completed" ? (input.participant_count ?? null) : null,
  };
  if (input.notes !== undefined) patch.notes = input.notes?.trim() || null;
  if (input.course_type_id) patch.course_type_id = input.course_type_id;
  const { error } = await supabase.from("course_sessions").update(patch).eq("id", input.sessionId);
  if (error) throw error;
}

/** Hat der Kurs (Datum + Beginn, Ortszeit) schon begonnen? Erst dann ist „gegeben“ möglich. */
export function hasCourseStarted(isoDate: string, startTime: string, now: Date = new Date()): boolean {
  return new Date(`${isoDate}T${startTime.slice(0, 5)}:00`) <= now;
}

/** Fehlercodes aus Triggern/RPCs (raise exception) bzw. Postgres. */
export function courseSessionErrorCode(error: unknown): string {
  if (typeof error !== "object" || error === null) return "";
  const e = error as { code?: unknown; message?: unknown };
  if (e.code === "23505") return "duplicate";
  return typeof e.message === "string" ? e.message : "";
}

// ─────────────────────────────────────────────────────────────────
// Team Teach
// ─────────────────────────────────────────────────────────────────

export interface StudioColleague {
  trainer_id: string;
  display_name: string;
}

/** Kolleg:innen mit aktivem Vertrag, die für das Studio freigegeben sind. */
export async function getStudioColleagues(companyId: string, studioId: string): Promise<StudioColleague[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_colleagues", {
    target_company_id: companyId,
    p_studio_id: studioId,
  });
  if (error) throw error;
  return (data ?? []) as StudioColleague[];
}

export async function getMyTeamTeachInvites(): Promise<TeamTeachInvite[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_team_teach_invites");
  if (error) throw error;
  return (data ?? []) as TeamTeachInvite[];
}

export async function inviteTeamTeach(sessionId: string, partnerId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("invite_team_teach", {
    p_session_id: sessionId,
    p_partner_id: partnerId,
  });
  if (error) throw error;
}

export async function cancelTeamTeach(inviteId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("cancel_team_teach", { p_invite_id: inviteId });
  if (error) throw error;
}

export async function respondTeamTeach(inviteId: string, accept: boolean): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("respond_team_teach", {
    p_invite_id: inviteId,
    p_accept: accept,
  });
  if (error) throw error;
}

/** Teilnehmerzahl eines gegebenen Kurses nachträglich ändern (DB sperrt nach Gutschrift: course_session_billed). */
export async function updateParticipantCount(input: { sessionId: string; count: number | null }): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("course_sessions")
    .update({ participant_count: input.count })
    .eq("id", input.sessionId);
  if (error) throw error;
}

/** Monat mit gültigem Beleg (Gutschrift/Abrechnung); studio_id null = ganze Company. */
export type BilledMonth = { company_id: string; studio_id: string | null; month: string };

export async function getMyBilledMonths(): Promise<BilledMonth[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_billed_months");
  if (error) throw error;
  return (data ?? []) as BilledMonth[];
}

/** Ist der Kurs schon abgerechnet? Dann ist die Teilnehmerzahl gesperrt. */
export function isSessionBilled(
  billed: BilledMonth[] | undefined,
  s: { company_id: string; studio_id: string; isoDate: string }
): boolean {
  const month = `${s.isoDate.slice(0, 7)}-01`;
  return (billed ?? []).some(
    (b) => b.company_id === s.company_id && b.month === month && (b.studio_id == null || b.studio_id === s.studio_id)
  );
}

export async function deleteCourseSession(sessionId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("course_sessions").delete().eq("id", sessionId);
  if (error) throw error;
}
