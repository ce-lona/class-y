import { createClient } from "@/lib/supabase/client";

/**
 * Korrektur mit Vorschlägen: Trainer:innen melden zu einem Beleg einzelne Punkte (Kurs fehlt,
 * Kurs zu viel, Kurs falsch erfasst, Vertragsart/Vergütung falsch, Etwas anderes), Admins
 * übernehmen, passen an oder lehnen ab. Siehe Migration 20261203230000_billing_correction_items.sql.
 */

export type CorrectionKind =
  | "missing_session"
  | "extra_session"
  | "session_change"
  | "contract_type"
  | "contract_rate"
  | "other";

export type CorrectionItemStatus = "open" | "accepted" | "adjusted" | "rejected" | "done";
export type ExtraReason = "cancelled" | "substituted" | "duplicate";
export type EmploymentType = "freelancer" | "minijob" | "festangestellt";

/** Ein Punkt, wie ihn der Dialog der Trainer:in schickt. */
export type CorrectionItemInput =
  | {
      kind: "missing_session";
      date: string;
      slot_id?: string | null;
      studio_id?: string | null;
      course_type_id?: string | null;
      start_time?: string | null;
      end_time?: string | null;
      participant_count?: number | null;
      note?: string | null;
    }
  | {
      kind: "extra_session";
      session_id: string;
      reason: ExtraReason;
      substituted_by?: string | null;
      note?: string | null;
    }
  | {
      kind: "session_change";
      session_id: string;
      start_time?: string;
      end_time?: string;
      course_type_id?: string;
      participant_count?: number | null;
      note?: string | null;
    }
  | { kind: "contract_type"; employment_type: EmploymentType; valid_from: string | null; note?: string | null }
  | { kind: "contract_rate"; rate_amount: number; valid_from: string | null; note?: string | null }
  | { kind: "other"; note: string };

/** Vorschlag/Vorher-Werte, wie die Datenbank sie speichert (alle Felder optional). */
export interface CorrectionValues {
  date?: string;
  slot_id?: string | null;
  studio_id?: string | null;
  studio_name?: string | null;
  course_type_id?: string | null;
  course_type_name?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  participant_count?: number | null;
  fee?: number | null;
  slot_trainer_id?: string | null;
  slot_trainer_name?: string | null;
  reason?: ExtraReason;
  substituted_by?: string | null;
  substituted_by_name?: string | null;
  employment_type?: EmploymentType | null;
  rate_model?: string | null;
  rate_amount?: number | null;
  valid_from?: string | null;
  contract_id?: string | null;
  other_trainer_id?: string | null;
}

export interface CorrectionOptionLine {
  session_id: string;
  date: string;
  start_time: string;
  end_time: string;
  course_type_name: string | null;
  studio_name: string | null;
  studio_id: string | null;
  fee: number | null;
  course_type_id: string | null;
  participant_count: number | null;
  exists: boolean;
}

export interface CorrectionOptionSlot {
  date: string;
  slot_id: string;
  studio_id: string;
  studio_name: string;
  start_time: string;
  end_time: string;
  course_type_id: string | null;
  course_type_name: string | null;
  scheduled_trainer_id: string | null;
  scheduled_trainer_name: string | null;
  mine: boolean;
  taken: boolean;
}

export interface CorrectionOptions {
  document_id: string;
  month: string;
  kind: "credit_note" | "statement";
  contract: {
    id: string;
    employment_type: EmploymentType | null;
    rate_model: string | null;
    rate_amount: number | null;
    valid_from: string;
  } | null;
  participants_mode: string | null;
  lines: CorrectionOptionLine[];
  slots: CorrectionOptionSlot[];
  studios: { id: string; name: string }[];
  course_types: { id: string; name: string; duration: number | null; studio_ids: string[] }[];
  colleagues: { id: string; name: string }[];
}

export interface CorrectionSession {
  date: string;
  start_time: string;
  end_time: string;
  course_type_name: string | null;
  studio_name: string | null;
  participant_count: number | null;
  status: string;
}

