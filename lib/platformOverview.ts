import { createClient } from "@/lib/supabase/client";

export interface PlatformCompanyStats {
  company_id: string;
  studio_count: number;
  trainer_count: number;
  open_approvals: number;
  /** Vergangene Plan-Termine der letzten 14 Tage ohne Erfassung. */
  overdue_courses: number;
  last_activity: string | null;
}

/** Nur Plattform-Admins: Kennzahlen je Company für die Plattform-Übersicht. */
export async function getPlatformCompanyOverview(): Promise<Record<string, PlatformCompanyStats>> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_platform_company_overview");
  if (error) throw error;
  const map: Record<string, PlatformCompanyStats> = {};
  for (const row of (data ?? []) as PlatformCompanyStats[]) map[row.company_id] = row;
  return map;
}
