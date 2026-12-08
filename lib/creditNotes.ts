import { createClient } from "@/lib/supabase/client";
import { COMPANY_NUMBER_DEFAULTS, type IssueDateMode } from "@/lib/numberTemplates";

import { fillTemplate } from "@/lib/format";
import { t } from "@/i18n";

/**
 * Gutschriften (Freiberufler:innen), Stornogutschriften und Tätigkeitsnachweise (Angestellte).
 * Siehe Migration 20261126120000_credit_notes.sql.
 */

export type BillingDocumentKind = "credit_note" | "cancellation" | "statement";
export type BillingDocumentStatus =
  | "open"
  | "approved"
  | "auto_approved"
  | "correction_requested"
  | "cancelled"
  | "issued"
  | "superseded";
export type BillingChange = "new" | "unchanged" | "changed";
/** courses = Kurs-Gutschrift/Nachweis, coordination = eigene Gutschrift „Kurskoordination“. */
export type BillingPurpose = "courses" | "coordination";

/** Abrechnungs-Bausteine auf einem Beleg (snapshot.extras); leer = keine. */
export interface BillingExtras {
  provision?: { amount: number; count: number; hours: number; rate: number };
  coordination?: { studio_id: string; studio: string; amount: number }[];
  deduction?: { label: string; amount: number };
  summary?: { label: string; amount: number };
  /** Nachmeldungen aus früheren Monaten: Anzahl, frühestes Kursdatum, Monate (YYYY-MM). */
  late?: { count: number; from: string; months: string[]; amount?: number };
}
export type BillingSkipReason =
  | "contract_not_confirmed"
  | "no_active_contract"
  | "course_without_contract"
  | "name_missing"
  | "address_missing"
  | "iban_missing"
  | "tax_number_missing"
  | "consent_missing"
  | "employment_type_unresolved";

type NumberSettingKey =
  | "number_tpl_credit"
  | "number_tpl_coordination"
  | "number_tpl_statement"
  | "number_tpl_cancellation"
  | "number_tpl_correction"
  | "issue_date_mode";

export interface BillingSettings {
  company_id: string;
  mode: "manual" | "scheduled";
  run_day: number;
  review_days: number;
  employee_statements: boolean;
  payment_days: number;
  number_prefix: string;
  notify_document_ready: boolean;
  notify_review_reminder: boolean;
  notify_correction_request: boolean;
  /** Admins, die Korrekturwünsche per Mail bekommen; null = alle Firmen-Admins. */
  correction_admin_ids: string[] | null;
  /** Kurskoordinator:innen der betroffenen Studios bekommen die Mail auch. */
  correction_coordinators: boolean;
  /** "sequential" = GS-JJJJ-00001, "monthly" = G-Kürzel-JJJJ-MM-Lieferantennr. wie im Altsystem. */
  number_scheme: "sequential" | "monthly";
  /** Nummernkreise als Vorlagen mit Platzhaltern (siehe lib/numberTemplates.ts). */
  number_tpl_credit: string;
  number_tpl_coordination: string;
  number_tpl_statement: string;
  number_tpl_cancellation: string;
  number_tpl_correction: string;
  /** Ausstellungsdatum: Letzter des Monats, 1. des Folgemonats oder Tag der Erstellung. */
  issue_date_mode: IssueDateMode;
  billing_address_complete: boolean;
  can_edit: boolean;
}

export type BillingSettingsInput = Omit<BillingSettings, "company_id" | "billing_address_complete" | "can_edit">;

export interface BillingPreviewRow {
  trainer_id: string;
  trainer_name: string;
  kind: "credit_note" | "statement";
  purpose: BillingPurpose;
  extras: BillingExtras;
  employment_type: string | null;
  kleinunternehmer: boolean;
  course_count: number;
  minutes: number;
  net: number;
  vat: number;
  gross: number;
  current_document_id: string | null;
  current_number: string | null;
  current_status: BillingDocumentStatus | null;
  current_gross: number | null;
  change: BillingChange;
  changed_lines: number;
  skip_reasons: BillingSkipReason[];
}

