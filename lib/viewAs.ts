import { createClient } from "@/lib/supabase/client";

export interface ViewSession {
  company_id: string;
  expires_at: string;
  /** Gesetzt bei „Als Person ansehen“: Person, deren Trainer-Sicht nur lesend angezeigt wird. */
  viewed_user_id: string | null;
  viewed_name: string | null;
  viewed_email: string | null;
}

/** Plattform-Admins: aktive Ansicht (Firmen-Admin oder Person, nur lesend) oder null. */
export async function getMyViewSession(): Promise<ViewSession | null> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_my_view_session");
  if (error) throw error;
  return ((data ?? []) as ViewSession[])[0] ?? null;
}

export async function startViewAsCompany(companyId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("start_view_as_company", { target_company_id: companyId });
  if (error) throw error;
}

/** „Als Person ansehen“: Trainer-Seiten zeigen die Daten dieser Person, nur lesend. */
export async function startViewAsPerson(input: { userId: string; companyId: string }): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("start_view_as_person", {
    target_user_id: input.userId,
    target_company_id: input.companyId,
  });
  if (error) throw error;
}

/** Beendet jede Ansicht (Firmen-Admin oder Person). */
export async function endViewAsCompany(): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("end_view_as_company");
  if (error) throw error;
}
