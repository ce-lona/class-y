import { createClient } from "@/lib/supabase/client";

export type ContractStatus = "pending" | "active" | "ended" | "declined";

export interface MyContract {
  id: string;
  company_id: string;
  company_name: string;
  /** `null` = Beschäftigungsart ungeklärt. */
  employment_type: string | null;
  rate_model: string;
  rate_amount: number;
  valid_from: string;
  valid_to: string | null;
  status: ContractStatus;
  accepted_at: string | null;
  studio_ids?: string[];
  credit_note_consent_at: string | null;
  confirmed_at: string | null;
  /** Fehlende Abrechnungsangaben (nur bei aktiven Verträgen), z.B. "iban_missing". */
  master_data_gaps: string[];
  /** Herkunft der Zustimmung zum Gutschriftverfahren: selbst erteilt oder aus dem Altverfahren. */
  credit_note_consent_source: "user" | "legacy_import" | null;
  /** Fassung der Zustimmung; null = Fassung 1 (vor Dezember 2026, auch legacy_import). */
  credit_note_consent_version: number | null;
  /** Wortlaut der Zustimmung, wie er angezeigt wurde (ab Fassung 2). */
  credit_note_consent_text: string | null;
  /** Prüffrist der Firma in Tagen (steht im Text der Zustimmung). */
  review_days: number;
}

/**
 * Neue Zustimmung für Vereinbarungen mit Zustimmung in einer älteren Fassung (auch aus dem
 * Altverfahren)? Entscheidung jd 07.12.2026: nein. Fassung 2 gilt nur für neue Vereinbarungen,
 * Bestandspersonen sehen keinen Hinweis; Fassung 1 bleibt gültig. Die Funktion bleibt als einzige
 * Stelle, falls eine spätere Fassung doch eine neue Zustimmung braucht.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function needsCreditNoteReconsent(_c: MyContract): boolean {
  return false;
}

export interface OfferContractInput {
  companyId: string;
  email: string;
  employmentType: string;
  rateModel: string;
  rateAmount: number;
  validFrom: string;
  validTo?: string | null;
  studioIds?: string[];
}

/** Eigene Contracts (Angebote, aktive, beendete) inkl. Company-Name. */
export async function getMyContracts(): Promise<MyContract[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_contracts");
  if (error) throw error;
  return (data ?? []) as MyContract[];
}

/** Trainer:in nimmt ein Angebot an; erst danach ist der Contract wirksam. */
export async function acceptContract(contractId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("accept_contract", {
    target_contract_id: contractId,
  });
  if (error) throw error;
}

export async function declineContract(contractId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("decline_contract", {
    target_contract_id: contractId,
  });
  if (error) throw error;
}

/**
 * company_admin/platform_admin: lädt die Person per E-Mail ein (falls sie noch kein Konto hat)
 * und bietet ihr im selben Schritt einen Vertrag an. Es gibt keine Selbstregistrierung.
 */
export async function offerContract(
  input: OfferContractInput,
): Promise<{ invited: boolean; contractId: string }> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke("invite-trainer", {
    body: {
      company_id: input.companyId,
      email: input.email,
      employment_type: input.employmentType,
      rate_model: input.rateModel,
      rate_amount: input.rateAmount,
      valid_from: input.validFrom,
      valid_to: input.validTo ?? null,
      studio_ids: input.studioIds && input.studioIds.length > 0 ? input.studioIds : null,
      redirectTo: `${window.location.origin}/auth/confirm?next=/reset-password`,
    },
  });
  if (error) {
    if ("context" in error && error.context instanceof Response) {
      const body = await error.context.json().catch(() => null);
      throw new Error(body?.error ?? error.message);
    }
    throw error;
  }
  return { invited: data.invited, contractId: data.contract_id };
}

export interface CompanyContract {
  id: string;
  trainer_email: string;
  trainer_name: string | null;
  /** `null` = Beschäftigungsart ungeklärt. */
  employment_type: string | null;
  rate_model: string;
  rate_amount: number;
  valid_from: string;
  valid_to: string | null;
  status: ContractStatus;
  accepted_at: string | null;
  studio_ids?: string[];
  confirmed_at: string | null;
  master_data_gaps: string[];
  /** Stammdaten wurden nach der Bestätigung geändert. */
  master_data_changed: boolean;
  /** Angebote von Studio-Admins warten ggf. auf Bestätigung durch den Company-Admin. */
  approval_status: "approved" | "pending_approval";
  created_by_name: string | null;
}

/** company_admin/platform_admin: alle Verträge und Angebote einer Company. */
export async function getCompanyContracts(companyId: string): Promise<CompanyContract[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_contracts", {
    target_company_id: companyId,
  });
  if (error) throw error;
  return (data ?? []) as CompanyContract[];
}

/** Beendet einen angenommenen Vertrag bzw. zieht ein offenes Angebot zurück. */
export async function endContract(contractId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("contracts")
    .update({ status: "ended" })
    .eq("id", contractId);
  if (error) throw error;
}

/** Company-Admin: Vertragsangebot eines Studio-Admins bestätigen oder ablehnen (löscht es). */
export async function reviewContract(input: {
  contractId: string;
  approve: boolean;
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("review_contract", {
    target_contract_id: input.contractId,
    p_approve: input.approve,
  });
  if (error) throw error;
}

/** Company-Admin: Vertrag auf Studios beschränken (leer = alle Studios der Company). */
export async function setContractStudios(input: {
  contractId: string;
  studioIds: string[];
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_contract_studios", {
    target_contract_id: input.contractId,
    p_studio_ids: input.studioIds,
  });
  if (error) throw error;
}

/** Zusatzdaten für die Vertragsübersicht, die get_company_contracts nicht liefert. */
export interface CompanyContractMeta {
  id: string;
  created_at: string;
  credit_note_consent_at: string | null;
  /** `null` = unbekannt (Profil für die Firma noch nicht sichtbar, z. B. vor der Annahme). */
  kleinunternehmer: boolean | null;
}

/**
 * Angebotsdatum und Zustimmungsdatum je Vertrag (RLS: Firmen-Admins, Kurskoordination) plus
 * § 19 aus dem Profil, soweit die Firma es sehen darf (RLS: aktive Verträge). Was RLS nicht
 * liefert, bleibt `null`.
 */
export async function getCompanyContractMeta(companyId: string): Promise<CompanyContractMeta[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("contracts")
    .select("id, trainer_id, created_at, credit_note_consent_at")
    .eq("company_id", companyId);
  if (error) throw error;
  const rows = (data ?? []) as {
    id: string;
    trainer_id: string;
    created_at: string;
    credit_note_consent_at: string | null;
  }[];
  const trainerIds = [...new Set(rows.map((r) => r.trainer_id))];
  const smallBusiness = new Map<string, boolean>();
  if (trainerIds.length > 0) {
    const { data: profiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, kleinunternehmer")
      .in("id", trainerIds);
    if (profileError) throw profileError;
    for (const p of (profiles ?? []) as { id: string; kleinunternehmer: boolean | null }[]) {
      if (p.kleinunternehmer != null) smallBusiness.set(p.id, p.kleinunternehmer);
    }
  }
  return rows.map((r) => ({
    id: r.id,
    created_at: r.created_at,
    credit_note_consent_at: r.credit_note_consent_at,
    kleinunternehmer: smallBusiness.get(r.trainer_id) ?? null,
  }));
}
