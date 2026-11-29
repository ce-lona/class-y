import { createClient } from "@/lib/supabase/client";

export interface ViewSession {
  company_id: string;
  expires_at: string;
}

/** Plattform-Admins: aktive „Als Company-Admin ansehen“-Sitzung (nur lesend) oder null. */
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

export async function endViewAsCompany(): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("end_view_as_company");
  if (error) throw error;
}
