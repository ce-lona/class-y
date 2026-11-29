import { createClient } from "@/lib/supabase/client";

/**
 * Was Überweisungsdatei und Lohnliste aus den Abrechnungsregeln brauchen (Auftraggeberkonto,
 * Rundung). Über die RPC get_billing_payment_settings, damit auch die Buchhaltung sie lesen kann,
 * ohne Zugriff auf die übrigen Regeln (Provision, Abzug) zu bekommen.
 */
export interface PaymentSettings {
  payer_name: string | null;
  payer_iban: string | null;
  payer_bic: string | null;
  round_45: boolean;
}

export async function getPaymentSettings(companyId: string): Promise<PaymentSettings> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_billing_payment_settings", {
    target_company_id: companyId,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as PaymentSettings | undefined;
  return row ?? { payer_name: null, payer_iban: null, payer_bic: null, round_45: false };
}
