import { createClient } from "@/lib/supabase/client";
import { toLocalISO } from "@/lib/format";

/**
 * not_given: Team Teach – diese Person hat „nicht gegeben“ eingetragen, der Kurs fand aber mit der
 * anderen Person statt (oder ist für sie noch offen). Kein Ausfall.
 */
export type MonitoringStatus = "completed" | "overdue" | "planned" | "cancelled" | "not_given";
export type MonitoringPeriod = "this_week" | "last_week" | "this_month" | "last_month";

export interface MonitoringRow {
  row_key: string;
  session_id: string | null;
  course_plan_slot_id: string | null;
  studio_id: string;
  studio_name: string;
  course_date: string;
  start_time: string;
  end_time: string;
  course_type_id: string | null;
  /** Bei offenen Kursspecials ohne Format null. */
  course_type_name: string | null;
  /** Bei offenen Kursspecials ohne Trainer:in null. */
  trainer_id: string | null;
  trainer_name: string | null;
  trainer_email: string | null;
  scheduled_trainer_name: string | null;
  is_substitution: boolean;
  is_ad_hoc: boolean;
  status: MonitoringStatus;
  notes: string | null;
  employment_type: string | null;
  rate_model: string | null;
  rate_amount: number | null;
  pending_substitute_name?: string | null;
  participant_count: number | null;
  review_status: "pending" | "approved" | "rejected" | null;
  review_reasons: string[];
  is_special: boolean;
  slot_title: string | null;
  team_teach_lead_name: string | null;
  /** Wer den Eintrag angelegt hat, falls nicht die Trainer:in selbst (z. B. ein Admin). */
  logged_by_name: string | null;
  /** Team Teach im Plan (nur geplante/überfällige Termine): zweite Person bzw. ihre Vertretung. */
  team_teach_partner_id?: string | null;
  team_teach_partner_name?: string | null;
}

export interface TrainerMonitoringSummary {
  trainer_id: string;
  trainer_name: string | null;
  trainer_email: string;
  employment_type: string | null;
  rate_model: string | null;
  rate_amount: number | null;
  completedCount: number;
  overdueCount: number;
  plannedCount: number;
  cancelledCount: number;
  substitutionCount: number;
  adHocCount: number;
  completedMinutes: number;
  estimatedAmount: number | null;
  isFixedRate: boolean;
}

export function getPeriodRange(period: MonitoringPeriod): { from: string; to: string } {
  const now = new Date();
  const jsDay = now.getDay();
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;

  if (period === "this_week" || period === "last_week") {
    const offsetDays = period === "last_week" ? -7 : 0;
    const monday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + diffToMonday + offsetDays
    );
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    return { from: toLocalISO(monday), to: toLocalISO(sunday) };
  }

  if (period === "this_month") {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { from: toLocalISO(first), to: toLocalISO(last) };
  }

  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const last = new Date(now.getFullYear(), now.getMonth(), 0);
  return { from: toLocalISO(first), to: toLocalISO(last) };
}

function durationMinutes(startTime: string, endTime: string): number {
  const s = /^(\d{2}):(\d{2})/.exec(startTime);
  const e = /^(\d{2}):(\d{2})/.exec(endTime);
  if (!s || !e) return 0;
  const diff = Number(e[1]) * 60 + Number(e[2]) - (Number(s[1]) * 60 + Number(s[2]));
  return Math.max(0, diff);
}

