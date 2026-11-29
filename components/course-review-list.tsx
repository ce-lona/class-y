"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarPlus, Check, ClipboardCheck, Users, X } from "lucide-react";
import { AddToPlanDrawer } from "@/components/add-to-plan-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCourseReviews, useReviewCourseSessions } from "@/hooks/useCourseReviews";
import type { CourseReview, ReviewReason, ReviewStatus } from "@/lib/courseReviews";
import { fillTemplate, formatShortDayMonth, formatTimeShort, getIsoWeekday } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n/de";
import { isMonthInvoicedError } from "@/lib/platformInvoices";

const R = t.reviews;

const reasonStyle: Record<ReviewReason, string> = {
  trainer: "bg-warning-bg text-warning",
  time: "bg-warning-bg text-warning",
  type: "bg-warning-bg text-warning",
  adhoc: "bg-link-500/12 text-link-600 dark:text-link-400",
  team_teach: "bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-200",
};

function minutesDiff(a: string, b: string): number {
  const toMin = (v: string) => {
    const [h, m] = v.split(":").map(Number);
    return h * 60 + m;
  };
  return toMin(a) - toMin(b);
}

/** Erklärt die Abweichung in einer Zeile (Plan gegenüber eingetragen). */
function deviationText(r: CourseReview): string {
  const parts: string[] = [];
  for (const reason of r.review_reasons) {
    if (reason === "adhoc") parts.push(R.detailAdhoc);
    if (reason === "trainer" && r.plan_trainer_name) {
      parts.push(fillTemplate(R.detailTrainer, { name: r.plan_trainer_name }));
    }
    if (reason === "type" && r.plan_course_type_name) {
      parts.push(fillTemplate(R.detailType, { name: r.plan_course_type_name }));
    }
    if (reason === "time" && r.plan_start_time && r.plan_end_time) {
      const start = minutesDiff(formatTimeShort(r.start_time), formatTimeShort(r.plan_start_time));
      const end = minutesDiff(formatTimeShort(r.end_time), formatTimeShort(r.plan_end_time));
      const fmt = (n: number) => (n > 0 ? `+${n}` : String(n));
      parts.push(
        fillTemplate(R.detailTime, {
          plan: `${formatTimeShort(r.plan_start_time)} – ${formatTimeShort(r.plan_end_time)}`,
          start: fmt(start),
          end: fmt(end),
        }),
      );
    }
    if (reason === "team_teach" && r.team_teach_lead_name) {
      parts.push(fillTemplate(R.detailTeamTeach, { name: r.team_teach_lead_name }));
    }
  }
  return parts.join(" · ");
}

