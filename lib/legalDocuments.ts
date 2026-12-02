import { createClient } from "@/lib/supabase/client";

export type LegalDocType = "agb" | "avv" | "addendum";

export type LegalAcceptance = {
  id: string;
  signer_name: string;
  signer_email: string;
  consent_text: string;
  document_sha256: string;
  accepted_at: string;
};

export type CompanyLegalDocument = {
  id: string;
  doc_type: LegalDocType;
  company_id: string | null;
  version: string;
  title: string;
  summary: string;
  content_md: string;
  content_sha256: string;
  announced_at: string;
  effective_from: string;
  requires_acceptance: boolean;
  superseded_at: string | null;
  published_at: string;
  acceptance: LegalAcceptance | null;
};

export type PlatformLegalAcceptanceRow = {
  company_id: string;
  company_name: string;
  signer_name: string;
  signer_email: string;
  document_sha256: string;
  accepted_at: string;
};

export type PlatformLegalDocument = {
  id: string;
  doc_type: LegalDocType;
  company_id: string | null;
  company_name: string | null;
  version: string;
  title: string;
  summary: string;
  content_md: string;
  content_sha256: string;
  announced_at: string;
  effective_from: string;
  requires_acceptance: boolean;
  superseded_at: string | null;
  published_at: string;
  target_companies: number;
  accepted_count: number;
  acceptances: PlatformLegalAcceptanceRow[];
};

export type PublishLegalDocumentInput = {
  docType: LegalDocType;
  version: string;
  title: string;
  summary: string;
  contentMd: string;
  effectiveFrom: string;
  companyId?: string | null;
  requiresAcceptance?: boolean;
};

function isMissingRpc(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    Boolean(error.message?.includes("Could not find the function"))
  );
}

/** Alle relevanten Dokumentversionen inkl. Annahme-Status für eine Company. */
export async function getCompanyLegalDocuments(companyId: string): Promise<CompanyLegalDocument[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_legal_documents", {
    p_company_id: companyId,
  });
  if (error) {
    // Solange Migration 20261202010000 noch nicht auf Prod eingespielt ist, still leer bleiben.
    if (isMissingRpc(error)) return [];
    throw error;
  }
  return Array.isArray(data) ? (data as CompanyLegalDocument[]) : [];
}

/** Verbindliche Annahme einer Dokumentversion durch einen Company-Admin. */
export async function acceptLegalDocumentVersion(params: {
  companyId: string;
  documentVersionId: string;
  consentText: string;
}): Promise<LegalAcceptance> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("accept_legal_document_version", {
    p_company_id: params.companyId,
    p_document_version_id: params.documentVersionId,
    p_consent_text: params.consentText,
  });
  if (error) throw error;
  return data as LegalAcceptance;
}

/** Plattform-Übersicht über alle veröffentlichten Versionen und Firmen-Zustimmungen. */
export async function getPlatformLegalDocuments(): Promise<PlatformLegalDocument[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_platform_legal_documents");
  if (error) {
    if (isMissingRpc(error)) return [];
    throw error;
  }
  return Array.isArray(data) ? (data as PlatformLegalDocument[]) : [];
}

/** Neue Version (AGB/AVV global oder Nachtrag je Firma) unveränderlich veröffentlichen. */
export async function publishLegalDocumentVersion(input: PublishLegalDocumentInput) {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("publish_legal_document_version", {
    p_doc_type: input.docType,
    p_version: input.version,
    p_title: input.title,
    p_summary: input.summary,
    p_content_md: input.contentMd,
    p_effective_from: input.effectiveFrom,
    p_company_id: input.companyId ?? null,
    p_requires_acceptance: input.requiresAcceptance ?? true,
  });
  if (error) throw error;
  return data;
}
