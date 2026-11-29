import { createClient } from "@/lib/supabase/client";

/**
 * SEPA-Basislastschrift für die class-y-Rechnungen (Migration 20261130170000).
 * Company-Admins erteilen und widerrufen das Mandat, Plattform-Admins sehen alle Mandate und
 * ziehen im eigenen Online-Banking ein. class-y selbst bewegt kein Geld.
 */

export interface SepaCreditor {
  name: string;
  creditor_id: string;
  street: string | null;
  house_number: string | null;
  postal_code: string | null;
  city: string | null;
  payment_days: number;
}

export interface SepaMandate {
  id: string;
  company_id: string;
  reference: string;
  scheme: "CORE";
  account_holder: string;
  iban: string;
  bic: string | null;
  creditor_name: string;
  creditor_id: string;
  consent_text: string;
  signed_at: string;
  signer_name: string | null;
  revoked_at: string | null;
}

export interface SepaMandateWithCompany extends SepaMandate {
  company: { name: string; legal_name: string | null } | null;
}

/** Gläubigerdaten für den Mandatstext; null, solange die Betreiberin keine Gläubiger-ID hinterlegt hat. */
export async function getSepaCreditor(companyId: string): Promise<SepaCreditor | null> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_sepa_creditor", { p_company_id: companyId });
  if (error) throw error;
  return (data as SepaCreditor | null) ?? null;
}

/** Aktives Mandat der Company (oder null). */
export async function getActiveSepaMandate(companyId: string): Promise<SepaMandate | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_sepa_mandates")
    .select("*")
    .eq("company_id", companyId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw error;
  return data as SepaMandate | null;
}

/** Alle aktiven Mandate (Plattform-Admin). */
export async function getActiveSepaMandates(): Promise<SepaMandateWithCompany[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_sepa_mandates")
    .select("*, company:companies(name, legal_name)")
    .is("revoked_at", null)
    .order("signed_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as SepaMandateWithCompany[];
}

export async function grantSepaMandate(input: {
  companyId: string;
  accountHolder: string;
  iban: string;
  bic: string | null;
  consentText: string;
}): Promise<SepaMandate> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("grant_sepa_mandate", {
    p_company_id: input.companyId,
    p_account_holder: input.accountHolder,
    p_iban: input.iban,
    p_bic: input.bic,
    p_consent_text: input.consentText,
  });
  if (error) throw error;
  return data as SepaMandate;
}

export async function revokeSepaMandate(companyId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("revoke_sepa_mandate", { p_company_id: companyId });
  if (error) throw error;
}

/** "DE89370400440532013000" → "DE89 **** 3000". */
export function maskIbanShort(iban: string): string {
  const clean = iban.replace(/\s+/g, "");
  return `${clean.slice(0, 4)} **** ${clean.slice(-4)}`;
}
