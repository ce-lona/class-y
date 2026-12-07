import { createClient } from "@/lib/supabase/client";

/** Formatgruppe einer Firma (z. B. „Tanz“: Zumba, SH’BAM). Ein Format kann in mehreren Gruppen sein. */
export interface CourseTypeGroup {
  id: string;
  company_id: string;
  name: string;
  color: string | null;
  sort: number;
  course_type_ids: string[];
}

/** Formate einer Vereinbarung: einzeln und als ganze Gruppe. Beides leer = alle Formate. */
export interface ContractFormats {
  contract_id: string;
  course_type_ids: string[];
  group_ids: string[];
}

/** Farben für Gruppen, der Reihe nach vergeben (Corporate Design, gedeckt). */
export const GROUP_COLORS = ["#6A4863", "#D08A5A", "#B07AA1", "#4E8C8A", "#5B7DB1", "#8C7A4E", "#A0525B"];

export async function getCourseTypeGroups(companyId: string): Promise<CourseTypeGroup[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("course_type_groups")
    .select("id, company_id, name, color, sort, course_type_group_members(course_type_id)")
    .eq("company_id", companyId)
    .order("sort")
    .order("name");
  if (error) throw error;
  return ((data ?? []) as {
    id: string;
    company_id: string;
    name: string;
    color: string | null;
    sort: number;
    course_type_group_members: { course_type_id: string }[] | null;
  }[]).map((g) => ({
    id: g.id,
    company_id: g.company_id,
    name: g.name,
    color: g.color,
    sort: g.sort,
    course_type_ids: (g.course_type_group_members ?? []).map((m) => m.course_type_id),
  }));
}

export async function saveCourseTypeGroup(input: {
  id: string | null;
  companyId: string;
  name: string;
  color: string | null;
  courseTypeIds: string[];
}): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("save_course_type_group", {
    p_id: input.id,
    p_company_id: input.companyId,
    p_name: input.name.trim(),
    p_color: input.color,
    p_course_type_ids: input.courseTypeIds,
  });
  if (error) throw error;
  return data as string;
}

export async function deleteCourseTypeGroup(id: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("delete_course_type_group", { p_id: id });
  if (error) throw error;
}

function groupFormats(
  types: { contract_id: string; course_type_id: string }[],
  groups: { contract_id: string; group_id: string }[],
): ContractFormats[] {
  const map = new Map<string, ContractFormats>();
  const get = (id: string) => {
    let f = map.get(id);
    if (!f) {
      f = { contract_id: id, course_type_ids: [], group_ids: [] };
      map.set(id, f);
    }
    return f;
  };
  for (const t of types) get(t.contract_id).course_type_ids.push(t.course_type_id);
  for (const g of groups) get(g.contract_id).group_ids.push(g.group_id);
  return [...map.values()];
}

/** Formate aller Vereinbarungen einer Firma (Admins, Kurskoordination). Ohne Eintrag = alle Formate. */
export async function getCompanyContractFormats(companyId: string): Promise<ContractFormats[]> {
  const supabase = createClient();
  const [types, groups] = await Promise.all([
    supabase
      .from("contract_course_types")
      .select("contract_id, course_type_id, contracts!inner(company_id)")
      .eq("contracts.company_id", companyId),
    supabase
      .from("contract_course_type_groups")
      .select("contract_id, group_id, contracts!inner(company_id)")
      .eq("contracts.company_id", companyId),
  ]);
  if (types.error) throw types.error;
  if (groups.error) throw groups.error;
  return groupFormats(
    (types.data ?? []) as { contract_id: string; course_type_id: string }[],
    (groups.data ?? []) as { contract_id: string; group_id: string }[],
  );
}

/** Formate bestimmter Vereinbarungen (z. B. der eigenen; RLS liefert nur, was man sehen darf). */
export async function getContractFormats(contractIds: string[]): Promise<ContractFormats[]> {
  if (contractIds.length === 0) return [];
  const supabase = createClient();
  const [types, groups] = await Promise.all([
    supabase.from("contract_course_types").select("contract_id, course_type_id").in("contract_id", contractIds),
    supabase.from("contract_course_type_groups").select("contract_id, group_id").in("contract_id", contractIds),
  ]);
  if (types.error) throw types.error;
  if (groups.error) throw groups.error;
  return groupFormats(
    (types.data ?? []) as { contract_id: string; course_type_id: string }[],
    (groups.data ?? []) as { contract_id: string; group_id: string }[],
  );
}

export async function setContractCourseTypes(input: {
  contractId: string;
  courseTypeIds: string[];
  groupIds: string[];
}): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_contract_course_types", {
    target_contract_id: input.contractId,
    p_course_type_ids: input.courseTypeIds,
    p_group_ids: input.groupIds,
  });
  if (error) throw error;
}

/**
 * Erlaubte Formate einer Vereinbarung als Menge; `null` = alle Formate (nichts eingetragen).
 * Ganze Gruppen zählen mit allen ihren Formaten, auch neu hinzugekommenen.
 */
export function allowedCourseTypeIds(
  formats: Pick<ContractFormats, "course_type_ids" | "group_ids"> | null | undefined,
  groups: Pick<CourseTypeGroup, "id" | "course_type_ids">[] | undefined,
): Set<string> | null {
  if (!formats || (formats.course_type_ids.length === 0 && formats.group_ids.length === 0)) return null;
  const set = new Set(formats.course_type_ids);
  for (const g of groups ?? []) {
    if (formats.group_ids.includes(g.id)) for (const id of g.course_type_ids) set.add(id);
  }
  return set;
}

export function groupErrorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "message" in error
    ? String((error as { message: unknown }).message)
    : "";
}