export function summarizeByTrainer(rows: MonitoringRow[]): TrainerMonitoringSummary[] {
  const map = new Map<string, TrainerMonitoringSummary>();

  for (const row of rows) {
    // Offene Kursspecials ohne Trainer:in gehören zu niemandem.
    if (!row.trainer_id) continue;
    let entry = map.get(row.trainer_id);
    if (!entry) {
      entry = {
        trainer_id: row.trainer_id,
        trainer_name: row.trainer_name,
        trainer_email: row.trainer_email ?? "",
        employment_type: row.employment_type,
        rate_model: row.rate_model,
        rate_amount: row.rate_amount != null ? Number(row.rate_amount) : null,
        completedCount: 0,
        overdueCount: 0,
        plannedCount: 0,
        cancelledCount: 0,
        substitutionCount: 0,
        adHocCount: 0,
        completedMinutes: 0,
        estimatedAmount: null,
        isFixedRate: row.rate_model === "fixed",
      };
      map.set(row.trainer_id, entry);
    }

    if (row.status === "completed") {
      entry.completedCount += 1;
      entry.completedMinutes += durationMinutes(row.start_time, row.end_time);
    } else if (row.status === "overdue") {
      entry.overdueCount += 1;
    } else if (row.status === "planned") {
      entry.plannedCount += 1;
    } else if (row.status === "cancelled") {
      entry.cancelledCount += 1;
    }

    if (row.is_substitution) entry.substitutionCount += 1;
    if (row.is_ad_hoc) entry.adHocCount += 1;

    if (entry.rate_amount == null && row.rate_amount != null) {
      entry.rate_amount = Number(row.rate_amount);
      entry.rate_model = row.rate_model;
      entry.employment_type = row.employment_type;
      entry.isFixedRate = row.rate_model === "fixed";
    }
  }

  const summaries = Array.from(map.values()).map((entry) => {
    if (entry.rate_amount != null && entry.rate_model) {
      if (entry.rate_model === "per_course") {
        entry.estimatedAmount = entry.completedCount * entry.rate_amount;
      } else if (entry.rate_model === "hourly") {
        entry.estimatedAmount = (entry.completedMinutes / 60) * entry.rate_amount;
      } else if (entry.rate_model === "per_minute") {
        entry.estimatedAmount = entry.completedMinutes * entry.rate_amount;
      } else if (entry.rate_model === "fixed") {
        entry.estimatedAmount = entry.rate_amount;
      }
    }
    return entry;
  });

  return summaries.sort((a, b) => {
    const nameA = (a.trainer_name || a.trainer_email).toLowerCase();
    const nameB = (b.trainer_name || b.trainer_email).toLowerCase();
    return nameA.localeCompare(nameB, "de");
  });
}

export async function getCompanyMonitoring(params: {
  companyId: string;
  from: string;
  to: string;
  studioId?: string | null;
}): Promise<MonitoringRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_monitoring", {
    target_company_id: params.companyId,
    p_from: params.from,
    p_to: params.to,
    p_studio_id: params.studioId || null,
  });
  if (error) throw error;
  return (data ?? []) as MonitoringRow[];
}

export interface ResolveOverdueInput {
  slotId: string;
  date: string;
  status: "completed" | "cancelled";
  /** Leer = Trainer:in aus dem Plan bzw. angenommene Vertretung. */
  trainerId?: string | null;
  /** Nur bei offenen Kursspecials ohne Kurstyp. */
  courseTypeId?: string | null;
  participantCount?: number | null;
  notes?: string | null;
  /** Team Teach: zweite Person, die mitgegeben hat (eigener Eintrag, eigener Vertrag). */
  teamTeachTrainerId?: string | null;
}

/** Admin/Studio-Admin erledigt einen überfälligen Plan-Termin für die Trainer:in. */
export async function resolveOverdueCourse(input: ResolveOverdueInput): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("resolve_overdue_course", {
    p_slot_id: input.slotId,
    p_date: input.date,
    p_status: input.status,
    p_trainer_id: input.trainerId ?? null,
    p_course_type_id: input.courseTypeId ?? null,
    p_participant_count: input.status === "completed" ? (input.participantCount ?? null) : null,
    p_notes: input.notes?.trim() || null,
    p_team_teach_trainer_id:
      input.status === "completed" ? (input.teamTeachTrainerId ?? null) : null,
  });
  if (error) throw error;
  return data as string;
}

export interface LogCourseForTrainerInput {
  studioId: string;
  trainerId: string;
  date: string;
  startTime: string;
  endTime: string;
  courseTypeId: string;
  participantCount?: number | null;
  notes?: string | null;
  /** Team Teach: zweite Person, bekommt einen eigenen Eintrag. */
  teamTeachTrainerId?: string | null;
}

/** Admin/Studio-Admin trägt einen gegebenen Kurs ohne Plan-Termin für eine Trainer:in ein. */
export async function logCourseForTrainer(input: LogCourseForTrainerInput): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("log_course_for_trainer", {
    p_studio_id: input.studioId,
    p_trainer_id: input.trainerId,
    p_date: input.date,
    p_start_time: input.startTime,
    p_end_time: input.endTime,
    p_course_type_id: input.courseTypeId,
    p_participant_count: input.participantCount ?? null,
    p_notes: input.notes?.trim() || null,
    p_team_teach_trainer_id: input.teamTeachTrainerId ?? null,
  });
  if (error) throw error;
  return data as string;
}

