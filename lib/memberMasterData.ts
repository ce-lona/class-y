import { createClient } from "@/lib/supabase/client";
import type { ProfileCountry } from "@/lib/profiles";

/**
 * Stammdaten einer Person aus Sicht der Firma (Personal › Person). Lesen und Schreiben nur für
 * Firmen-/Plattform-Admins und erst nach Annahme der Vereinbarung bzw. bei einer Rolle in der
 * Firma (Migration 20261201004000_member_master_data_admin). Speichern durch die Firma gilt als
 * bestätigt.
 */
export interface MemberMasterData {
  full_name: string | null;
  phone: string | null;
  street: string | null;
  house_number: string | null;
  postal_code: string | null;
  city: string | null;
  country: ProfileCountry;
  kleinunternehmer: boolean;
  tax_number: string | null;
  iban: string | null;
  /** Firmenname für Gutschriften (optional, Freelancer:innen). */
  company_name: string | null;
}

export async function getMemberMasterData(companyId: string, userId: string): Promise<MemberMasterData | null> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_member_master_data", {
    target_company_id: companyId,
    target_user_id: userId,
  });
  if (error) {
    // Vor der Annahme sieht die Firma die Stammdaten nicht; das ist kein Fehler.
    if (error.message?.includes("not_visible")) return null;
    throw error;
  }
  return ((data ?? []) as MemberMasterData[])[0] ?? null;
}

export async function setMemberMasterData(input: {
  companyId: string;
  userId: string;
  data: MemberMasterData;
}): Promise<void> {
  const supabase = createClient();
  const d = input.data;
  const { error } = await supabase.rpc("set_member_master_data", {
    target_company_id: input.companyId,
    target_user_id: input.userId,
    p_full_name: d.full_name ?? "",
    p_phone: d.phone,
    p_street: d.street,
    p_house_number: d.house_number,
    p_postal_code: d.postal_code,
    p_city: d.city,
    p_country: d.country,
    p_kleinunternehmer: d.kleinunternehmer,
    p_tax_number: d.tax_number,
    p_iban: d.iban,
    p_company_name: d.company_name?.trim() || null,
  });
  if (error) throw error;
}

/** IBAN lesbar in Vierergruppen. */
export function formatIban(iban: string | null | undefined): string {
  return (iban ?? "").replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();
}
