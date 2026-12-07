import { createClient } from "@/lib/supabase/client";

/**
 * class-y-Rechnungen an die Companies (Nutzungsgebühr). Ausstellen nur Plattform-Admins,
 * lesen zusätzlich Company-Admins (später Buchhaltung). Siehe Migration 20261129211000.
 */

export type PlatformInvoiceLineKey =
  | "base"
  | "extra_studios"
  | "freelancers"
  | "employees"
  | "employees_statement"
  | "adjustment"
  | "discount";

/** Personenart einer Nachberechnung (Migration 20261207210000). */
export type PlatformInvoiceAdjustmentKind = "freelancers" | "employees" | "employees_statement";

export interface PlatformInvoiceLine {
  key: PlatformInvoiceLineKey;
  label?: string;
  percent?: number;
  /** Rabattzeile: gilt nur für die Grundgebühr. */
  base_only?: boolean;
  /** Nachberechnung: nachträglich aktive Personen eines früher abgerechneten Monats. */
  person_kind?: PlatformInvoiceAdjustmentKind;
  period_month?: string;
  adjusts_invoice_id?: string;
  adjusts_number?: string;
  /** Schon berechnet (Rechnung + frühere Nachberechnungen) und Stand heute. */
  billed?: number;
  current?: number;
  quantity: number;
  unit_price: number;
  amount: number;
}

export interface PlatformInvoiceParty {
  name: string;
  street: string | null;
  house_number: string | null;
  postal_code: string | null;
  city: string | null;
  country: string | null;
}

export interface PlatformInvoiceIssuerSnapshot extends PlatformInvoiceParty {
  business_name: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  tax_number: string | null;
  vat_id: string | null;
  small_business: boolean;
  account_holder: string | null;
  iban: string | null;
  bic: string | null;
  bank_name: string | null;
  payment_days: number;
}

export interface PlatformInvoiceRecipientSnapshot extends PlatformInvoiceParty {
  display_name: string;
  vat_id: string | null;
  studio_code: string | null;
  invoice_email: string | null;
}

export interface PlatformInvoiceCounts {
  studios: number;
  freelancers: number;
  employees: number;
  /** Davon Angestellte mit Tätigkeitsnachweis (Preis wie eine Gutschrift); fehlt bei älteren Rechnungen. */
  employees_statement?: number;
}

export interface PlatformInvoiceSnapshot {
  issuer: PlatformInvoiceIssuerSnapshot;
  recipient: PlatformInvoiceRecipientSnapshot;
  period_from: string;
  period_to: string;
  counts: PlatformInvoiceCounts;
  lines: PlatformInvoiceLine[];
  subtotal: number;
  discount: number;
  net: number;
  vat: number;
  total: number;
  cancels_number?: string;
  cancels_issue_date?: string;
  /** Nur bei Rechnungen mit aktivem SEPA-Mandat (Migration 20261130170000). */
  payment?: PlatformInvoiceSepaPayment;
}

export interface PlatformInvoiceSepaPayment {
  method: "sepa_debit";
  mandate_reference: string;
  mandate_signed_at: string;
  creditor_id: string;
  account_holder: string;
  iban_masked: string;
  debit_date: string;
}

export type PlatformInvoiceStatus = "issued" | "paid" | "cancelled";

export interface PlatformInvoice {
  id: string;
  company_id: string | null;
  kind: "invoice" | "cancellation";
  number: string;
  period_month: string;
  issue_date: string;
  due_date: string;
  status: PlatformInvoiceStatus;
  cancels_id: string | null;
  net: number;
  total: number;
  snapshot: PlatformInvoiceSnapshot;
  paid_on: string | null;
  cancelled_at: string | null;
  created_at: string;
}

export type PlatformInvoiceProblem =
  | "issuer_incomplete"
  | "recipient_address_incomplete"
  | "recipient_code_missing"
  | "pricing_missing"
  | "before_billing_start"
  | "month_in_future"
  | "month_not_finished"
  | "already_issued";

