import { createClient } from "@/lib/supabase/client";

export interface Company {
  id: string;
  name: string;
  street: string | null;
  house_number: string | null;
  postal_code: string | null;
  city: string | null;
  country: string;
  created_at: string;
  /** Firmenstammdaten (Migration 20261129210000), alle optional. */
  legal_name?: string | null;
  legal_form?: string | null;
  /** Sitz laut Register (Migration 20261201190000); leer = Ort der Anschrift. */
  registered_office?: string | null;
  register_court?: string | null;
  register_number?: string | null;
  managing_directors?: string | null;
  vat_id?: string | null;
  tax_number?: string | null;
  invoice_email?: string | null;
  phone?: string | null;
  iban?: string | null;
  bic?: string | null;
  bank_name?: string | null;
  studio_code?: string | null;
  /** Firmenlogo im Bucket „company-logos“ (Migration 20261130121000), siehe lib/companyLogo.ts */
  logo_path?: string | null;
  /** Offboarding: geplante endgültige Löschung (30 Tage Karenz), siehe lib/gdpr.ts */
  deletion_requested_at?: string | null;
  deletion_scheduled_for?: string | null;
  deletion_requested_by?: string | null;
}

export async function getCompanies(): Promise<Company[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("companies")
    .select("*")
    .order("name");
  if (error) throw error;
  return data;
}

export async function getCompany(id: string): Promise<Company> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("companies")
    .select("*")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

export async function createCompany(input: {
  name: string;
  street?: string;
  house_number?: string;
  postal_code?: string;
  city?: string;
  country?: string;
}): Promise<Company> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("companies")
    .insert(input)
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** company_admin/platform_admin: Name und Rechnungsanschrift der Company ändern (RLS prüft). */
export async function updateCompanyAddress(
  id: string,
  input: {
    name: string;
    street: string | null;
    house_number: string | null;
    postal_code: string | null;
    city: string | null;
    country: string;
  },
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("companies").update(input).eq("id", id);
  if (error) throw error;
}

export interface CompanyMasterData {
  legal_name: string | null;
  legal_form: string | null;
  registered_office: string | null;
  register_court: string | null;
  register_number: string | null;
  managing_directors: string | null;
  vat_id: string | null;
  tax_number: string | null;
  invoice_email: string | null;
  phone: string | null;
  iban: string | null;
  bic: string | null;
  bank_name: string | null;
  studio_code: string | null;
}

/** company_admin/platform_admin: Firmenstammdaten ändern (RLS prüft, DB normalisiert). */
export async function updateCompanyMasterData(id: string, input: CompanyMasterData): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("companies").update(input).eq("id", id);
  if (error) throw error;
}

/**
 * Firmierung zur Anzeige. legal_name enthält die Rechtsform bereits („bene System GmbH“); legal_form
 * kommt nur dazu, wenn sie dort noch nicht am Ende steht (sonst „bene System GmbH GmbH“).
 */
export function companyLegalName(company: {
  name: string;
  legal_name?: string | null;
  legal_form?: string | null;
}): string {
  const base = (company.legal_name || company.name).trim();
  const form = company.legal_form?.trim();
  if (!form) return base;
  const hasForm = base.toLowerCase() === form.toLowerCase() || base.toLowerCase().endsWith(` ${form.toLowerCase()}`);
  return hasForm ? base : `${base} ${form}`;
}