export interface BillingDocumentListItem {
  id: string;
  studio_id: string | null;
  studio_name: string | null;
  trainer_id: string;
  trainer_name: string | null;
  kind: BillingDocumentKind;
  purpose: BillingPurpose;
  number: string | null;
  version: number;
  issue_date: string;
  status: BillingDocumentStatus;
  review_due: string | null;
  paid_at: string | null;
  /** Erstellt am/von (Name null = automatisch). */
  created_at: string;
  created_by_name: string | null;
  /** Bei storniert/ersetzt: wann und von wem das Storno bzw. die neue Version erstellt wurde. */
  changed_at: string | null;
  changed_by_name: string | null;
  /** Neue Version eines früheren (stornierten/ersetzten) Belegs. */
  is_replacement: boolean;
  net: number | null;
  vat: number | null;
  gross: number | null;
  course_count: number;
  open_comments: number;
  can_view_amounts: boolean;
}

export interface BillingComment {
  id: string;
  document_id: string;
  document_kind: BillingDocumentKind;
  document_number: string | null;
  document_version: number;
  trainer_name: string | null;
  kind: "correction_request" | "comment";
  body: string;
  created_at: string;
  resolved_at: string | null;
  resolved_by_name: string | null;
}

export interface MyBillingDocument {
  id: string;
  company_id: string;
  company_name: string;
  studio_name: string | null;
  month: string;
  kind: BillingDocumentKind;
  purpose: BillingPurpose;
  number: string | null;
  version: number;
  issue_date: string;
  status: BillingDocumentStatus;
  review_due: string | null;
  net: number;
  paid_at: string | null;
  extras: BillingExtras;
  gross: number;
  vat: number;
  course_count: number;
  replaces_number: string | null;
  last_comment: string | null;
}

export interface BillingLine {
  key: string;
  date: string;
  start: string;
  end: string;
  minutes: number;
  studio_id: string;
  studio: string;
  course: string;
  substitution: boolean;
  ad_hoc: boolean;
  rate_model: string | null;
  fee: number | null;
  /** Nur bei Provision: Teilnehmerzahl und Provision des Kurses. */
  participants?: number;
  provision?: number;
  /** Nachmeldung: Kurs aus einem früheren Monat. */
  late?: boolean;
}

export interface BillingAddress {
  name: string | null;
  street: string | null;
  house_number: string | null;
  postal_code: string | null;
  city: string | null;
  country: string | null;
}

/** Absender eines Belegs: Anschrift + Pflichtangaben für den Fuß (seit Dez. 2026, ältere Belege ohne). */
export interface BillingIssuer extends BillingAddress {
  legal_name?: string | null;
  legal_form?: string | null;
  registered_office?: string | null;
  register_court?: string | null;
  register_number?: string | null;
  managing_directors?: string | null;
  vat_id?: string | null;
  /** Rechnungs-E-Mail der Company (seit Migration 20261202001000, Buyer BT-49). */
  invoice_email?: string | null;
}

export interface BillingSnapshot {
  issuer: BillingIssuer;
  recipient: BillingAddress & {
    tax_number: string | null;
    vat_id: string | null;
    iban: string | null;
    kleinunternehmer: boolean;
    /** E-Mail der Trainer:in (seit Migration 20261202001000, Seller BT-34). */
    email?: string | null;
    /** Firmenname der Freelancer:in (seit Dez. 2026, nur Gutschriften, optional). */
    company_name?: string | null;
    /** Lieferantennummer aus dem Vertrag (seit Nov. 2026, ältere Belege ohne). */
    supplier_number?: string | null;
  };
  studio_name: string | null;
  employment_type: string | null;
  rate_model: string | null;
  rate_amount: number | null;
  consent_at: string | null;
  period_from: string;
  period_to: string;
  payment_due: string;
  payment_days: number;
  lines: BillingLine[];
  fixed_amount: number | null;
  course_count: number;
  minutes: number;
  replaces?: {
    number: string;
    issue_date: string;
    gross: number;
    cancellation_number: string;
    cancellation_date: string;
  };
  cancels?: { number: string; issue_date: string; paid?: boolean };
  /** Storno ohne neue Gutschrift (Migration 20261208150000) mit Grund. */
  standalone?: boolean;
  cancel_reason?: string;
  correction_request?: string | null;
  extras?: BillingExtras;
  purpose?: BillingPurpose;
}

export interface BillingDocument {
  id: string;
  kind: BillingDocumentKind;
  number: string | null;
  version: number;
  issue_date: string;
  status: BillingDocumentStatus;
  review_due: string | null;
  net: number;
  vat_rate: number;
  vat: number;
  gross: number;
  snapshot: BillingSnapshot;
}

export interface IssueResult {
  created: number;
  cancelled: number;
  statements: number;
  skipped: number;
}