/** Kurzform einer Rechnung in der Vorschau (bestehende bzw. zuletzt stornierte). */
export interface PlatformInvoiceRef {
  id: string;
  number: string;
  issue_date: string;
  status: PlatformInvoiceStatus;
  total: number;
  counts: PlatformInvoiceCounts;
  lines: PlatformInvoiceLine[];
}

export interface PlatformInvoicePreview {
  company_id: string;
  period_month: string;
  period_from: string;
  period_to: string;
  pricing_configured: boolean;
  billing_start: string | null;
  counts: PlatformInvoiceCounts;
  lines: PlatformInvoiceLine[];
  subtotal: number;
  discount: number;
  net: number;
  total: number;
  problems: PlatformInvoiceProblem[];
  existing_invoice_id: string | null;
  existing_invoice_number: string | null;
  /** Gültige Rechnung für den Monat (dann ist der Monat gesperrt). */
  existing_invoice: PlatformInvoiceRef | null;
  /** Zuletzt stornierte Rechnung für den Monat, zum Vergleich vor der Neuausstellung. */
  previous_invoice: PlatformInvoiceRef | null;
}

export interface PlatformInvoiceOverviewRow {
  company_id: string;
  company_name: string;
  studio_code: string | null;
  pricing_configured: boolean;
  preview_total: number;
  freelancers: number;
  employees: number;
  studios: number;
  invoice_id: string | null;
  invoice_number: string | null;
  invoice_status: PlatformInvoiceStatus | null;
  invoice_total: number | null;
  open_requests: number;
}

export type CorrectionRequestStatus = "open" | "done" | "declined";

/** Korrektur anfragen: Company-Admin bittet um Korrektur einer ausgestellten Rechnung. */
export interface PlatformInvoiceCorrectionRequest {
  id: string;
  invoice_id: string;
  company_id: string | null;
  message: string;
  status: CorrectionRequestStatus;
  response: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface PlatformInvoiceIssuer {
  name: string;
  business_name: string | null;
  street: string | null;
  house_number: string | null;
  postal_code: string | null;
  city: string | null;
  country: string;
  email: string | null;
  phone: string | null;
  website: string | null;
  tax_number: string | null;
  vat_id: string | null;
  small_business: boolean;
  account_holder: string | null;
  iban: string | null;
  bic: string | null;
  bank_name: string | null;
  number_prefix: string;
  payment_days: number;
  creditor_id: string | null;
  /** Rechnungsnummer als Vorlage, z. B. CY-{FK}-{YYYY}-{MM}; Storno/Korrektur hängen an der Originalnummer. */
  number_template?: string;
  cancellation_template?: string;
  correction_template?: string;
  issue_date_mode?: "last" | "first" | "created";
  /** Standard-Freigrenze für Freiberufliche (Netto vor Abzug), je Firma überschreibbar. */
  freelancer_min_net?: number;
}

export interface PlatformNumberSettings {
  number_template: string;
  cancellation_template: string;
  correction_template: string;
  issue_date_mode: "last" | "first" | "created";
  freelancer_min_net: number;
}

export interface CompanyPlatformPricing {
  company_id: string;
  base_fee: number;
  extra_studio_fee: number;
  /** Ab dieser Studio-Nummer kostet jedes weitere Studio nichts; null = kein Deckel. */
  free_studios_from: number | null;
  freelancer_fee: number;
  employee_fee: number;
  /** Eigene Freigrenze (Netto vor Abzug) für Freiberufliche; null = Plattform-Standard, 0 = keine Grenze. */
  freelancer_min_net: number | null;
  billing_start: string;
  discount_label: string;
  discount_percent: number;
  discount_until: string | null;
  /** Erster Rabatt nur auf die Grundgebühr statt auf alle Positionen. */
  discount_base_only: boolean;
  followup_discount_label: string;
  followup_discount_percent: number;
}

/** Listenpreise laut Pricing-Entscheidung vom 29.11.2026 (weiteres Studio seit 03.12.2026: 9 €), als Vorschlag im Formular. */
export const DEFAULT_PRICING = {
  base_fee: 22,
  extra_studio_fee: 9,
  /** Ab dem 10. Studio kostenlos (seit 03.12.2026). */
  free_studios_from: 10,
  freelancer_fee: 2.5,
  employee_fee: 1.25,
  freelancer_min_net: 50,
  discount_label: "Beta-Rabatt",
  discount_percent: 0,
  discount_until: null,
  discount_base_only: false,
  followup_discount_label: "Gründungskunden-Rabatt",
  followup_discount_percent: 0,
} as const;

const num = (v: unknown) => (v == null ? 0 : Number(v));

function normalizeInvoice(row: PlatformInvoice): PlatformInvoice {
  return { ...row, net: num(row.net), total: num(row.total) };
}

/** Fehlercode aus einer RPC-Exception (raise exception '<code>'). */
export function platformInvoiceErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : (error as { message?: string })?.message ?? "";
  const match = /^[a-z_]+$/.exec(message.trim());
  return match ? match[0] : "generic";
}

