import { createClient } from "@/lib/supabase/client";
import type { ContractStatus } from "@/lib/contracts";

export type TeamRole = "company_admin" | "coordinator" | "bookkeeper" | "trainer";

export interface TeamMember {
  user_id: string;
  email: string;
  full_name: string | null;
  role: TeamRole;
  studio_ids: string[] | null;
  /** Nur Trainer:innen: Status des neuesten Vertrags. */
  contract_status: ContractStatus | null;
  updated_at: string | null;
}

const ROLE_ORDER: Record<TeamRole, number> = { company_admin: 0, coordinator: 1, bookkeeper: 2, trainer: 3 };

/** Standard-Sortierung: Admins, Studio-Admins, Buchhaltung, Trainer:innen, je zuletzt geändert zuerst. */
export function sortTeam(members: TeamMember[]): TeamMember[] {
  return [...members].sort(
    (a, b) =>
      ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
      (b.updated_at ?? "").localeCompare(a.updated_at ?? "") ||
      (a.full_name || a.email).localeCompare(b.full_name || b.email, "de"),
  );
}

/** Company-Admins und Plattform-Admins: alle Personen der Company in einer Liste. */
export async function getCompanyTeam(companyId: string): Promise<TeamMember[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_company_team", {
    target_company_id: companyId,
  });
  if (error) throw error;
  return (data ?? []) as TeamMember[];
}

/** Setzt beim Anlegen den Namen im Profil, solange die Person selbst noch keinen eingetragen hat. */
export async function setTeamMemberName(input: {
  companyId: string;
  email: string;
  fullName: string;
}): Promise<void> {
  if (!input.fullName.trim()) return;
  const supabase = createClient();
  const { error } = await supabase.rpc("set_team_member_name", {
    target_company_id: input.companyId,
    target_email: input.email,
    p_full_name: input.fullName,
  });
  if (error) throw error;
}

/** Rollen, die Company-Admins im Team direkt vergeben (Trainer:in entsteht über einen Vertrag). */
export type AssignableRole = Exclude<TeamRole, "trainer">;

export const ASSIGNABLE_ROLES: AssignableRole[] = ["company_admin", "coordinator", "bookkeeper"];

/**
 * Ändert die Rolle einer Person (RPC change_team_member_role). fromRole = null gibt einer Person
 * der Company (z. B. Trainer:in) die Rolle zusätzlich. Verschickt keine E-Mail.
 */
export async function changeTeamMemberRole(input: {
  companyId: string;
  userId: string;
  fromRole: AssignableRole | null;
  toRole: AssignableRole;
  studioIds?: string[];
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("change_team_member_role", {
    target_company_id: input.companyId,
    target_user_id: input.userId,
    p_from_role: input.fromRole,
    p_to_role: input.toRole,
    p_studio_ids: input.studioIds && input.studioIds.length > 0 ? input.studioIds : null,
  });
  if (error) throw error;
}

/**
 * Schickt einer Person der Firma erneut einen Zugangslink (Einladung bei unbestätigtem Konto,
 * sonst Passwort-Reset) an die exakt hinterlegte E-Mail-Adresse.
 */
export async function resendAccessLink(input: {
  companyId: string;
  userId: string;
}): Promise<{ kind: "invite" | "recovery"; email: string }> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke("resend-access-link", {
    body: {
      company_id: input.companyId,
      user_id: input.userId,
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
  return { kind: data.kind, email: data.email };
}