export interface MyBillingDetails {
  tax_number: string | null;
  vat_id: string | null;
  iban: string | null;
  /** Firmenname (Firmierung) für Gutschriften, optional, nur Freelancer:innen. */
  company_name: string | null;
}

export interface ContractMasterDataInput {
  contractId: string;
  fullName: string;
  street: string;
  houseNumber: string;
  postalCode: string;
  city: string;
  iban: string;
  taxNumber: string | null;
  vatId: string | null;
  kleinunternehmer: boolean;
  consent: boolean;
  /** Wortlaut der Zustimmung (Fassung 2), wie angezeigt; wird mit Datum gespeichert. */
  consentText: string | null;
}

const toNumber = (v: unknown): number => Number(v ?? 0);
const toNullableNumber = (v: unknown): number | null => (v == null ? null : Number(v));

/** Erster Tag des Monats als YYYY-MM-01. */
function monthParam(month: string): string {
  return `${month.slice(0, 7)}-01`;
}

// ─────────────────────────────────────────────────────────────────
// IBAN (gleiche Prüfung wie is_valid_iban in der Datenbank)
// ─────────────────────────────────────────────────────────────────

export function normalizeIban(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isValidIban(value: string): boolean {
  const iban = normalizeIban(value);
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of rearranged) {
    const digits = /[0-9]/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

export function formatIban(value: string | null | undefined): string {
  return value ? normalizeIban(value).replace(/(.{4})/g, "$1 ").trim() : "";
}

// ─────────────────────────────────────────────────────────────────
// Vertrag annehmen / bestätigen, eigene Abrechnungsdaten
// ─────────────────────────────────────────────────────────────────

export async function acceptContractWithMasterData(input: ContractMasterDataInput): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("accept_contract_with_master_data", {
    target_contract_id: input.contractId,
    p_full_name: input.fullName,
    p_street: input.street,
    p_house_number: input.houseNumber,
    p_postal_code: input.postalCode,
    p_city: input.city,
    p_iban: normalizeIban(input.iban),
    p_tax_number: input.taxNumber,
    p_vat_id: input.vatId,
    p_kleinunternehmer: input.kleinunternehmer,
    p_credit_note_consent: input.consent,
    p_credit_note_consent_text: input.consent ? input.consentText : null,
  });
  if (error) throw error;
}

/** Neu zustimmen (Fassung 2) ohne Stammdaten-Formular. */
export async function acceptCreditNoteConsent(contractId: string, consentText: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("accept_credit_note_consent", {
    target_contract_id: contractId,
    p_consent_text: consentText,
  });
  if (error) throw error;
}

export async function confirmContract(contractId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("confirm_contract", { target_contract_id: contractId });
  if (error) throw error;
}

/** Eigene Steuer-/Bankdaten; bei „Als Person ansehen“ die der Person (IBAN dann gekürzt). */
export async function getMyBillingDetails(): Promise<MyBillingDetails> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_billing_details");
  if (error) throw error;
  return ((data ?? []) as MyBillingDetails[])[0] ?? { tax_number: null, vat_id: null, iban: null, company_name: null };
}

export async function saveMyBillingDetails(input: MyBillingDetails): Promise<void> {
  const supabase = createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) throw userError ?? new Error("not_authenticated");

  const { error } = await supabase.from("trainer_billing_details").upsert({
    user_id: user.id,
    tax_number: input.tax_number?.trim() || null,
    vat_id: input.vat_id?.trim() || null,
    iban: input.iban ? normalizeIban(input.iban) : null,
    company_name: input.company_name?.trim() || null,
  });
  if (error) throw error;
}

// ─────────────────────────────────────────────────────────────────
// Einstellungen
// ─────────────────────────────────────────────────────────────────

