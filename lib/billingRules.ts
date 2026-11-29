import { createClient } from "@/lib/supabase/client";

/**
 * Abrechnungs-Bausteine je Company (Migration 20261129160000_billing_blocks.sql):
 * Abzugszeile, Rundung, Provision nach Teilnehmerzahl, Kurskoordinations-Pauschale,
 * Auftraggeber-Konto. Nur Company-/Platform-Admins lesen und ändern (RLS).
 */

export interface BillingRules {
  company_id: string;
  deduction_enabled: boolean;
  deduction_label: string;
  deduction_amount: number;
  deduction_min_net: number;
  deduction_confirmed: boolean;
  deduction_confirmed_at: string | null;
  deduction_confirmed_by: string | null;
  /** Name der bestätigenden Person (nur zur Anzeige). */
  deduction_confirmed_by_name: string | null;
  round_45: boolean;
  provision_enabled: boolean;
  provision_amount: number;
  provision_wd_07_12: number;
  provision_wd_12_18: number;
  provision_wd_18_21: number;
  provision_wd_21_23: number;
  provision_weekend: number;
  coordination_enabled: boolean;
  coordination_document: "own" | "line";
  payer_name: string | null;
  payer_iban: string | null;
  payer_bic: string | null;
}

export type BillingRulesInput = Partial<
  Omit<
    BillingRules,
    "company_id" | "deduction_confirmed_at" | "deduction_confirmed_by" | "deduction_confirmed_by_name"
  >
>;

/** Gleiche Standardwerte wie billing_rules_for() in der Datenbank. */
export function defaultBillingRules(companyId: string): BillingRules {
  return {
    company_id: companyId,
    deduction_enabled: false,
    deduction_label: "Verwaltungspauschale",
    deduction_amount: 0,
    deduction_min_net: 50,
    deduction_confirmed: false,
    deduction_confirmed_at: null,
    deduction_confirmed_by: null,
    deduction_confirmed_by_name: null,
    round_45: false,
    provision_enabled: false,
    provision_amount: 5,
    provision_wd_07_12: 25,
    provision_wd_12_18: 35,
    provision_wd_18_21: 35,
    provision_wd_21_23: 35,
    provision_weekend: 35,
    coordination_enabled: false,
    coordination_document: "own",
    payer_name: null,
    payer_iban: null,
    payer_bic: null,
  };
}

/** Höchstbetrag der Abzugszeile (class-y-Gebühr je aktiver freiberuflicher Person). */
export const DEDUCTION_MAX = 4;

const NUMERIC_KEYS = [
  "deduction_amount",
  "deduction_min_net",
  "provision_amount",
  "provision_wd_07_12",
  "provision_wd_12_18",
  "provision_wd_18_21",
  "provision_wd_21_23",
  "provision_weekend",
] as const;

export async function getBillingRules(companyId: string): Promise<BillingRules> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_billing_rules")
    .select("*")
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return defaultBillingRules(companyId);

  const row = data as Record<string, unknown>;
  const rules = { ...defaultBillingRules(companyId), ...row } as BillingRules;
  for (const key of NUMERIC_KEYS) rules[key] = Number(row[key] ?? rules[key]);

  if (rules.deduction_confirmed_by) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", rules.deduction_confirmed_by)
      .maybeSingle();
    rules.deduction_confirmed_by_name = (profile as { full_name: string | null } | null)?.full_name ?? null;
  }
  return rules;
}

/** Speichert Teile der Regeln; fehlende Felder behalten ihren bisherigen Wert. */
export async function saveBillingRules(companyId: string, current: BillingRules, input: BillingRulesInput) {
  const supabase = createClient();
  const merged = { ...current, ...input };
  const { error } = await supabase.from("company_billing_rules").upsert({
    company_id: companyId,
    deduction_enabled: merged.deduction_enabled,
    deduction_label: merged.deduction_label,
    deduction_amount: merged.deduction_amount,
    deduction_min_net: merged.deduction_min_net,
    deduction_confirmed: merged.deduction_confirmed,
    round_45: merged.round_45,
    provision_enabled: merged.provision_enabled,
    provision_amount: merged.provision_amount,
    provision_wd_07_12: merged.provision_wd_07_12,
    provision_wd_12_18: merged.provision_wd_12_18,
    provision_wd_18_21: merged.provision_wd_18_21,
    provision_wd_21_23: merged.provision_wd_21_23,
    provision_weekend: merged.provision_weekend,
    coordination_enabled: merged.coordination_enabled,
    coordination_document: merged.coordination_document,
    payer_name: merged.payer_name,
    payer_iban: merged.payer_iban,
    payer_bic: merged.payer_bic,
  });
  if (error) throw error;
}

// ─────────────────────────────────────────────────────────────────
// Rechenregeln (gleiche Logik wie in der Datenbank, für Vorschau und Beispiele)
// ─────────────────────────────────────────────────────────────────

/** Mit Rundung zählen 45 bis 59 Minuten als volle Stunde, sonst anteilig. */
export function billingHours(minutes: number, round45: boolean): number {
  if (minutes <= 0) return 0;
  if (round45 && minutes % 60 >= 45) return Math.ceil(minutes / 60);
  return minutes / 60;
}