/** Ein Punkt in der Admin-Ansicht (Abrechnung). */
export interface CorrectionItem {
  id: string;
  comment_id: string;
  document_id: string;
  document_kind: "credit_note" | "statement";
  document_number: string | null;
  document_version: number | null;
  document_status: string;
  document_net: number | null;
  document_gross: number | null;
  trainer_id: string;
  trainer_name: string;
  comment_body: string;
  comment_created_at: string;
  comment_resolved_at: string | null;
  resolved_by_name: string | null;
  position: number;
  kind: CorrectionKind;
  status: CorrectionItemStatus;
  note: string | null;
  proposal: CorrectionValues;
  before: CorrectionValues;
  adjustment: CorrectionValues | null;
  decision_note: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  strike_other: boolean | null;
  session: CorrectionSession | null;
  other_trainer_id: string | null;
  other_trainer_name: string | null;
  other_document_number: string | null;
  other_amount: number | null;
  amount_delta: number | null;
  can_decide: boolean;
  replaced_by_number: string | null;
  replaced_by_version: number | null;
  replaced_by_gross: number | null;
  replaced_at: string | null;
}

/** Ein Korrekturwunsch (alle Punkte eines Kommentars) für die Admin-Ansicht. */
export interface CorrectionCase {
  comment_id: string;
  document_id: string;
  document_kind: "credit_note" | "statement";
  document_number: string | null;
  document_version: number | null;
  document_status: string;
  document_gross: number | null;
  trainer_id: string;
  trainer_name: string;
  body: string;
  created_at: string;
  resolved_at: string | null;
  resolved_by_name: string | null;
  replaced_by_number: string | null;
  replaced_by_version: number | null;
  replaced_by_gross: number | null;
  replaced_at: string | null;
  items: CorrectionItem[];
}

/** Ein Punkt im Korrekturverlauf der Trainer:in. */
export interface MyCorrectionItem {
  id: string;
  position: number;
  kind: CorrectionKind;
  status: CorrectionItemStatus;
  note: string | null;
  proposal: CorrectionValues;
  before: CorrectionValues;
  adjustment: CorrectionValues | null;
  decision_note: string | null;
  decided_at: string | null;
}

export interface MyCorrectionCase {
  comment_id: string;
  document_id: string;
  document_kind: "credit_note" | "statement";
  document_number: string | null;
  document_version: number | null;
  document_status: string;
  document_gross: number | null;
  company_name: string | null;
  month: string;
  body: string;
  created_at: string;
  resolved_at: string | null;
  items: MyCorrectionItem[];
  new_document_number: string | null;
  new_document_version: number | null;
  new_document_gross: number | null;
  new_document_created_at: string | null;
}

/** Änderungen der Admin beim „Anpassen“. */
export interface CorrectionOverrides {
  start_time?: string;
  end_time?: string;
  course_type_id?: string;
  participant_count?: number | null;
  studio_id?: string;
  rate_amount?: number;
}

const num = (v: unknown): number | null => (v == null ? null : Number(v));

function monthParam(month: string): string {
  return `${month.slice(0, 7)}-01`;
}

/** Wirksame Werte eines Punkts: Vorschlag, überschrieben von der Anpassung der Admin. */
export function effectiveValues(item: Pick<CorrectionItem, "proposal" | "adjustment">): CorrectionValues {
  return { ...item.proposal, ...(item.adjustment ?? {}) };
}

export function isDecided(status: CorrectionItemStatus): boolean {
  return status !== "open";
}

export function isTaken(status: CorrectionItemStatus): boolean {
  return status === "accepted" || status === "adjusted" || status === "done";
}

/** Punkte, die sich direkt übernehmen lassen (nicht „Etwas anderes“). */
export function isAutomatic(kind: CorrectionKind): boolean {
  return kind !== "other";
}

/** Gruppiert die Punkte nach Korrekturwunsch (neuester zuerst, Punkte in Reihenfolge). */
export function groupCorrectionCases(items: readonly CorrectionItem[]): CorrectionCase[] {
  const cases = new Map<string, CorrectionCase>();
  for (const i of items) {
    let c = cases.get(i.comment_id);
    if (!c) {
      c = {
        comment_id: i.comment_id,
        document_id: i.document_id,
        document_kind: i.document_kind,
        document_number: i.document_number,
        document_version: i.document_version,
        document_status: i.document_status,
        document_gross: i.document_gross,
        trainer_id: i.trainer_id,
        trainer_name: i.trainer_name,
        body: i.comment_body,
        created_at: i.comment_created_at,
        resolved_at: i.comment_resolved_at,
        resolved_by_name: i.resolved_by_name,
        replaced_by_number: i.replaced_by_number,
        replaced_by_version: i.replaced_by_version,
        replaced_by_gross: i.replaced_by_gross,
        replaced_at: i.replaced_at,
        items: [],
      };
      cases.set(i.comment_id, c);
    }
    c.items.push(i);
  }
  return [...cases.values()]
    .map((c) => ({ ...c, items: [...c.items].sort((a, b) => a.position - b.position) }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// ─────────────────────────────────────────────────────────────────
// Trainer:in
// ─────────────────────────────────────────────────────────────────

export async function getBillingCorrectionOptions(documentId: string): Promise<CorrectionOptions> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_correction_options", {
    target_document_id: documentId,
  });
  if (error) throw error;
  const o = data as CorrectionOptions;
  return {
    ...o,
    contract: o.contract ? { ...o.contract, rate_amount: num(o.contract.rate_amount) } : null,
    lines: (o.lines ?? []).map((l) => ({ ...l, fee: num(l.fee) })),
    slots: o.slots ?? [],
    studios: o.studios ?? [],
    course_types: o.course_types ?? [],
    colleagues: o.colleagues ?? [],
  };
}