export async function getBillingSettings(companyId: string): Promise<BillingSettings> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_billing_settings", {
    target_company_id: companyId,
  });
  if (error) throw error;
  const row = (data as Omit<BillingSettings, "correction_admin_ids" | "correction_coordinators" | "number_scheme" | NumberSettingKey>[] | null)?.[0];
  if (!row) throw new Error("not_found");
  // Empfänger der Korrekturwunsch-Mails stehen nur in der Tabelle (RLS: Admins und Koordinator:innen).
  const { data: extra } = await supabase
    .from("company_billing_settings")
    .select(
      "correction_admin_ids, correction_coordinators, number_scheme, number_tpl_credit, number_tpl_coordination, number_tpl_statement, number_tpl_cancellation, number_tpl_correction, issue_date_mode",
    )
    .eq("company_id", companyId)
    .maybeSingle();
  const e = extra as Pick<BillingSettings, "correction_admin_ids" | "correction_coordinators" | "number_scheme" | NumberSettingKey> | null;
  return {
    ...row,
    correction_admin_ids: e?.correction_admin_ids ?? null,
    correction_coordinators: e?.correction_coordinators ?? true,
    number_scheme: e?.number_scheme ?? "sequential",
    number_tpl_credit: e?.number_tpl_credit ?? COMPANY_NUMBER_DEFAULTS.number_tpl_credit,
    number_tpl_coordination: e?.number_tpl_coordination ?? COMPANY_NUMBER_DEFAULTS.number_tpl_coordination,
    number_tpl_statement: e?.number_tpl_statement ?? COMPANY_NUMBER_DEFAULTS.number_tpl_statement,
    number_tpl_cancellation: e?.number_tpl_cancellation ?? COMPANY_NUMBER_DEFAULTS.number_tpl_cancellation,
    number_tpl_correction: e?.number_tpl_correction ?? COMPANY_NUMBER_DEFAULTS.number_tpl_correction,
    issue_date_mode: e?.issue_date_mode ?? "first",
  };
}

export async function saveBillingSettings(companyId: string, input: BillingSettingsInput): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("company_billing_settings").upsert({
    company_id: companyId,
    ...input,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

// ─────────────────────────────────────────────────────────────────
// Studio-Seite
// ─────────────────────────────────────────────────────────────────

/** Zähler „Abrechnung“ (Sidebar): je Monat, Belegart und Kategorie. Siehe Migration 20261201220000. */
export interface BillingPendingRow {
  month: string;
  kind: "credit_note" | "statement";
  /** new = neu zu erstellen, changed = Korrektur zu erstellen, request = offener Korrekturwunsch. */
  category: "new" | "changed" | "request";
  count: number;
}

export interface BillingPendingSummary {
  total: number;
  new: number;
  changed: number;
  request: number;
}

export async function getBillingPendingCount(companyId: string): Promise<BillingPendingRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_pending_count", { target_company_id: companyId });
  if (error) throw error;
  return ((data ?? []) as BillingPendingRow[]).map((r) => ({ ...r, count: Number(r.count) || 0 }));
}

export function summarizeBillingPending(rows: readonly BillingPendingRow[] | undefined): BillingPendingSummary {
  const sum = { total: 0, new: 0, changed: 0, request: 0 };
  for (const r of rows ?? []) {
    sum[r.category] += r.count;
    sum.total += r.count;
  }
  return sum;
}

export interface BillingMonthState {
  month: string;
  has_docs: boolean;
  is_open: boolean;
}

/**
 * Gebündelter Monatsstatus für die Abrechnung (useBillingMonth): eine RPC-Abfrage für alle
 * sichtbaren Monate. Fällt vor dem Einspielen der Migration 20261203120000 sauber auf die
 * Einzelabfragen zurück, damit der App-Deploy keine Lücke bis zum DB-Push hat.
 */
export async function getBillingMonthStates(
  companyId: string,
  months: string[],
  canPreview: boolean,
): Promise<BillingMonthState[]> {
  if (months.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_month_states", {
    target_company_id: companyId,
    p_months: months,
  });
  if (!error) {
    return (data ?? []) as BillingMonthState[];
  }
  if (error.code !== "PGRST202" && !error.message?.includes("get_billing_month_states")) {
    throw error;
  }
  // Fallback solange die Migration auf Prod noch nicht eingespielt ist.
  return Promise.all(
    months.map(async (month) => {
      const docs = await getBillingDocuments(companyId, month);
      const docOpen = docs.some(
        (d) =>
          d.kind === "credit_note" &&
          (d.status === "open" ||
            d.status === "correction_requested" ||
            ((d.status === "approved" || d.status === "auto_approved") && !d.paid_at)),
      );
      let previewOpen = false;
      if (canPreview && !docOpen) {
        const preview = await getBillingPreview({ companyId, month }).catch(() => []);
        previewOpen = preview.some(
          (r) => r.kind === "credit_note" && (r.skip_reasons.length > 0 || r.change === "new" || r.change === "changed"),
        );
      }
      return { month, has_docs: docs.length > 0, is_open: docOpen || previewOpen };
    }),
  );
}

