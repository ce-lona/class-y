import { createClient } from "@/lib/supabase/client";

export type ReviewStatus = "pending" | "approved" | "rejected";
export type ReviewReason = "adhoc" | "trainer" | "type" | "time" | "team_teach";

export interface CourseReview {
  session_id: string;
  studio_id: string;
  studio_name: string;
  course_date: string;
  start_time: string;
  end_time: string;
  course_type_name: string | null;
  trainer_id: string;
  trainer_name: string;
  status: "completed" | "cancelled";
  notes: string | null;
  participant_count: number | null;
  review_status: ReviewStatus;
  review_reasons: ReviewReason[];
  review_note: string | null;
  reviewed_at: string | null;
  reviewer_name: string | null;
  plan_start_time: string | null;
  plan_end_time: string | null;
  plan_course_type_name: string | null;
  plan_trainer_name: string | null;
  plan_is_special: boolean;
  team_teach_lead_name: string | null;
  logged_at: string;
}

export async function getCourseReviews(params: {
  companyId: string;
  status: ReviewStatus | null;
  from?: string | null;
  to?: string | null;
}): Promise<CourseReview[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_course_reviews", {
    target_company_id: params.companyId,
    p_status: params.status,
    p_from: params.from ?? null,
    p_to: params.to ?? null,
  });
  if (error) throw error;
  return ((data ?? []) as CourseReview[]).map((r) => ({
    ...r,
    review_reasons: r.review_reasons ?? [],
  }));
}

/** Bestätigt oder lehnt Kurse ab. Gibt die Anzahl geänderter Kurse zurück. */
export async function reviewCourseSessions(params: {
  sessionIds: string[];
  decision: "approved" | "rejected";
  note?: string | null;
}): Promise<number> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("review_course_sessions", {
    p_session_ids: params.sessionIds,
    p_decision: params.decision,
    p_note: params.note ?? null,
  });
  if (error) throw error;
  return (data as number) ?? 0;
}