export type ProvisionWindow = "wd_07_12" | "wd_12_18" | "wd_18_21" | "wd_21_23" | "weekend";

export const PROVISION_WINDOWS: { key: ProvisionWindow; from: string; to: string }[] = [
  { key: "wd_07_12", from: "07:00", to: "12:00" },
  { key: "wd_12_18", from: "12:00", to: "18:00" },
  { key: "wd_18_21", from: "18:00", to: "21:00" },
  { key: "wd_21_23", from: "21:00", to: "23:00" },
];

/** Schwelle für einen Kursstart (isoWeekday 1 = Montag); null = außerhalb aller Fenster. */
export function provisionThreshold(rules: BillingRules, isoWeekday: number, start: string): number | null {
  if (isoWeekday >= 6) return rules.provision_weekend;
  const hhmm = start.slice(0, 5);
  const w = PROVISION_WINDOWS.find((x) => x.from <= hhmm && hhmm < x.to);
  return w ? rules[`provision_${w.key}` as const] : null;
}

/** Provision eines Kurses: Betrag je angefangene Stunde, wenn die Schwelle erreicht ist. */
export function provisionAmount(
  rules: BillingRules,
  isoWeekday: number,
  start: string,
  minutes: number,
  participants: number,
): number {
  const threshold = provisionThreshold(rules, isoWeekday, start);
  if (threshold == null || participants < threshold || minutes <= 0) return 0;
  return Math.ceil(minutes / 60) * rules.provision_amount;
}

/** Abzug einer Gutschrift (netto vor Abzug); 0, wenn aus oder unter der Mindestsumme. */
export function deductionFor(rules: BillingRules, netBefore: number): number {
  const on = rules.deduction_enabled && rules.deduction_confirmed && rules.deduction_amount > 0;
  if (!on || netBefore <= 0 || netBefore < rules.deduction_min_net) return 0;
  return Math.min(rules.deduction_amount, netBefore);
}

// ─────────────────────────────────────────────────────────────────
// Kurskoordinations-Pauschalen
// ─────────────────────────────────────────────────────────────────

export interface CoordinationFee {
  id: string;
  studio_id: string;
  trainer_id: string;
  amount: number;
}

export async function getCoordinationFees(companyId: string): Promise<CoordinationFee[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("studio_coordination_fees")
    .select("id, studio_id, trainer_id, amount")
    .eq("company_id", companyId)
    .order("created_at");
  if (error) throw error;
  return ((data ?? []) as CoordinationFee[]).map((f) => ({ ...f, amount: Number(f.amount) }));
}

export async function addCoordinationFee(
  companyId: string,
  input: { studioId: string; trainerId: string; amount: number },
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("studio_coordination_fees").insert({
    company_id: companyId,
    studio_id: input.studioId,
    trainer_id: input.trainerId,
    amount: input.amount,
  });
  if (error) throw error;
}

export async function deleteCoordinationFee(id: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("studio_coordination_fees").delete().eq("id", id);
  if (error) throw error;
}

// ─────────────────────────────────────────────────────────────────
// Vertragsoptionen (Personal-/Lieferantennummer, Provision, Gutschrift-Form)
// ─────────────────────────────────────────────────────────────────

export type CreditNoteForm = "list" | "summary";

export interface ContractBillingOptions {
  contract_id: string;
  trainer_id: string;
  personnel_number: string | null;
  supplier_number: string | null;
  provision_enabled: boolean;
  credit_note_form: CreditNoteForm;
  credit_note_label: string | null;
}

export async function getContractBillingOptions(companyId: string): Promise<ContractBillingOptions[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_contract_billing_options", {
    target_company_id: companyId,
  });
  if (error) throw error;
  return (data ?? []) as ContractBillingOptions[];
}

export async function setContractBillingOptions(input: {
  contractId: string;
  personnelNumber: string | null;
  supplierNumber: string | null;
  provisionEnabled: boolean;
  creditNoteForm: CreditNoteForm;
  creditNoteLabel: string | null;
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_contract_billing_options", {
    target_contract_id: input.contractId,
    p_personnel_number: input.personnelNumber,
    p_provision_enabled: input.provisionEnabled,
    p_credit_note_form: input.creditNoteForm,
    p_credit_note_label: input.creditNoteLabel,
    p_supplier_number: input.supplierNumber,
  });
  if (error) throw error;
}

/** Bekannte Fehlercodes → Schlüssel für t.billingBlocks.errors. */
export function billingBlocksErrorCode(error: unknown): string {
  const message =
    error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error ?? "");
  const known = [
    "invalid_iban",
    "invalid_bic",
    "credit_note_label_required",
    "studio_not_in_company",
    "not_authorized",
    "company_billing_rules_deduction_confirmed",
    "duplicate key",
  ];
  const hit = known.find((code) => message.includes(code));
  if (hit === "duplicate key") return "duplicate";
  if (hit === "company_billing_rules_deduction_confirmed") return "confirmation_required";
  return hit ?? "generic";
}
