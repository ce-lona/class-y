import { createClient } from "@/lib/supabase/client";

export type AuditArea =
  | "contract"
  | "plan"
  | "course_type"
  | "permissions"
  | "team"
  | "billing"
  | "studio"
  | "platform";

export interface AuditEntry {
  id: number;
  created_at: string;
  /** NULL = System (automatischer Job). */
  actor_name: string | null;
  area: AuditArea;
  action: string;
  summary: string;
}

/** Company-Admins und Plattform-Admins: Änderungsverlauf der Company (neueste zuerst). */
export async function getAuditLog(companyId: string): Promise<AuditEntry[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_audit_log", {
    target_company_id: companyId,
    p_area: null,
    p_limit: 2000,
  });
  if (error) throw error;
  return (data ?? []) as AuditEntry[];
}
