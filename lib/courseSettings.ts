import { createClient } from "@/lib/supabase/client";

/** Teilnehmerzahl beim Eintragen: gar nicht, optional oder als Pflichtfeld. */
export type ParticipantsMode = "off" | "optional" | "required";

export interface CourseSettings {
  participants_mode: ParticipantsMode;
  team_teach: boolean;
  /** Offene Kursslots (is_special) im Kursplan erlauben. */
  open_slots: boolean;
  /** Bezeichnung offener Kursslots in dieser Firma, z. B. „Kursspecial“. */
  open_slot_label: string;
  /** Vertretungsmeldungen: Studio gibt die Übergabe nach der Bestätigung frei (Standard an). */
  substitution_studio_approval: boolean;
}

export const DEFAULT_OPEN_SLOT_LABEL = "Kursspecial";

export const DEFAULT_COURSE_SETTINGS: CourseSettings = {
  participants_mode: "off",
  team_teach: false,
  open_slots: false,
  open_slot_label: DEFAULT_OPEN_SLOT_LABEL,
  substitution_studio_approval: true,
};

/** Bezeichnung offener Kursslots, leer → Standard. */
export function openSlotLabel(settings: Pick<CourseSettings, "open_slot_label"> | null | undefined): string {
  return settings?.open_slot_label?.trim() || DEFAULT_OPEN_SLOT_LABEL;
}

export async function getCourseSettings(companyId: string): Promise<CourseSettings> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("company_course_settings")
    .select("participants_mode, team_teach, open_slots, open_slot_label, substitution_studio_approval")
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
