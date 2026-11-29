import { createClient } from "@/lib/supabase/client";
import { t } from "@/i18n/de";

export const EMPLOYMENT_TYPES = ["freelancer", "minijob", "festangestellt"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export function isEmploymentType(value: unknown): value is EmploymentType {
  return typeof value === "string" && (EMPLOYMENT_TYPES as readonly string[]).includes(value);
}

/** Anzeigename; `null` = „Ungeklärt“ (nie ein Platzhalter wie „Freiberuflich“). */
export function employmentTypeLabel(type: string | null | undefined): string {
  if (!type) return t.contracts.employmentTypeUnresolved;
  return t.contracts.employmentTypes[type as EmploymentType] ?? type;
}

export type EmploymentTypeRequestStatus = "pending" | "approved" | "rejected" | "withdrawn";

export interface EmploymentTypeChangeRequest {
  id: string;
  contract_id: string;
  company_id: string;
  trainer_id: string;
  current_type: EmploymentType | null;
  requested_type: EmploymentType;
  note: string | null;
  status: EmploymentTypeRequestStatus;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

const REQUEST_COLUMNS =
  "id, contract_id, company_id, trainer_id, current_type, requested_type, note, status, decided_at, decision_note, created_at";

/** Firma: offene Änderungsanfragen (RLS: Firmen-Admins, Plattform-Admins, Kurskoordination). */
export async function getCompanyEmploymentTypeRequests(
  companyId: string,
): Promise<EmploymentTypeChangeRequest[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("employment_type_change_requests")
    .select(REQUEST_COLUMNS)
    .eq("company_id", companyId)
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as EmploymentTypeChangeRequest[];
}

/** Trainer:in: eigene Anfragen (neueste zuerst; RLS liefert nur eigene). */
export async function getMyEmploymentTypeRequests(
  userId: string,
): Promise<EmploymentTypeChangeRequest[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("employment_type_change_requests")
    .select(REQUEST_COLUMNS)
    .eq("trainer_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as EmploymentTypeChangeRequest[];
}

/** Firma: Beschäftigungsart direkt festlegen (`null` = ungeklärt). */
export async function setContractEmploymentType(input: {
  contractId: string;
  employmentType: EmploymentType | null;
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_contract_employment_type", {
    target_contract_id: input.contractId,
    p_employment_type: input.employmentType,
  });
  if (error) throw error;
}

/** Trainer:in: Änderung beantragen. Erst die Bestätigung der Firma ändert den Vertrag. */
export async function requestEmploymentTypeChange(input: {
  contractId: string;
  employmentType: EmploymentType;
  note?: string;
}): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("request_employment_type_change", {
    target_contract_id: input.contractId,
    p_employment_type: input.employmentType,
    p_note: input.note?.trim() || null,
  });
  if (error) throw error;
  return data as string;
}

export async function withdrawEmploymentTypeChange(requestId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("withdraw_employment_type_change", {
    target_request_id: requestId,
  });
  if (error) throw error;
}

/** Firma: Anfrage bestätigen (ändert den Vertrag) oder ablehnen. */
export async function decideEmploymentTypeChange(input: {
  requestId: string;
  approve: boolean;
  note?: string;
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("decide_employment_type_change", {
    target_request_id: input.requestId,
    p_approve: input.approve,
    p_note: input.note?.trim() || null,
  });
  if (error) throw error;
}

const ERROR_CODES = [
  "not_authorized",
  "contract_not_editable",
  "employment_type_unchanged",
  "employment_type_request_pending",
  "request_not_pending",
  "invalid_employment_type",
  "note_too_long",
] as const;

/** Bekannte Fehlercodes der RPCs auf einen deutschen Text abbilden. */
export function employmentTypeErrorMessage(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : String((error as { message?: string })?.message ?? error ?? "");
  const code = ERROR_CODES.find((c) => message.includes(c));
  return code ? t.employmentType.errors[code] : t.employmentType.errors.generic;
}
