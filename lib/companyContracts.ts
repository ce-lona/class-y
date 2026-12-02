import { createClient } from "@/lib/supabase/client";

/**
 * Vertragsablage (Migration 20261202150000_company_contracts): unterschriebene Kundenverträge
 * als PDF im privaten Bucket „company-contracts“. Hochladen, Bearbeiten, Ausblenden und Löschen
 * nur durch Plattform-Admins; Firmen-Admins sehen und laden herunter.
 */

export const COMPANY_CONTRACTS_BUCKET = "company-contracts";
/** Muss zur Bucket-Grenze in der Migration passen. */
export const CONTRACT_MAX_BYTES = 10 * 1024 * 1024;
/** Endgültig löschen ist nur so lange nach dem Hochladen möglich (siehe delete_company_contract). */
export const CONTRACT_DELETE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const CONTRACT_KINDS = ["service", "avv", "addendum", "other"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];

export type CompanyContract = {
  id: string;
  company_id: string;
  kind: ContractKind;
  title: string;
  signed_on: string;
  valid_from: string;
  valid_until: string | null;
  file_path: string;
  file_name: string;
  file_size: number;
  file_sha256: string;
  superseded_by: string | null;
  hidden_at: string | null;
  hidden_reason: string | null;
  uploaded_at: string;
};

export type ContractStatus = "hidden" | "superseded" | "expired" | "upcoming" | "valid";

/** Status für die Anzeige; `today` als ISO-Datum. */
export function contractStatus(c: CompanyContract, today: string): ContractStatus {
  if (c.hidden_at) return "hidden";
  if (c.superseded_by) return "superseded";
  if (c.valid_until && c.valid_until < today) return "expired";
  if (c.valid_from > today) return "upcoming";
  return "valid";
}

export function canDeleteContract(c: CompanyContract, now = Date.now()): boolean {
  return now - new Date(c.uploaded_at).getTime() < CONTRACT_DELETE_WINDOW_MS;
}

export type ContractFileError = "type" | "size";
export class ContractFileProblem extends Error {
  constructor(public readonly code: ContractFileError) {
    super(code);
  }
}

export function checkContractFile(file: File): ContractFileError | null {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return "type";
  if (file.size > CONTRACT_MAX_BYTES) return "size";
  return null;
}

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || Boolean(error.message?.includes("company_contracts"));
}

async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Alle für die Person sichtbaren Verträge einer Firma (RLS filtert ausgeblendete für Firmen-Admins). */
export async function getCompanyContracts(companyId: string): Promise<CompanyContract[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_contracts")
    .select(
      "id, company_id, kind, title, signed_on, valid_from, valid_until, file_path, file_name, file_size, file_sha256, superseded_by, hidden_at, hidden_reason, uploaded_at",
    )
    .eq("company_id", companyId)
    .order("valid_from", { ascending: false })
    .order("uploaded_at", { ascending: false });
  if (error) {
    // Solange Migration 20261202150000 noch nicht auf Prod eingespielt ist, still leer bleiben.
    if (isMissingTable(error)) return [];
    throw error;
  }
  return (data ?? []) as CompanyContract[];
}

export type ContractFields = {
  kind: ContractKind;
  title: string;
  signedOn: string;
  validFrom: string;
  validUntil: string | null;
};

/** Datei hochladen und Vertrag anlegen. Schlägt das Anlegen fehl, wird die Datei wieder entfernt. */
export async function uploadCompanyContract(
  companyId: string,
  file: File,
  fields: ContractFields,
  replacesId: string | null,
): Promise<CompanyContract> {
  const problem = checkContractFile(file);
  if (problem) throw new ContractFileProblem(problem);
  const supabase = createClient();
  const sha = await sha256Hex(file);
  const path = `${companyId}/${crypto.randomUUID()}.pdf`;
  const { error: uploadError } = await supabase.storage
    .from(COMPANY_CONTRACTS_BUCKET)
    .upload(path, file, { contentType: "application/pdf", upsert: false });
  if (uploadError) throw uploadError;

  const { data, error } = await supabase.rpc("register_company_contract", {
    p_company_id: companyId,
    p_kind: fields.kind,
    p_title: fields.title,
    p_signed_on: fields.signedOn,
    p_valid_from: fields.validFrom,
    p_valid_until: fields.validUntil,
    p_file_path: path,
    p_file_name: file.name,
    p_file_size: file.size,
    p_file_sha256: sha,
    p_replaces_id: replacesId,
  });
  if (error) {
    await supabase.storage.from(COMPANY_CONTRACTS_BUCKET).remove([path]);
    throw error;
  }
  return data as CompanyContract;
}

export async function updateCompanyContract(id: string, fields: ContractFields): Promise<CompanyContract> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("update_company_contract", {
    p_id: id,
    p_kind: fields.kind,
    p_title: fields.title,
    p_signed_on: fields.signedOn,
    p_valid_from: fields.validFrom,
    p_valid_until: fields.validUntil,
  });
  if (error) throw error;
  return data as CompanyContract;
}

export async function setCompanyContractHidden(id: string, hidden: boolean, reason: string | null) {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_company_contract_hidden", {
    p_id: id,
    p_hidden: hidden,
    p_reason: reason,
  });
  if (error) throw error;
}

/** Endgültig löschen (nur in den ersten 24 Stunden): erst der Eintrag, danach die Datei. */
export async function deleteCompanyContract(id: string, reason: string) {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("delete_company_contract", { p_id: id, p_reason: reason });
  if (error) throw error;
  if (typeof data === "string" && data) {
    const { error: removeError } = await supabase.storage.from(COMPANY_CONTRACTS_BUCKET).remove([data]);
    if (removeError) console.error(removeError);
  }
}

/** Kurzlebiger Link (60 s) zum Ansehen bzw. Herunterladen. */
export async function getContractUrl(c: CompanyContract, download: boolean): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.storage
    .from(COMPANY_CONTRACTS_BUCKET)
    .createSignedUrl(c.file_path, 60, download ? { download: c.file_name } : undefined);
  if (error || !data) throw error ?? new Error("signed_url_failed");
  return data.signedUrl;
}
