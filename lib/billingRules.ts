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
  /** Bezeichnung der Zusammengefassten Gutschrift (coordination_document = "line"). */
  coordination_label: string;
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
    coordination_label: "Kurskoordination",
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
    coordination_label: merged.coordination_label,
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

// ─────────────────────────────────────────────────────────────────
// Provision: Zeitfenster und Kursformate (Migration 20261130210000_billing_settings_redesign.sql)
// ─────────────────────────────────────────────────────────────────

/** 'wd' = Mo–Fr, 'we' = Sa+So, 'all' = Mo–So, '1'–'7' = einzelner Tag (ISO, 1 = Montag). */
export type ProvisionDays = "wd" | "we" | "all" | "1" | "2" | "3" | "4" | "5" | "6" | "7";
export const PROVISION_DAYS: ProvisionDays[] = ["wd", "we", "all", "1", "2", "3", "4", "5", "6", "7"];

export interface ProvisionRule {
  id: string;
  kind: "window" | "format";
  days: ProvisionDays | null;
  /** "HH:MM"; beide null = ganztags */
  start_time: string | null;
  end_time: string | null;
  course_type_id: string | null;
  /** Schwelle für alle Studios; bei Formaten optional. */
  threshold: number | null;
  position: number;
  /** Abweichende Schwellen je Studio. */
  studios: Record<string, number>;
}

const hhmm = (v: string | null) => (v ? v.slice(0, 5) : null);

export async function getProvisionRules(companyId: string): Promise<ProvisionRule[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_provision_rules")
    .select("id, kind, days, start_time, end_time, course_type_id, threshold, position, company_provision_rule_studios(studio_id, threshold)")
    .eq("company_id", companyId)
    .order("position")
    .order("created_at");
  if (error) throw error;
  type Row = Omit<ProvisionRule, "studios"> & {
    company_provision_rule_studios: { studio_id: string; threshold: number }[] | null;
  };
  return ((data ?? []) as unknown as Row[]).map(({ company_provision_rule_studios, ...r }) => ({
    ...r,
    start_time: hhmm(r.start_time),
    end_time: hhmm(r.end_time),
    threshold: r.threshold == null ? null : Number(r.threshold),
    studios: Object.fromEntries((company_provision_rule_studios ?? []).map((s) => [s.studio_id, Number(s.threshold)])),
  }));
}

export interface ProvisionRuleInput {
  id?: string;
  kind: "window" | "format";
  days?: ProvisionDays | null;
  start_time?: string | null;
  end_time?: string | null;
  course_type_id?: string | null;
  threshold: number | null;
  position?: number;
  studios: Record<string, number | null>;
}

/** Legt eine Regel an oder ändert sie, inklusive der Schwellen je Studio. */
export async function saveProvisionRule(companyId: string, input: ProvisionRuleInput): Promise<string> {
  const supabase = createClient();
  const row = {
    company_id: companyId,
    kind: input.kind,
    days: input.kind === "window" ? input.days ?? "wd" : null,
    start_time: input.kind === "window" ? input.start_time || null : null,
    end_time: input.kind === "window" ? input.end_time || null : null,
    course_type_id: input.kind === "format" ? input.course_type_id ?? null : null,
    threshold: input.threshold,
    ...(input.position != null ? { position: input.position } : {}),
  };
  let id = input.id;
  if (id) {
    const { error } = await supabase.from("company_provision_rules").update(row).eq("id", id);
    if (error) throw error;
  } else {
    const { data, error } = await supabase.from("company_provision_rules").insert(row).select("id").single();
    if (error) throw error;
    id = (data as { id: string }).id;
  }
  const keep = Object.entries(input.studios).filter(([, v]) => v != null) as [string, number][];
  const drop = Object.entries(input.studios).filter(([, v]) => v == null).map(([k]) => k);
  if (keep.length) {
    const { error } = await supabase
      .from("company_provision_rule_studios")
      .upsert(keep.map(([studio_id, threshold]) => ({ rule_id: id, studio_id, threshold })));
    if (error) throw error;
  }
  if (drop.length) {
    const { error } = await supabase
      .from("company_provision_rule_studios")
      .delete()
      .eq("rule_id", id)
      .in("studio_id", drop);
    if (error) throw error;
  }
  return id!;
}

export async function deleteProvisionRule(id: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("company_provision_rules").delete().eq("id", id);
  if (error) throw error;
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
    "course_type_not_in_company",
    "company_provision_rules_times",
    "not_authorized",
    "company_billing_rules_deduction_confirmed",
    "duplicate key",
  ];
  const hit = known.find((code) => message.includes(code));
  if (hit === "duplicate key") return "duplicate";
  if (hit === "company_billing_rules_deduction_confirmed") return "confirmation_required";
  return hit ?? "generic";
}