export async function getBillingPreview(params: {
  companyId: string;
  month: string;
}): Promise<BillingPreviewRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_preview", {
    target_company_id: params.companyId,
    p_month: monthParam(params.month),
    // Belege gelten immer für die ganze Company.
    p_studio_id: null,
  });
  if (error) throw error;
  return ((data ?? []) as BillingPreviewRow[]).map((r) => ({
    ...r,
    net: toNumber(r.net),
    vat: toNumber(r.vat),
    gross: toNumber(r.gross),
    current_gross: toNullableNumber(r.current_gross),
    skip_reasons: r.skip_reasons ?? [],
    extras: r.extras ?? {},
  }));
}

export async function issueBillingDocuments(params: {
  companyId: string;
  month: string;
  /** Nur Gutschriften (Tab Freelancer) bzw. nur Nachweise (Tab Angestellte); ohne = beides. */
  kind?: "credit_note" | "statement";
  /** Nur neue Belege bzw. nur Korrekturen (Storno + neu / neue Version); ohne = beides. */
  change?: "new" | "changed";
}): Promise<IssueResult> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("issue_billing_documents", {
    target_company_id: params.companyId,
    p_month: monthParam(params.month),
    // Belege gelten immer für die ganze Company.
    p_studio_id: null,
    p_kind: params.kind ?? null,
    p_change: params.change ?? null,
  });
  if (error) throw error;
  return data as IssueResult;
}

/** PDF-Entwurf einer Vorschau-Zeile: dieselben Daten, die beim Erstellen in den Beleg kämen. */
export async function getBillingDraft(params: {
  companyId: string;
  month: string;
  trainerId: string;
  kind: "credit_note" | "statement";
  purpose: BillingPurpose;
}): Promise<BillingDocument> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_draft", {
    target_company_id: params.companyId,
    p_month: monthParam(params.month),
    p_trainer_id: params.trainerId,
    p_kind: params.kind,
    p_purpose: params.purpose,
  });
  if (error) throw error;
  const row = (data as Omit<BillingDocument, "id" | "number" | "version" | "issue_date" | "status" | "review_due">[] | null)?.[0];
  if (!row) throw new Error("not_found");
  return {
    ...row,
    id: "draft",
    number: t.creditNotes.draftNumber,
    version: 1,
    issue_date: new Date().toISOString().slice(0, 10),
    status: "open",
    review_due: null,
    net: toNumber(row.net),
    vat_rate: toNumber(row.vat_rate),
    vat: toNumber(row.vat),
    gross: toNumber(row.gross),
  };
}

export interface DeferResult {
  count: number;
  /** Monat (YYYY-MM-01), in dem die Kurse abgerechnet werden. */
  target_month: string;
}

/** „Auf nächste Gutschrift“: noch nicht abgerechnete Kurse der Person aus einem vergangenen Monat. */
/** Korrekturwunsch „Auf nächste Gutschrift“: nicht abgerechnete Kurse als Nachmeldung, Gutschrift wieder freigegeben. */
/** Gutschrift stornieren ohne neue Gutschrift (bezahlt: Verrechnung mit der nächsten Überweisung). */
export async function cancelBillingDocument(params: {
  documentId: string;
  reason: string;
}): Promise<{ cancellation_id: string; cancellation_number: string | null; paid: boolean }> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("cancel_billing_document", {
    target_document_id: params.documentId,
    p_reason: params.reason,
  });
  if (error) throw error;
  return data as { cancellation_id: string; cancellation_number: string | null; paid: boolean };
}

export async function deferBillingCorrection(documentId: string): Promise<DeferResult> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("defer_billing_correction", { target_document_id: documentId });
  if (error) throw error;
  return data as DeferResult;
}

export async function deferBillingCourses(params: {
  companyId: string;
  month: string;
  trainerId: string;
}): Promise<DeferResult> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("defer_billing_courses", {
    target_company_id: params.companyId,
    p_month: monthParam(params.month),
    p_trainer_id: params.trainerId,
  });
  if (error) throw error;
  return data as DeferResult;
}

/** Nachmeldungen im Monat zurücknehmen (solange sie auf keinem Beleg stehen). */
export async function undoBillingCourseDeferral(params: {
  companyId: string;
  month: string;
  trainerId: string;
}): Promise<number> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("undo_billing_course_deferral", {
    target_company_id: params.companyId,
    p_month: monthParam(params.month),
    p_trainer_id: params.trainerId,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function getBillingDocuments(companyId: string, month: string): Promise<BillingDocumentListItem[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_documents", {
    target_company_id: companyId,
    p_month: monthParam(month),
  });
  if (error) throw error;
  return ((data ?? []) as BillingDocumentListItem[]).map((d) => ({
    ...d,
    net: toNullableNumber(d.net),
    vat: toNullableNumber(d.vat),
    gross: toNullableNumber(d.gross),
  }));
}