// ─── Lesen (Company) ─────────────────────────────────────────────

export async function getCompanyPlatformInvoices(companyId: string): Promise<PlatformInvoice[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_platform_invoices", { p_company_id: companyId });
  if (error) throw error;
  return ((data ?? []) as PlatformInvoice[]).map(normalizeInvoice);
}

/** Eigene Preise der Firma mit aktuell gültigem Rabatt (nur lesend, Company-Admins und Buchhaltung). */
export interface CompanyPricingSummary {
  configured: boolean;
  base_fee: number;
  extra_studio_fee: number;
  /** Ab dieser Studio-Nummer kostet jedes weitere Studio nichts; null = kein Deckel. */
  free_studios_from: number | null;
  freelancer_fee: number;
  employee_fee: number;
  /** Freigrenze (Netto vor Abzug) für Freiberufliche; 0 = keine Grenze. */
  freelancer_min_net: number;
  billing_start: string | null;
  /** Aktuell gültiger Rabatt in Prozent (0 = keiner). */
  discount_percent: number;
  discount_label: string | null;
  /** Letzter Monat des Rabatts (Monatserster) oder null (unbefristet bzw. kein Rabatt). */
  discount_until: string | null;
  /** Aktueller Rabatt gilt nur für die Grundgebühr. */
  discount_base_only: boolean;
  /** Rabatt nach discount_until. */
  followup_discount_percent: number;
}

export async function getCompanyPricingSummary(companyId: string): Promise<CompanyPricingSummary> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_platform_pricing", { p_company_id: companyId });
  if (error) throw error;
  const r = data as CompanyPricingSummary;
  return {
    ...r,
    base_fee: Number(r.base_fee),
    extra_studio_fee: Number(r.extra_studio_fee),
    free_studios_from: r.free_studios_from == null ? null : Number(r.free_studios_from),
    freelancer_fee: Number(r.freelancer_fee),
    employee_fee: Number(r.employee_fee),
    freelancer_min_net: Number(r.freelancer_min_net ?? DEFAULT_PRICING.freelancer_min_net),
    discount_percent: Number(r.discount_percent ?? 0),
    discount_base_only: Boolean(r.discount_base_only),
    followup_discount_percent: Number(r.followup_discount_percent ?? 0),
  };
}

/** Preis nach Rabatt, auf Cent gerundet. */
export function discountedFee(fee: number, percent: number): number {
  return Math.round(fee * (100 - percent)) / 100;
}

/** Rabatt-Prozent einer ausgestellten Rechnung (Rabattzeile im Snapshot), sonst null. */
export function invoiceDiscountPercent(invoice: Pick<PlatformInvoice, "snapshot">): number | null {
  const line = invoice.snapshot?.lines?.find((l) => l.key === "discount");
  return line ? Number(line.percent ?? 0) : null;
}

/**
 * Offene Nachberechnung der Company: aktive Personen, die nach dem Ausstellen in schon abgerechneten
 * Monaten dazukamen und mit der nächsten Rechnung berechnet werden (Migration 20261207210000).
 */
