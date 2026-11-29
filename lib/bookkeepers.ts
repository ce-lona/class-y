import { createClient } from "@/lib/supabase/client";
import { unwrapFunctionError } from "@/lib/companyAdmins";
import { setTeamMemberName } from "@/lib/team";

/** Person mit der Rolle „Buchhaltung“ (company-weit, nur lesend in der Abrechnung). */
export interface CompanyBookkeeper {
  user_id: string;
  email: string;
  full_name: string | null;
  created_at: string;
  /** Konto bestätigt (Passwort gesetzt bzw. schon vorher registriert). */
  confirmed: boolean;
}

export interface InviteBookkeeperResult {
  /** true = Konto wurde neu angelegt. */
  invited: boolean;
  user_id: string;
  /** Einladungslink zum Weitergeben (nur bei neuem Konto ohne Mail-Versand). */
  invite_link: string | null;
  email_sent: boolean;
}

export async function getCompanyBookkeepers(companyId: string): Promise<CompanyBookkeeper[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_bookkeepers", {
    target_company_id: companyId,
  });
  if (error) throw error;
  return (data ?? []) as CompanyBookkeeper[];
}

/**
 * Legt die Rolle an (Edge Function invite-bookkeeper). Standard: keine E-Mail; für neue Konten
 * kommt ein Einladungslink zurück. Nur mit sendEmail = true verschickt Supabase die Einladung.
 */
export async function inviteBookkeeper(input: {
  companyId: string;
  email: string;
  sendEmail: boolean;
  /** Optional: Name ins Profil übernehmen, solange die Person keinen eingetragen hat. */
  fullName?: string;
}): Promise<InviteBookkeeperResult> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke("invite-bookkeeper", {
    body: {
      action: "add",
      company_id: input.companyId,
      email: input.email,
      origin: window.location.origin,
      send_email: input.sendEmail,
    },
  });
  if (error) return unwrapFunctionError(error);
  if (input.fullName?.trim()) {
    try {
      await setTeamMemberName({ companyId: input.companyId, email: input.email, fullName: input.fullName });
    } catch (nameError) {
      // Name ist optional; die Rolle ist trotzdem angelegt.
      console.error(nameError);
    }
  }
  return data as InviteBookkeeperResult;
}

/** Neuer Einladungslink ohne E-Mail, solange das Konto unbestätigt ist. */
export async function regenerateBookkeeperLink(input: {
  companyId: string;
  email: string;
}): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke("invite-bookkeeper", {
    body: {
      action: "regenerate_link",
      company_id: input.companyId,
      email: input.email,
      origin: window.location.origin,
    },
  });
  if (error) return unwrapFunctionError(error);
  return (data as { invite_link: string }).invite_link;
}

export async function removeBookkeeper(input: { companyId: string; userId: string }): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("remove_company_bookkeeper", {
    target_company_id: input.companyId,
    target_user_id: input.userId,
  });
  if (error) throw error;
}
