import { createClient } from "@/lib/supabase/client";

/** Einmaligen Hinweis für die angemeldete Person abschließen (profiles.notices_seen). */
export async function markNoticeSeen(key: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("mark_notice_seen", { p_key: key });
  if (error) throw error;
}