/** Kurse › Zu prüfen: Abweichungen vom Kursplan bestätigen oder ablehnen. */
export function CourseReviewList({
  companyId,
  studioId,
  reviewEnabled,
  canConfigure,
  timeTolerance = 10,
}: {
  companyId: string;
  /** Globaler Studio-Filter (null = alle Studios). */
  studioId: string | null;
  reviewEnabled: boolean;
  canConfigure: boolean;
  /** Zeit-Toleranz der Prüfliste in Minuten (company_course_settings). */
  timeTolerance?: number;
}) {
  const [status, setStatus] = useState<ReviewStatus>("pending");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [addingToPlan, setAddingToPlan] = useState<CourseReview | null>(null);
  const { data, isLoading, isError } = useCourseReviews(companyId, status);
  const { data: pendingAll } = useCourseReviews(companyId, "pending");
  const review = useReviewCourseSessions();

  const rows = useMemo(
    () => (data ?? []).filter((r) => !studioId || r.studio_id === studioId),
    [data, studioId],
  );
  const pendingCount = (pendingAll ?? []).filter((r) => !studioId || r.studio_id === studioId).length;
  const selectedIds = rows.filter((r) => selected.has(r.session_id)).map((r) => r.session_id);

  async function decide(ids: string[], decision: "approved" | "rejected", note?: string) {
    setMessage(null);
    try {
      const n = await review.mutateAsync({ sessionIds: ids, decision, note: note ?? null });
      setSelected(new Set());
      setRejecting(null);
      setRejectNote("");
      setMessage(
        fillTemplate(decision === "approved" ? R.approvedMessage : R.rejectedMessage, { count: n }),
      );
    } catch (error) {
      console.error(error);
      setMessage(isMonthInvoicedError(error) ? t.platformInvoices.lockError : R.error);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (!reviewEnabled && pendingCount === 0 && status === "pending") {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-10 text-center">
        <ClipboardCheck className="size-8 text-muted-foreground/40" />
        <p className="max-w-md text-sm text-muted-foreground">{R.disabled}</p>
        {canConfigure && (
          <Link href="/settings?section=courses" className="text-sm font-semibold text-primary hover:underline">
            {R.goToSettings}
          </Link>
        )}
      </div>
    );
  }

  const statusChips: { key: ReviewStatus; label: string }[] = [
    { key: "pending", label: R.chipPending },
    { key: "approved", label: R.chipApproved },
    { key: "rejected", label: R.chipRejected },
  ];

  return (
    <div className="space-y-3" data-testid="course-review-list">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={R.title} className="flex flex-wrap gap-1.5">
          {statusChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              aria-pressed={status === chip.key}
              onClick={() => {
                setStatus(chip.key);
                setSelected(new Set());
                setMessage(null);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
                status === chip.key
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-foreground/80 hover:border-muted-foreground",
              )}
            >
              <span>{chip.label}</span>
              {chip.key === "pending" && (
                <span className={cn("font-bold tabular-nums", status === chip.key ? "text-background/75" : "text-muted-foreground")}>
                  {pendingCount}
                </span>
              )}
            </button>
          ))}
        </div>
        {message && <p className="text-sm text-muted-foreground">{message}</p>}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {isLoading ? (
          <p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>
        ) : isError ? (
          <p className="p-6 text-sm text-destructive">{t.common.error}</p>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-center">
            <ClipboardCheck className="size-8 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">
              {status === "pending" ? R.emptyPending : R.empty}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => {
              const weekday =
                t.plans.weekdaysShort[getIsoWeekday(r.course_date) as keyof typeof t.plans.weekdaysShort];
              return (
                <li key={r.session_id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                  {status === "pending" && (
                    <input
                      type="checkbox"
                      aria-label={R.select}
                      checked={selected.has(r.session_id)}
                      onChange={() => toggle(r.session_id)}
                      className="mt-1 size-4 accent-primary"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold text-foreground">
                        {r.course_type_name ?? t.trainer.adHocBadge}
                      </span>
                      <span className="text-sm text-muted-foreground tabular-nums">
                        {weekday} {formatShortDayMonth(r.course_date)}, {formatTimeShort(r.start_time)} –{" "}
                        {formatTimeShort(r.end_time)} · {r.studio_name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-sm">
                      <span className="font-medium">{r.trainer_name}</span>
                      {r.participant_count != null && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Users className="size-3" />
                          {fillTemplate(t.trainer.participantsShort, { count: r.participant_count })}
                        </span>
                      )}
                      {r.review_reasons.map((reason) => (
                        <Badge key={reason} className={cn("text-[11px]", reasonStyle[reason])}>
                          {R.reasons[reason]}
                        </Badge>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">{deviationText(r)}</p>
                    {r.notes && <p className="text-xs text-muted-foreground italic">„{r.notes}“</p>}
                    {r.review_status !== "pending" && (
                      <p className="text-xs text-muted-foreground">
                        {fillTemplate(r.review_status === "approved" ? R.approvedBy : R.rejectedBy, {
                          name: r.reviewer_name ?? "",
                        })}
                        {r.review_note ? `: ${r.review_note}` : ""}
                      </p>
                    )}
                    {rejecting === r.session_id && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Input
                          value={rejectNote}
                          maxLength={500}
                          placeholder={R.rejectNotePlaceholder}
                          onChange={(e) => setRejectNote(e.target.value)}
                          className="h-8 max-w-sm text-sm"
                          aria-label={R.rejectNotePlaceholder}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={review.isPending}
                          onClick={() => decide([r.session_id], "rejected", rejectNote)}
                        >
                          {R.rejectConfirm}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(null)}>
                          {t.common.cancel}
                        </Button>
                      </div>
                    )}
                  </div>
                  {status === "pending" && rejecting !== r.session_id && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {r.review_reasons.includes("adhoc") && r.course_type_id && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={review.isPending}
                          onClick={() => {
                            setMessage(null);
                            setAddingToPlan(r);
                          }}
                          className="gap-1.5"
                        >
                          <CalendarPlus className="size-3.5" />
                          <span>{R.addToPlan}</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        disabled={review.isPending}
                        onClick={() => decide([r.session_id], "approved")}
                        className="gap-1.5"
                      >
                        <Check className="size-3.5" />
                        <span>{R.approve}</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={review.isPending}
                        onClick={() => {
                          setRejecting(r.session_id);
                          setRejectNote("");
                        }}
                        className="gap-1.5"
                      >
                        <X className="size-3.5" />
                        <span>{R.reject}</span>
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {addingToPlan && (
        <AddToPlanDrawer
          key={addingToPlan.session_id}
          companyId={companyId}
          review={addingToPlan}
          pendingRows={pendingAll ?? []}
          timeTolerance={timeTolerance}
          onClose={() => setAddingToPlan(null)}
          onDone={(text) => {
            setAddingToPlan(null);
            setSelected(new Set());
            setMessage(text);
          }}
        />
      )}

      {status === "pending" && selectedIds.length > 0 && (
        <div className="sticky bottom-3 flex flex-wrap items-center gap-2 rounded-xl bg-foreground px-4 py-2.5 text-background shadow-lg">
          <span className="mr-auto text-sm font-bold">
            {fillTemplate(R.selectedCount, { count: selectedIds.length })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={review.isPending}
            onClick={() => decide(selectedIds, "approved")}
          >
            {R.approveSelected}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-background hover:bg-background/10 hover:text-background"
            onClick={() => setSelected(new Set())}
          >
            {R.clearSelection}
          </Button>
        </div>
      )}
    </div>
  );
}
