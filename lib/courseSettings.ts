import { createClient } from "@/lib/supabase/client";

/** Teilnehmerzahl beim Eintragen: gar nicht, optional oder als Pflichtfeld. */
export type ParticipantsMode = "off" | "optional" | "required";

export interface CourseSettings {
  participants_mode: ParticipantsMode;
  team_teach: boolean;
}

export const DEFAULT_COURSE_SETTINGS: CourseSettings = {
  participants_mode: "off",
  team_teach: false,
};

export async function getCourseSettings(companyId: string): Promise<CourseSettings> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_course_settings")
    .select("participants_mode, team_teach")
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw error;
  return (data as CourseSettings | null) ?? DEFAULT_COURSE_SETTINGS;
}

export async function saveCourseSettings(companyId: string, settings: CourseSettings): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("company_course_settings")
    .upsert(
      {
        company_id: companyId,
        ...settings,
        review_deviations: true,
        review_time_tolerance_min: 0,
        review_hold_unreviewed: true,
      },
      { onConflict: "company_id" },
    );
  if (error) throw error;
}
