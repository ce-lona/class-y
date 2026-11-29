import { createClient } from "@/lib/supabase/client";

/** Teilnehmerzahl beim Eintragen: gar nicht, optional oder als Pflichtfeld. */
export type ParticipantsMode = "off" | "optional" | "required";

export interface CourseSettings {
  participants_mode: ParticipantsMode;
  team_teach: boolean;
  review_deviations: boolean;
  review_time_tolerance_min: number;
  review_hold_unreviewed: boolean;
}

export const DEFAULT_COURSE_SETTINGS: CourseSettings = {
  participants_mode: "off",
  team_teach: false,
  review_deviations: false,
  review_time_tolerance_min: 10,
  review_hold_unreviewed: true,
};

export async function getCourseSettings(companyId: string): Promise<CourseSettings> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_course_settings")
    .select(
      "participants_mode, team_teach, review_deviations, review_time_tolerance_min, review_hold_unreviewed",
    )
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw error;
  return (data as CourseSettings | null) ?? DEFAULT_COURSE_SETTINGS;
}

export async function saveCourseSettings(companyId: string, settings: CourseSettings): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("company_course_settings")
    .upsert({ company_id: companyId, ...settings }, { onConflict: "company_id" });
  if (error) throw error;
}
