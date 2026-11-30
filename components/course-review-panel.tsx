"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarPlus, Check } from "lucide-react";
import { AddToPlanDrawer } from "@/components/add-to-plan-drawer";
import { deviationText, reasonStyle } from "@/components/course-review-list";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ReviewButton, ReviewCard, ReviewMeta, ReviewRow, reviewLinkClass } from "@/components/list-page";
import { useCourseReviews, useReviewCourseSessions } from "@/hooks/useCourseReviews";
import type { CourseReview } from "@/lib/courseReviews";
import { fillTemplate, formatShortDayMonth, formatTimeShort, getIsoWeekday } from "@/lib/format";
import { isMonthInvoicedError } from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Kurse › oben: offene Prüfungen (Abweichungen vom Kursplan) aus allen Zeiträumen.
 * Kompakt, die ersten drei sichtbar, Rest aufklappbar. Verschwindet, wenn nichts offen ist.
 * Die volle Liste mit Verlauf (bestätigt / abgelehnt) bleibt unter `?view=review`.
 */
export function CourseReviewPanel({
  companyId,
  studioId,
}: {
  companyId: string;
  /** Globaler Studio-Filter (null = alle Studios). */
  studioId: string | null;
}) {
  const R = t.reviews;
  const { data: pendingAll } = useCourseReviews(companyId || undefined, "pending");
  const review = useReviewCourseSessions();
  const [confirmAll, setConfirmAll] = useState(false);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [addingToPlan, setAddingToPlan] = useState<CourseReview | null>(null);

  const rows = useMemo(
    () => (pendingAll ?? []).filter((r) => !studioId || r.studio_id === studioId),
    [pendingAll, studioId],
  );
  const count = rows.length;

  async function decide(ids: string[], decision: "approved" | "rejected", note?: string) {
    setMessage(null);
    try {
      const n = await review.mutateAsync({ sessionIds: ids, decision, note: note ?? null });
      setRejecting(null);
      setRejectNote("");
      setConfirmAll(false);
      setMessage(fillTemplate(decision === "approved" ? R.approvedMessage : R.rejectedMessage, { count: n }));
    } catch (error) {
      console.error(error);
      setMessage(isMonthInvoicedError(error) ? t.platformInvoices.lockError : R.error);
    }
  }

  if (count === 0 && !addingToPlan) return null;

  return (
    <>
      <ReviewCard
        testId="course-review-panel"
        title={count === 1 ? t.overview.reviewsOne : fillTemplate(t.overview.reviews, { count })}
        reason={R.panelScope}
        message={message}
        actions={
          confirmAll ? (
            <>
              <span className="mr-1 text-[13.5px] font-semibold">{fillTemplate(R.approveAllConfirm, { count })}</span>
              <ReviewButton onClick={() => setConfirmAll(false)}>{t.common.cancel}</ReviewButton>
              <ReviewButton
                primary
                disabled={review.isPending}
                onClick={() => decide(rows.map((r) => r.session_id), "approved")}
              >
                <Check />
                {R.approveAllYes}
              </ReviewButton>
            </>
          ) : (
            <>
              <Link href="/monitoring?view=review" className={reviewLinkClass()}>
                {R.history}
              </Link>
              {count > 1 && (
                <ReviewButton primary onClick={() => setConfirmAll(true)}>
                  <Check />
                  {R.approveSelected}
                </ReviewButton>
              )}
            </>
          )
        }
      >
        {rows.map((r) => {
          const weekday =
            t.plans.weekdaysShort[getIsoWeekday(r.course_date) as keyof typeof t.plans.weekdaysShort];
          const detail = deviationText(r);
          return (
            <ReviewRow
              key={r.session_id}
              testId="course-review-row"
              what={
                <>
                  <span className="font-semibold">{r.course_type_name ?? t.trainer.adHocBadge}</span>
                  <ReviewMeta>
                    <span className="tabular-nums">
                      {weekday} {formatShortDayMonth(r.course_date)} {formatTimeShort(r.start_time)}
                    </span>{" "}
                    · {r.studio_name}
                  </ReviewMeta>
                </>
              }
              who={r.trainer_name}
              hint={
                <span className="flex min-w-0 items-center gap-1.5" title={r.notes ? `${detail} · „${r.notes}“` : detail}>
                  {r.review_reasons.map((reason) => (
                    <Badge key={reason} className={cn("shrink-0 px-1.5 text-[11px]", reasonStyle[reason])}>
                      {R.reasons[reason]}
                    </Badge>
                  ))}
                  <span className="truncate text-[13px] text-muted-foreground">{detail}</span>
                </span>
              }
              actions={
                rejecting === r.session_id ? null : (
                  <>
                    {r.review_reasons.includes("adhoc") && r.course_type_id && (
                      <ReviewButton
                        disabled={review.isPending}
                        onClick={() => {
                          setMessage(null);
                          setAddingToPlan(r);
                        }}
                      >
                        <CalendarPlus />
                        {R.addToPlan}
                      </ReviewButton>
                    )}
                    <ReviewButton
                      disabled={review.isPending}
                      onClick={() => {
                        setRejecting(r.session_id);
                        setRejectNote("");
                      }}
                    >
                      {R.reject}
                    </ReviewButton>
                    <ReviewButton
                      primary
                      disabled={review.isPending}
                      onClick={() => decide([r.session_id], "approved")}
                    >
                      <Check />
                      {R.approve}
                    </ReviewButton>
                  </>
                )
              }
              below={
                rejecting === r.session_id ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <Input
                      autoFocus
                      value={rejectNote}
                      maxLength={500}
                      placeholder={R.rejectNotePlaceholder}
                      onChange={(e) => setRejectNote(e.target.value)}
                      className="h-8 max-w-sm text-sm"
                      aria-label={R.rejectNotePlaceholder}
                    />
                    <ReviewButton onClick={() => setRejecting(null)}>{t.common.cancel}</ReviewButton>
                    <ReviewButton
                      className="text-destructive hover:bg-destructive-bg hover:text-destructive"
                      disabled={review.isPending}
                      onClick={() => decide([r.session_id], "rejected", rejectNote)}
                    >
                      {R.rejectConfirm}
                    </ReviewButton>
                  </div>
                ) : undefined
              }
            />
          );
        })}
      </ReviewCard>

      {addingToPlan && (
        <AddToPlanDrawer
          key={addingToPlan.session_id}
          companyId={companyId}
          review={addingToPlan}
          pendingRows={pendingAll ?? []}
          onClose={() => setAddingToPlan(null)}
          onDone={(text) => {
            setAddingToPlan(null);
            setMessage(text);
          }}
        />
      )}
    </>
  );
}