export async function getCompanyPlatformInvoiceAdjustments(companyId: string): Promise<PlatformInvoiceLine[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_platform_invoice_adjustments", {
    p_company_id: companyId,
  });
  if (error) throw error;
  return ((data ?? []) as PlatformInvoiceLine[]).map((l) => ({
    ...l,
    quantity: Number(l.quantity),
    unit_price: Number(l.unit_price),
    amount: Number(l.amount),
  }));
}

/** Voraussichtliche Rechnung für den laufenden Monat (Stand heute), für die Company selbst. */
export interface PlatformInvoiceEstimate {
  period_month: string;
  pricing_configured: boolean;
  lines: PlatformInvoiceLine[];
  total: number;
}

export async function getCompanyPlatformInvoiceEstimate(companyId: string): Promise<PlatformInvoiceEstimate> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_platform_invoice_estimate", { p_company_id: companyId });
  if (error) throw error;
  const e = data as PlatformInvoiceEstimate;
  return {
    ...e,
    total: Number(e.total ?? 0),
    lines: (e.lines ?? []).map((l) => ({
      ...l,
      quantity: Number(l.quantity),
      unit_price: Number(l.unit_price),
      amount: Number(l.amount),
    })),
  };
}

// ─── Plattform-Admin ─────────────────────────────────────────────

export async function getAllPlatformInvoices(): Promise<PlatformInvoice[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("platform_invoices")
    .select("*")
    .order("issue_date", { ascending: false })
    .order("number", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as PlatformInvoice[]).map(normalizeInvoice);
}

export async function getPlatformInvoiceOverview(month: string): Promise<PlatformInvoiceOverviewRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_platform_invoice_overview", { p_month: month });
  if (error) throw error;
  return ((data ?? []) as PlatformInvoiceOverviewRow[]).map((r) => ({
    ...r,
    preview_total: num(r.preview_total),
    invoice_total: r.invoice_total == null ? null : num(r.invoice_total),
    open_requests: num(r.open_requests),
  }));
}

export async function getPlatformInvoicePreview(companyId: string, month: string): Promise<PlatformInvoicePreview> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_platform_invoice_preview", {
    p_company_id: companyId,
    p_month: month,
  });
  if (error) throw error;
  const preview = data as PlatformInvoicePreview;
  const ref = (r: PlatformInvoiceRef | null | undefined) => (r ? { ...r, total: num(r.total) } : null);
  return {
    ...preview,
    total: num(preview.total),
    existing_invoice: ref(preview.existing_invoice),
    previous_invoice: ref(preview.previous_invoice),
  };
}

export async function issuePlatformInvoice(companyId: string, month: string): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("issue_platform_invoice", {
    p_company_id: companyId,
    p_month: month,
  });
  if (error) throw error;
  return data as string;
}

export async function cancelPlatformInvoice(invoiceId: string): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("cancel_platform_invoice", { p_invoice_id: invoiceId });
  if (error) throw error;
  return data as string;
}

/** Storno und sofortige Neuausstellung mit aktuellen Daten und Preisen. Gibt die neue Rechnung zurück. */
export async function reissuePlatformInvoice(invoiceId: string): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("reissue_platform_invoice", { p_invoice_id: invoiceId });
  if (error) throw error;
  return data as string;
}

// ─── Korrektur anfragen ────────────────────────────────────────────────

/** Anfragen lesen (RLS: Plattform-Admin alle, Company-Admin/Buchhaltung die eigenen). */
export async function getCorrectionRequests(companyId?: string): Promise<PlatformInvoiceCorrectionRequest[]> {
  const supabase = createClient();
  let query = supabase
    .from("platform_invoice_correction_requests")
    .select("id, invoice_id, company_id, message, status, response, created_at, resolved_at")
    .order("created_at", { ascending: false });
  if (companyId) query = query.eq("company_id", companyId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as PlatformInvoiceCorrectionRequest[];
}

export async function requestPlatformInvoiceCorrection(invoiceId: string, message: string): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("request_platform_invoice_correction", {
    p_invoice_id: invoiceId,
    p_message: message,
  });
  if (error) throw error;
  return data as string;
}

