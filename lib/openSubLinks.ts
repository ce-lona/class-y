import { createClient } from "@/lib/supabase/server";

/** Wohin ein Kurzlink /v/<code> nach dem Login führt (siehe resolve_open_sub_link). */
export type OpenSubLinkTarget = "take" | "manage" | "closed" | "none";

/** Nur auf dem Server (Seite /v/[code]): Kurzlink der eingeloggten Person auflösen. */
export async function resolveOpenSubLink(
  code: string,
): Promise<{ loggedIn: boolean; assignmentId: string | null; target: OpenSubLinkTarget }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { loggedIn: false, assignmentId: null, target: "none" };
  if (!/^[A-Za-z0-9]{4,8}$/.test(code)) return { loggedIn: true, assignmentId: null, target: "none" };
  const { data, error } = await supabase.rpc("resolve_open_sub_link", { p_code: code });
  if (error) throw error;
  const row = (data ?? [])[0] as { assignment_id: string | null; target: OpenSubLinkTarget } | undefined;
  return { loggedIn: true, assignmentId: row?.assignment_id ?? null, target: row?.target ?? "none" };
}
