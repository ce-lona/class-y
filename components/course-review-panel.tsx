"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarPlus, Check, ChevronDown, ChevronUp } from "lucide-react";
import { AddToPlanDrawer } from "@/components/add-to-plan-drawer";
import { deviationText, reasonStyle } from "@/components/course-review-list";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useCourseReviews, useReviewCourseSessions } from "@/hooks/useCourseReviews";
import type { CourseReview } from "@/lib/courseReviews";
import { fillTemplate, formatShortDayMonth, formatTimeShort, getIsoWeekday } from "@/lib/format";
import { isMonthInvoicedError } from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const PREVIEW = 3;

const textButton =
  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13.5px] font-semibold whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50";
const quietButton = cn(textButton, "text-muted-foreground hover:bg-muted hover:text-foreground");
const okButton = cn(textButton, "text-success hover:bg-success-bg");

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
  const [expanded, setExpanded] = useState(false);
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

  const visible = expanded ? rows : rows.slice(0, PREVIEW);

  return (
    <section
      className="overflow-hidden rounded-xl border border-warning/30 bg-card"
      data-testid="course-review-panel"
      aria-label={R.title}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-warning/30 bg-warning-bg px-3.5 py-2">
        <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden="true" />
        <h2 className="font-heading text-[14.5px] font-bold">
          {count === 1 ? t.overview.reviewsOne : fillTemplate(t.overview.reviews, { count })}
        </h2>
        <span className="text-[13px] text-muted-foreground">{R.panelScope}</span>
        {message && <span className="text-[13px] text-muted-foreground">· {message}</span>}
        <div className="ml-auto flex items-center gap-1">
          {confirmAll ? (
            <>
              <span className="mr-1 text-[13.5px] font-semibold">
                {fillTemplate(R.approveAllConfirm, { count })}
              </span>
              <button type="button" className={quietButton} onClick={() => setConfirmAll(false)}>
                {t.common.cancel}
              </button>
              <button
                type="button"
                className={okButton}
                disabled={review.isPending}
                onClick={() => decide(rows.map((r) => r.session_id), "approved")}
              >
                <Check className="size-3.5" />
                {R.approveAllYes}
              </button>
            </>
          ) : (
            <>
              <Link href="/monitoring?view=review" className={quietButton}>
                {R.history}
              </Link>
              {count > 1 && (
                <button type="button" className={okButton} onClick={() => setConfirmAll(true)}>
                  <Check className="size-3.5" />
                  {R.approveSelected}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <ul className="divide-y divide-border/60">
        {visible.map((r) => {
          const weekday =
            t.plans.weekdaysShort[getIsoWeekday(r.course_date) as keyof typeof t.plans.weekdaysShort];
          const detail = deviationText(r);
          return (
            <li
              key={r.session_id}
              className="grid items-center gap-x-3 gap-y-1 px-3.5 py-1.5 text-sm md:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,1.8fr)_19rem]"
            >
              <div className="truncate">
                <span className="font-semibold">{r.course_type_name ?? t.trainer.adHocBadge}</span>
                <span className="text-[13px] text-muted-foreground tabular-nums">
                  {" "}
                  · {weekday} {formatShortDayMonth(r.course_date)} {formatTimeShort(r.start_time)} · {r.studio_name}
                </span>
              </div>
              <div className="truncate">{r.trainer_name}</div>
              <div className="flex min-w-0 items-center gap-1.5" title={r.notes ? `${detail} · „${r.notes}“` : detail}>
                {r.review_reasons.map((reason) => (
                  <Badge key={reason} className={cn("shrink-0 px-1.5 text-[11px]", reasonStyle[reason])}>
                    {R.reasons[reason]}
                  </Badge>
                ))}
                <span className="truncate text-[13px] text-muted-foreground">{detail}</span>
              </div>
              {rejecting === r.session_id ? (
                <div className="flex flex-wrap items-center gap-1 md:col-span-full">
                  <Input
                    autoFocus
                    value={rejectNote}
                    maxLength={500}
                    placeholder={R.rejectNotePlaceholder}
                    onChange={(e) => setRejectNote(e.target.value)}
                    className="h-8 max-w-sm text-sm"
                    aria-label={R.rejectNotePlaceholder}
                  />
                  <button type="button" className={quietButton} onClick={() => setRejecting(null)}>
                    {t.common.cancel}
                  </button>
                  <button
                    type="button"
                    className={cn(textButton, "text-destructive hover:bg-destructive-bg")}
                    disabled={review.isPending}
                    onClick={() => decide([r.session_id], "rejected", rejectNote)}
                  >
                    {R.rejectConfirm}
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-0.5 md:justify-end">
                  {r.review_reasons.includes("adhoc") && r.course_type_id && (
                    <button
                      type="button"
                      className={quietButton}
                      disabled={review.isPending}
                      onClick={() => {
                        setMessage(null);
                        setAddingToPlan(r);
                      }}
                    >
                      <CalendarPlus className="size-3.5" />
                      {R.addToPlan}
                    </button>
                  )}
                  <button
                    type="button"
                    className={quietButton}
                    disabled={review.isPending}
                    onClick={() => {
                      setRejecting(r.session_id);
                      setRejectNote("");
                    }}
                  >
                    {R.reject}
                  </button>
                  <button
                    type="button"
                    className={okButton}
                    disabled={review.isPending}
                    onClick={() => decide([r.session_id], "approved")}
                  >
                    <Check className="size-3.5" />
                    {R.approve}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {count > PREVIEW && (
        <div className="flex justify-center border-t border-border/60 p-1">
          <button type="button" className={quietButton} onClick={() => setExpanded((v) => !v)}>
            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            {expanded ? R.showLess : fillTemplate(R.showAll, { count })}
          </button>
        </div>
      )}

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
    </section>
  );
}