export async function getBillingComments(companyId: string, month: string): Promise<BillingComment[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_comments", {
    target_company_id: companyId,
    p_month: monthParam(month),
  });
  if (error) throw error;
  return (data ?? []) as BillingComment[];
}

export async function resolveBillingComment(commentId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("resolve_billing_comment", { target_comment_id: commentId });
  if (error) throw error;
}

/** „Jetzt freigeben“: Admins geben eine Gutschrift in der Prüffrist frei. */
export async function adminApproveBillingDocument(documentId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("admin_approve_billing_document", {
    target_document_id: documentId,
  });
  if (error) throw error;
}

/**
 * Korrekturwunsch ablehnen: Gutschrift bleibt unverändert und wird freigegeben, die Trainer:in
 * bekommt eine Mail (optional mit Kommentar).
 */
export async function rejectBillingCorrectionRequest(documentId: string, comment: string | null): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("reject_billing_correction_request", {
    target_document_id: documentId,
    p_comment: comment?.trim() || null,
  });
  if (error) throw error;
}

// ─────────────────────────────────────────────────────────────────
// Trainer-Seite + PDF-Daten
// ─────────────────────────────────────────────────────────────────

export async function getMyBillingDocuments(): Promise<MyBillingDocument[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_billing_documents");
  if (error) throw error;
  return ((data ?? []) as MyBillingDocument[]).map((d) => ({
    ...d,
    gross: toNumber(d.gross),
    vat: toNumber(d.vat),
    net: toNumber(d.net),
    extras: d.extras ?? {},
  }));
}

export async function getBillingDocument(documentId: string): Promise<BillingDocument> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_document", {
    target_document_id: documentId,
  });
  if (error) throw error;
  const row = (data as BillingDocument[] | null)?.[0];
  if (!row) throw new Error("not_found");
  return {
    ...row,
    net: toNumber(row.net),
    vat_rate: toNumber(row.vat_rate),
    vat: toNumber(row.vat),
    gross: toNumber(row.gross),
  };
}

export async function approveBillingDocument(documentId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("approve_billing_document", {
    target_document_id: documentId,
  });
  if (error) throw error;
}

export async function commentBillingDocument(documentId: string, body: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("comment_billing_document", {
    target_document_id: documentId,
    p_body: body,
  });
  if (error) throw error;
}

/** Bekannte Fehlercodes aus der Datenbank → Schlüssel für t.creditNotes.errors. */
/** Fehlende Stammdaten als lesbare Liste, z. B. „IBAN fehlt, Anschrift fehlt“. */
export function masterDataGapLabels(gaps: readonly string[]): string {
  return gaps
    .map((gap) => t.creditNotes.skipReasons[gap as BillingSkipReason] ?? gap)
    .join(", ");
}

export function creditNoteErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error ?? "");
  const known = [
    "company_billing_address_missing",
    "month_not_finished",
    "not_authorized",
    "invalid_iban",
    "iban_missing",
    "tax_number_missing",
    "consent_missing",
    "address_missing",
    "name_missing",
    "master_data_incomplete",
    "contract_not_active",
    "document_not_found_or_not_open",
    "document_not_correctable",
    "comment_required",
    "contract_not_found_or_not_acceptable",
    "month_invoiced",
    "document_not_correction_requested",
    "nothing_to_defer",
    "document_not_cancellable",
    "reason_required",
  ];
  return known.find((code) => message.includes(code)) ?? "generic";
}

/**
 * Wortlaut der Zustimmung zum Gutschriftverfahren (Fassung 2) mit eingesetzter Firma und Prüffrist.
 * `text` wird genau so gespeichert, wie `intro` und `points` angezeigt werden.
 */
export function creditNoteConsentText(company: string, days: number): { intro: string; points: string[]; text: string } {
  const fill = (tpl: string) => fillTemplate(tpl, { company, days });
  const intro = fill(t.creditNotes.consentLabel);
  const points = t.creditNotes.consentPoints.map(fill);
  return { intro, points, text: [intro, ...points.map((p) => `• ${p}`)].join("\n") };
}