/** Eingetragener Kurs zum Bearbeiten durch Admins (Paar aus Eintrag und Team-Teach-Eintrag). */
export interface CourseSessionForEdit {
  /** Eintrag, der bearbeitet wird (bei Team Teach der Eintrag der ersten Person). */
  id: string;
  studio_id: string;
  course_plan_slot_id: string | null;
  course_type_id: string | null;
  date: string;
  start_time: string;
  end_time: string;
  trainer_id: string;
  status: "planned" | "completed" | "cancelled";
  participant_count: number | null;
  notes: string | null;
  /** Zweite Person im Team Teach (nur wenn sie mitgegeben hat). */
  team_teach_trainer_id: string | null;
}

const EDIT_COLUMNS =
  "id, studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time, trainer_id, status, participant_count, notes, team_teach_of";

type EditRow = Omit<CourseSessionForEdit, "team_teach_trainer_id"> & { team_teach_of: string | null };

export async function getCourseSessionForEdit(sessionId: string): Promise<CourseSessionForEdit> {
  const supabase = createClient();
  const { data, error } = await supabase.from("course_sessions").select(EDIT_COLUMNS).eq("id", sessionId).single();
  if (error) throw error;
  let lead = data as EditRow;
  if (lead.team_teach_of) {
    const { data: leadData, error: leadError } = await supabase
      .from("course_sessions")
      .select(EDIT_COLUMNS)
      .eq("id", lead.team_teach_of)
      .single();
    if (leadError) throw leadError;
    lead = leadData as EditRow;
  }
  const { data: partners, error: partnerError } = await supabase
    .from("course_sessions")
    .select("trainer_id, status")
    .eq("team_teach_of", lead.id);
  if (partnerError) throw partnerError;
  const partner = ((partners ?? []) as { trainer_id: string; status: string }[]).find((p) => p.status === "completed");
  const { team_teach_of: _ignored, ...rest } = lead;
  void _ignored;
  return {
    ...rest,
    start_time: lead.start_time.slice(0, 5),
    end_time: lead.end_time.slice(0, 5),
    team_teach_trainer_id: partner?.trainer_id ?? null,
  };
}

export interface AdminUpdateCourseSessionInput {
  sessionId: string;
  trainerId: string;
  teamTeachTrainerId: string | null;
  studioId: string;
  courseTypeId: string;
  date: string;
  startTime: string;
  endTime: string;
  participantCount: number | null;
  notes: string | null;
}

/** Admins/Kurskoordination bearbeiten einen eingetragenen Kurs (Korrektur). */
export async function adminUpdateCourseSession(input: AdminUpdateCourseSessionInput): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("admin_update_course_session", {
    p_session_id: input.sessionId,
    p_trainer_id: input.trainerId,
    p_studio_id: input.studioId,
    p_course_type_id: input.courseTypeId,
    p_date: input.date,
    p_start_time: input.startTime,
    p_end_time: input.endTime,
    p_participant_count: input.participantCount,
    p_notes: input.notes?.trim() || null,
    p_team_teach_trainer_id: input.teamTeachTrainerId,
  });
  if (error) throw error;
  return data as string;
}

/** Vereinbarung am Kurstag bzw. Nachmeldung (Hinweis in „Kurs für Trainer:in eintragen“). */
export interface CourseEntryContractInfo {
  cleared: boolean;
  /** Abrechnungsmonat (YYYY-MM-01), wenn der Kurs als Nachmeldung eingetragen wird. */
  late_month: string | null;
  /** Beginn der späteren Vereinbarung (nur bei Nachmeldung). */
  contract_from: string | null;
}

export async function getCourseEntryContractInfo(params: {
  studioId: string;
  trainerId: string;
  date: string;
}): Promise<CourseEntryContractInfo> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_course_entry_contract_info", {
    p_studio_id: params.studioId,
    p_trainer_id: params.trainerId,
    p_date: params.date,
  });
  if (error) throw error;
  const row = ((data ?? []) as CourseEntryContractInfo[])[0];
  return row ?? { cleared: true, late_month: null, contract_from: null };
}
