import { createClient } from "@/lib/supabase/client";

export type AuditArea =
  | "contract"
  | "plan"
  | "course_type"
  | "course"
  | "permissions"
  | "team"
  | "billing"
  | "studio"
  | "platform";

export interface AuditEntry {
  id: number;
  created_at: string;
  /** NULL = System (automatischer Job). */
  actor_id: string | null;
  actor_name: string | null;
  area: AuditArea;
  action: string;
  summary: string;
}

/** Einträge pro Seite im Verlauf; „Ältere laden“ holt die nächsten. */
export const AUDIT_PAGE_SIZE = 50;

/** Filter des Verlaufs. `actor`: User-ID, "system" für automatische Einträge, null = alle. */
export interface AuditFilter {
  area: AuditArea | null;
  actor: string | null;
  /** ISO-Zeitpunkt, inklusiv. */
  from: string | null;
  /** ISO-Zeitpunkt, exklusiv. */
  to: string | null;
  search: string;
}

/** Position nach dem letzten geladenen Eintrag (neueste zuerst). */
export interface AuditCursor {
  created_at: string;
  id: number;
}

export interface AuditPage {
  entries: AuditEntry[];
  next: AuditCursor | null;
}

function filterParams(filter: Omit<AuditFilter, "area">) {
  return {
    p_actor: filter.actor,
    p_from: filter.from,
    p_to: filter.to,
    p_search: filter.search.trim() || null,
  };
}

/** Company-Admins und Plattform-Admins: eine Seite des Änderungsverlaufs (neueste zuerst). */
export async function getAuditLogPage(
  companyId: string,
  filter: AuditFilter,
  cursor: AuditCursor | null,
  pageSize = AUDIT_PAGE_SIZE
): Promise<AuditPage> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_audit_log", {
    target_company_id: companyId,
    p_area: filter.area,
    // Einer mehr, um zu wissen, ob es ältere Einträge gibt.
    p_limit: pageSize + 1,
    p_before_created_at: cursor?.created_at ?? null,
    p_before_id: cursor?.id ?? null,
    ...filterParams(filter),
  });
  if (error) throw error;
  const rows = (data ?? []) as AuditEntry[];
  const entries = rows.slice(0, pageSize);
  const last = entries[entries.length - 1];
  return {
    entries,
    next: rows.length > pageSize && last ? { created_at: last.created_at, id: last.id } : null,
  };
}

/** Alle Einträge zum Filter (für den CSV-Export, höchstens 5000). */
export async function getAuditLogAll(companyId: string, filter: AuditFilter): Promise<AuditEntry[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_audit_log", {
    target_company_id: companyId,
    p_area: filter.area,
    p_limit: 5000,
    ...filterParams(filter),
  });
  if (error) throw error;
  return (data ?? []) as AuditEntry[];
}

/** Anzahl Einträge pro Bereich unter den übrigen Filtern. */
export async function getAuditLogAreaCounts(
  companyId: string,
  filter: Omit<AuditFilter, "area">
): Promise<Partial<Record<AuditArea, number>>> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_audit_log_area_counts", {
    target_company_id: companyId,
    ...filterParams(filter),
  });
  if (error) throw error;
  const counts: Partial<Record<AuditArea, number>> = {};
  for (const row of (data ?? []) as { area: AuditArea; n: number }[]) counts[row.area] = row.n;
  return counts;
}

export interface AuditActor {
  /** NULL = System. */
  actor_id: string | null;
  actor_name: string | null;
  n: number;
}

/** Personen, die im Verlauf der Company vorkommen. */
export async function getAuditLogActors(companyId: string): Promise<AuditActor[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_audit_log_actors", { target_company_id: companyId });
  if (error) throw error;
  return (data ?? []) as AuditActor[];
}
