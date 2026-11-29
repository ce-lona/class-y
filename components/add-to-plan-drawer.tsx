"use client";

import { useMemo, useState } from "react";
import { AlertCircle, CalendarPlus, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useCompanyActiveTrainers } from "@/hooks/useCoursePlans";
import { useAddSessionToCoursePlan } from "@/hooks/useCourseReviews";
import { isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import type { CourseReview } from "@/lib/courseReviews";
import { fillTemplate, formatTimeShort, getIsoWeekday } from "@/lib/format";
import { t } from "@/i18n/de";

const R = t.reviews;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function toMinutes(v: string): number {
  const [h, m] = formatTimeShort(v).split(":").map(Number);
  return h * 60 + m;
}

/**
 * Gleiches Muster wie session_matches_plan_slot in der DB: Studio, Wochentag, Kurstyp, Beginn und
 * Ende innerhalb der Zeit-Toleranz. Nur für die Vorschau im Dialog; zugeordnet wird serverseitig.
 */
export function matchesPattern(
  r: CourseReview,
  p: { studioId: string; weekday: number; start: string; end: string; courseTypeId: string },
  tolerance: number,
): boolean {
  return (
    r.studio_id === p.studioId &&
    getIsoWeekday(r.course_date) === p.weekday &&
    r.course_type_id === p.courseTypeId &&
    Math.abs(toMinutes(r.start_time) - toMinutes(p.start)) <= tolerance &&
    Math.abs(toMinutes(r.end_time) - toMinutes(p.end)) <= tolerance
  );
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : ((error as { message?: string })?.message ?? "");
  const known = Object.entries(R.addToPlanErrors).find(([code]) => message.includes(code));
  return known ? known[1] : R.error;
}

/** Prüfliste › Ad-hoc-Kurs als regelmäßigen Kurs in den Kursplan übernehmen. */
export function AddToPlanDrawer({
  companyId,
  review,
  pendingRows,
  timeTolerance,
  onClose,
  onDone,
}: {
  companyId: string;
  review: CourseReview;
  /** Alle offenen Prüfungen (für die Vorschau, wie viele Kurse mit zugeordnet werden). */
  pendingRows: CourseReview[];
  timeTolerance: number;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { data: allCourseTypes } = useCourseTypes(companyId, { approvedOnly: true });
  const courseTypes = allCourseTypes?.filter((ct) => isCourseTypeAvailableInStudio(ct, review.studio_id));
  const { data: trainers } = useCompanyActiveTrainers(companyId);
  const addToPlan = useAddSessionToCoursePlan();

  const [weekday, setWeekday] = useState(String(getIsoWeekday(review.course_date)));
  const [startTime, setStartTime] = useState(formatTimeShort(review.start_time));
  const [endTime, setEndTime] = useState(formatTimeShort(review.end_time));
  const [courseTypeId, setCourseTypeId] = useState(review.course_type_id ?? "");
  const [trainerId, setTrainerId] = useState(review.trainer_id);
  const [error, setError] = useState<string | null>(null);

  const trainerKnown = (trainers ?? []).some((tr) => tr.trainer_id === trainerId);
  const courseTypeKnown = (courseTypes ?? []).some((ct) => ct.id === courseTypeId);

  const matchCount = useMemo(() => {
    if (!courseTypeId || !startTime || !endTime) return 0;
    return pendingRows.filter(
      (r) =>
        r.session_id !== review.session_id &&
        r.review_reasons.includes("adhoc") &&
        matchesPattern(
          r,
          { studioId: review.studio_id, weekday: Number(weekday), start: startTime, end: endTime, courseTypeId },
          timeTolerance,
        ),
    ).length;
  }, [pendingRows, review, weekday, startTime, endTime, courseTypeId, timeTolerance]);

  async function submit() {
    setError(null);
    if (!courseTypeKnown || !trainerKnown) {
      setError(R.addToPlanErrors.slot_incomplete);
      return;
    }
    if (endTime <= startTime) {
      setError(R.addToPlanErrors.invalid_time_range);
      return;
    }
    try {
      const result = await addToPlan.mutateAsync({
        sessionId: review.session_id,
        weekday: Number(weekday),
        startTime,
        endTime,
        courseTypeId,
        trainerId,
      });
      onDone(
        fillTemplate(result.plan_created ? R.addToPlanDone : R.addToPlanDoneExisting, {
          count: result.assigned_count,
        }),
      );
    } catch (e) {
      console.error(e);
      setError(errorText(e));
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={R.addToPlanTitle}
      description={fillTemplate(R.addToPlanDescription, { studio: review.studio_name })}
    >
      <div className="space-y-4" data-testid="add-to-plan-drawer">
        <div className="space-y-1.5">
          <Label htmlFor="atp-weekday">{t.plans.weekday}</Label>
          <Select value={weekday} onValueChange={(v) => v && setWeekday(v)}>
            <SelectTrigger id="atp-weekday" className="w-full">
              <SelectValue>
                {(value: string) => t.plans.weekdays[Number(value) as keyof typeof t.plans.weekdays]}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {WEEKDAYS.map((day) => (
                <SelectItem key={day} value={String(day)}>
                  {t.plans.weekdays[day]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="atp-start">{t.plans.startTime}</Label>
            <Input id="atp-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="atp-end">{t.plans.endTime}</Label>
            <Input id="atp-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="atp-course-type">{t.plans.courseType}</Label>
          <Select value={courseTypeId} onValueChange={(v) => v && setCourseTypeId(v)}>
            <SelectTrigger id="atp-course-type" className="w-full">
              <SelectValue placeholder={t.plans.selectCourseType}>
                {(value: string) =>
                  courseTypes?.find((ct) => ct.id === value)?.name ?? t.plans.selectCourseType
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(courseTypes ?? []).map((ct) => (
                <SelectItem key={ct.id} value={ct.id}>
                  {ct.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="atp-trainer">{t.plans.trainer}</Label>
          <Select value={trainerId} onValueChange={(v) => v && setTrainerId(v)}>
            <SelectTrigger id="atp-trainer" className="w-full">
              <SelectValue placeholder={t.plans.selectTrainer}>
                {(value: string) => {
                  const tr = trainers?.find((x) => x.trainer_id === value);
                  return tr ? tr.full_name || tr.email : t.plans.selectTrainer;
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(trainers ?? []).map((tr) => (
                <SelectItem key={tr.trainer_id} value={tr.trainer_id}>
                  {tr.full_name || tr.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{R.addToPlanTrainerHint}</p>
        </div>

        <div className="flex gap-2 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <div className="space-y-1">
            <p>{R.addToPlanValidFrom}</p>
            <p className="font-medium text-foreground" data-testid="add-to-plan-matches">
              {matchCount > 0
                ? fillTemplate(R.addToPlanMatches, { count: matchCount, tolerance: timeTolerance })
                : R.addToPlanNoMatches}
            </p>
          </div>
        </div>

        {error && (
          <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
            <AlertCircle className="size-4 shrink-0" />
            <span>{error}</span>
          </p>
        )}

        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onClose} className="flex-1">
            {t.common.cancel}
          </Button>
          <Button type="button" onClick={submit} disabled={addToPlan.isPending} className="flex-1 gap-1.5">
            <CalendarPlus className="size-4" />
            <span>{R.addToPlanConfirm}</span>
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