export async function requestBillingCorrection(params: {
  documentId: string;
  body: string;
  items: CorrectionItemInput[];
}): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("request_billing_correction", {
    target_document_id: params.documentId,
    p_body: params.body.trim(),
    p_items: params.items,
  });
  if (error) throw error;
  return data as string;
}

export async function getMyBillingCorrectionHistory(): Promise<MyCorrectionCase[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_billing_correction_history");
  if (error) throw error;
  return ((data ?? []) as MyCorrectionCase[]).map((c) => ({
    ...c,
    document_gross: num(c.document_gross),
    new_document_gross: num(c.new_document_gross),
    items: c.items ?? [],
  }));
}

// ─────────────────────────────────────────────────────────────────
// Admins
// ─────────────────────────────────────────────────────────────────

export async function getBillingCorrectionItems(companyId: string, month: string): Promise<CorrectionItem[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_correction_items", {
    target_company_id: companyId,
    p_month: monthParam(month),
  });
  if (error) throw error;
  return ((data ?? []) as CorrectionItem[]).map((i) => ({
    ...i,
    document_net: num(i.document_net),
    document_gross: num(i.document_gross),
    other_amount: num(i.other_amount),
    amount_delta: num(i.amount_delta),
    replaced_by_gross: num(i.replaced_by_gross),
    proposal: i.proposal ?? {},
    before: i.before ?? {},
  }));
}

export async function applyBillingCorrectionItem(params: {
  itemId: string;
  overrides?: CorrectionOverrides | null;
  strikeOther?: boolean | null;
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("apply_billing_correction_item", {
    p_item_id: params.itemId,
    p_overrides: params.overrides ?? null,
    p_strike_other: params.strikeOther ?? null,
  });
  if (error) throw error;
}

export async function rejectBillingCorrectionItem(itemId: string, note: string | null): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("reject_billing_correction_item", {
    p_item_id: itemId,
    p_note: note?.trim() || null,
  });
  if (error) throw error;
}

export async function markBillingCorrectionItemDone(itemId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("mark_billing_correction_item_done", { p_item_id: itemId });
  if (error) throw error;
}

export async function reopenBillingCorrectionItem(itemId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("reopen_billing_correction_item", { p_item_id: itemId });
  if (error) throw error;
}

/** „Fertig“: Korrekturwunsch abschließen. approved = Beleg unverändert freigegeben. */
export async function finishBillingCorrection(commentId: string): Promise<{ approved: boolean }> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("finish_billing_correction", { p_comment_id: commentId });
  if (error) throw error;
  return { approved: Boolean((data as { approved?: boolean } | null)?.approved) };
}

/** Bekannte Fehlercodes der Korrektur-RPCs → Schlüssel für t.corrections.errors. */
export const CORRECTION_ERROR_CODES = [
  "strike_decision_required",
  "item_not_open",
  "item_manual",
  "item_not_manual",
  "items_open",
  "correction_items_applied",
  "plan_course_locked",
  "session_changed",
  "trainer_not_cleared",
  "already_logged",
  "course_type_required",
  "invalid_time_range",
  "invalid_rate_amount",
  "invalid_employment_type",
  "invalid_override",
  "document_paid",
  "date_not_in_month",
  "slot_date_mismatch",
  "session_not_on_document",
  "nothing_changed",
  "note_required",
  "comment_required",
  "comment_too_long",
  "too_many_items",
  "invalid_substitute",
  "invalid_participant_count",
  "studio_not_found",
  "contract_not_found",
  "month_invoiced",
  "not_authorized",
  "document_not_correctable",
] as const;

export type CorrectionErrorCode = (typeof CORRECTION_ERROR_CODES)[number] | "generic";

export function correctionErrorCode(error: unknown): CorrectionErrorCode {
  const message =
    error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error ?? "");
  return CORRECTION_ERROR_CODES.find((code) => message.includes(code)) ?? "generic";
}