export async function resolvePlatformInvoiceCorrection(
  requestId: string,
  status: Exclude<CorrectionRequestStatus, "open">,
  response: string | null,
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("resolve_platform_invoice_correction", {
    p_request_id: requestId,
    p_status: status,
    p_response: response,
  });
  if (error) throw error;
}

export async function setPlatformInvoicePaid(invoiceId: string, paidOn: string | null): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_platform_invoice_paid", {
    p_invoice_id: invoiceId,
    p_paid_on: paidOn,
  });
  if (error) throw error;
}

export async function getPlatformInvoiceIssuer(): Promise<PlatformInvoiceIssuer | null> {
  const supabase = createClient();
  const { data, error } = await supabase.from("platform_invoice_issuer").select("*").maybeSingle();
  if (error) throw error;
  return data as PlatformInvoiceIssuer | null;
}

export async function savePlatformInvoiceIssuer(input: PlatformInvoiceIssuer): Promise<void> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("platform_invoice_issuer")
    .upsert({ id: true, ...input, updated_at: new Date().toISOString(), updated_by: user?.id ?? null });
  if (error) throw error;
}

/** Nummern, Rechnungsdatum und Freigrenze-Standard der class-y-Rechnungen (nur diese Spalten). */
export async function savePlatformNumberSettings(input: PlatformNumberSettings): Promise<void> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("platform_invoice_issuer")
    .update({ ...input, updated_at: new Date().toISOString(), updated_by: user?.id ?? null })
    .eq("id", true);
  if (error) throw error;
}

/** Firmen mit Kürzel (für die Prüfung „Kürzel fehlt/doppelt“ in den Plattform-Einstellungen). */
export async function getCompanyCodes(): Promise<{ id: string; name: string; studio_code: string | null }[]> {
  const supabase = createClient();
  const { data, error } = await supabase.from("companies").select("id, name, studio_code").order("name");
  if (error) throw error;
  return (data ?? []) as { id: string; name: string; studio_code: string | null }[];
}

export async function getCompanyPlatformPricing(companyId: string): Promise<CompanyPlatformPricing | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_platform_pricing")
    .select("*")
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as CompanyPlatformPricing;
  return {
    ...row,
    base_fee: num(row.base_fee),
    extra_studio_fee: num(row.extra_studio_fee),
    free_studios_from: row.free_studios_from == null ? null : num(row.free_studios_from),
    freelancer_fee: num(row.freelancer_fee),
    employee_fee: num(row.employee_fee),
    freelancer_min_net: row.freelancer_min_net == null ? null : num(row.freelancer_min_net),
    discount_percent: num(row.discount_percent),
    discount_base_only: Boolean(row.discount_base_only),
    followup_discount_percent: num(row.followup_discount_percent),
  };
}

export async function saveCompanyPlatformPricing(input: CompanyPlatformPricing): Promise<void> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("company_platform_pricing")
    .upsert({ ...input, updated_at: new Date().toISOString(), updated_by: user?.id ?? null });
  if (error) throw error;
}

/** "2026-12-01" → "2026-12" für <input type="month"> und zurück. */
export function monthInputValue(isoMonth: string | null | undefined): string {
  return isoMonth ? isoMonth.slice(0, 7) : "";
}

export function monthFromInput(value: string): string | null {
  return /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : null;
}

/** Gültige (nicht stornierte) Rechnung für einen Monat ("2026-11" oder "2026-11-01"). */
export function activeInvoiceForMonth(invoices: PlatformInvoice[] | undefined, month: string): PlatformInvoice | null {
  const key = month.slice(0, 7);
  return (
    invoices?.find((i) => i.kind === "invoice" && i.status !== "cancelled" && i.period_month.slice(0, 7) === key) ??
    null
  );
}

/** Wurde eine Änderung abgelehnt, weil der Monat schon von class-y abgerechnet ist? */
export function isMonthInvoicedError(error: unknown): boolean {
  const message = typeof error === "object" && error !== null ? (error as { message?: unknown }).message : error;
  return typeof message === "string" && message.includes("month_invoiced");
}

/** Rechnung wird per SEPA-Lastschrift eingezogen (Mandat beim Ausstellen aktiv). */
export function isSepaDebit(invoice: Pick<PlatformInvoice, "kind" | "snapshot">): boolean {
  return invoice.kind === "invoice" && invoice.snapshot?.payment?.method === "sepa_debit";
}

export function pdfFileName(invoice: Pick<PlatformInvoice, "number" | "kind">): string {
  return `${invoice.kind === "cancellation" ? "Stornorechnung" : "Rechnung"}_${invoice.number}.pdf`;
}

/** Absenderdaten vollständig? Gleiche Regel wie das Problem „issuer_incomplete“ in der DB. */
export function isPlatformInvoiceIssuerComplete(issuer: PlatformInvoiceIssuer | null | undefined): boolean {
  const has = (v: string | null | undefined) => !!v && v.trim() !== "";
  return (
    !!issuer &&
    has(issuer.name) &&
    has(issuer.street) &&
    has(issuer.postal_code) &&
    has(issuer.city) &&
    (has(issuer.tax_number) || has(issuer.vat_id))
  );
}

function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * Entwurf einer Rechnung aus der Vorschau, damit sie vor dem Erstellen als PDF angesehen werden
 * kann. Baut den Snapshot so nach, wie ihn issue_platform_invoice in der DB zusammensetzt
 * (platform_invoice_recipient / platform_invoice_issuer_snapshot); ohne Lastschrift-Hinweis.
 */
export function draftPlatformInvoice(
  preview: PlatformInvoicePreview,
  issuer: PlatformInvoiceIssuer | null,
  company: {
    name: string;
    legal_name?: string | null;
    street: string | null;
    house_number: string | null;
    postal_code: string | null;
    city: string | null;
    country: string | null;
    vat_id?: string | null;
    studio_code?: string | null;
    invoice_email?: string | null;
  },
  number: string,
  issueDate: string,
): PlatformInvoice {
  const paymentDays = issuer?.payment_days ?? 14;
  return {
    id: `draft:${preview.company_id}:${preview.period_month}`,
    company_id: preview.company_id,
    kind: "invoice",
    number,
    period_month: preview.period_month,
    issue_date: issueDate,
    due_date: addDaysISO(issueDate, paymentDays),
    status: "issued",
    cancels_id: null,
    net: Number(preview.net),
    total: Number(preview.total),
    paid_on: null,
    cancelled_at: null,
    created_at: issueDate,
    snapshot: {
      issuer: {
        name: issuer?.name ?? "",
        business_name: issuer?.business_name ?? null,
        street: issuer?.street ?? null,
        house_number: issuer?.house_number ?? null,
        postal_code: issuer?.postal_code ?? null,
        city: issuer?.city ?? null,
        country: issuer?.country ?? null,
        email: issuer?.email ?? null,
        phone: issuer?.phone ?? null,
        website: issuer?.website ?? null,
        tax_number: issuer?.tax_number ?? null,
        vat_id: issuer?.vat_id ?? null,
        small_business: issuer?.small_business ?? true,
        account_holder: issuer?.account_holder ?? issuer?.name ?? null,
        iban: issuer?.iban ?? null,
        bic: issuer?.bic ?? null,
        bank_name: issuer?.bank_name ?? null,
        payment_days: paymentDays,
      },
      recipient: {
        name: company.legal_name || company.name,
        display_name: company.name,
        street: company.street,
        house_number: company.house_number,
        postal_code: company.postal_code,
        city: company.city,
        country: company.country,
        vat_id: company.vat_id ?? null,
        studio_code: company.studio_code ?? null,
        invoice_email: company.invoice_email ?? null,
      },
      period_from: preview.period_from,
      period_to: preview.period_to,
      counts: preview.counts,
      lines: preview.lines,
      subtotal: Number(preview.subtotal),
      discount: Number(preview.discount),
      net: Number(preview.net),
      vat: 0,
      total: Number(preview.total),
    },
  };
}
