"use client";

import { useState } from "react";
import { AlertCircle, Check, Clock, MapPin, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ParticipantsField,
  parseParticipants,
  participantsError,
} from "@/components/session-extra-fields";
import { useStudioColleagues } from "@/hooks/useCourseSessions";
import { useCourseSettings } from "@/hooks/useCourseSettings";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useResolveOverdueCourse } from "@/hooks/useMonitoring";
import { courseSessionErrorCode } from "@/lib/courseSessions";
import { isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import type { MonitoringRow } from "@/lib/monitoring";
import { fillTemplate, formatDateDE, formatTimeShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const R = t.resolveOverdue;
/** Auswahlwert „beide“ bei Team Teach im Plan. */
const BOTH = "__both";

/**
 * Überfälligen Plan-Termin als Company-Admin bzw. Studio-Admin für die Trainer:in erledigen:
 * gegeben (mit geplanter oder anderer Trainer:in, Teilnehmerzahl) oder ausgefallen.
 */
export function ResolveOverdueDrawer({
  companyId,
  row,
  onClose,
}: {
  companyId: string;
  row: MonitoringRow | null;
  onClose: () => void;
}) {
  return (
    <Drawer
      open={!!row}
      onClose={onClose}
      // Heute schon begonnen, aber noch nicht überfällig: neutraler Titel.
      title={row?.status === "planned" ? R.titleStarted : R.title}
      description={R.description}
    >
      {/* key: Formular beim Wechsel des Termins frisch aufsetzen */}
      {row && <ResolveOverdueForm key={row.row_key} companyId={companyId} row={row} onDone={onClose} />}
    </Drawer>
  );
}

function ResolveOverdueForm({
  companyId,
  row,
  onDone,
}: {
  companyId: string;
  row: MonitoringRow;
  onDone: () => void;
}) {
  const [status, setStatus] = useState<"completed" | "cancelled">("completed");
  // Team Teach im Plan: standardmäßig „beide“, sonst die Trainer:in aus dem Plan.
  const [trainerId, setTrainerId] = useState<string>(
    row.trainer_id && row.team_teach_partner_id ? BOTH : (row.trainer_id ?? "")
  );
  const [courseTypeId, setCourseTypeId] = useState<string>("");
  const [participants, setParticipants] = useState("");
  const [notes, setNotes] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: settings } = useCourseSettings(companyId);
  const { data: colleagues } = useStudioColleagues(companyId, row.studio_id);
  const needsCourseType = !row.course_type_id;
  const { data: courseTypes } = useCourseTypes(needsCourseType ? companyId : "", { approvedOnly: true });
  const resolve = useResolveOverdueCourse();

  const participantsMode = settings?.participants_mode ?? "off";
  const studioCourseTypes = (courseTypes ?? []).filter((ct) =>
    isCourseTypeAvailableInStudio(ct, row.studio_id)
  );

  // Geplante Trainer:in(nen) immer anbieten, auch wenn ein Vertrag inzwischen beendet ist.
  // Bei Team Teach im Plan zusätzlich „beide“: zwei Einträge im Team-Teach-Modell.
  const partnerId = row.team_teach_partner_id ?? null;
  const planned = [
    ...(row.trainer_id
      ? [{ trainer_id: row.trainer_id, display_name: row.trainer_name || row.trainer_email || "" }]
      : []),
    ...(partnerId ? [{ trainer_id: partnerId, display_name: row.team_teach_partner_name ?? "" }] : []),
  ];
  const plannedIds = planned.map((o) => o.trainer_id);
  const trainerOptions = [
    ...planned,
    ...(colleagues ?? []).filter((c) => !plannedIds.includes(c.trainer_id)),
  ];
  const bothLabel = fillTemplate(R.teamTeachBoth, { names: planned.map((o) => o.display_name).join(" + ") });
  const trainerLabel = (id: string) => {
    if (id === BOTH) return bothLabel;
    const name = trainerOptions.find((o) => o.trainer_id === id)?.display_name ?? "";
    return plannedIds.includes(id) ? `${name} ${R.plannedSuffix}` : name;
  };
  const canBoth = !!row.trainer_id && !!partnerId && status === "completed";
  const isBoth = canBoth && trainerId === BOTH;
  const isSubstitution =
    !!row.trainer_id && !!trainerId && trainerId !== BOTH && !plannedIds.includes(trainerId);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!row.course_plan_slot_id) return;
    if (!trainerId) {
      setErrorMsg(R.errors.trainer_required);
      return;
    }
    if (needsCourseType && !courseTypeId) {
      setErrorMsg(R.errors.course_type_required);
      return;
    }
    if (status === "completed") {
      const tnError = participantsError(participantsMode, participants);
      if (tnError) {
        setErrorMsg(tnError);
        return;
      }
    }

    try {
      await resolve.mutateAsync({
        slotId: row.course_plan_slot_id,
        date: row.course_date,
        status,
        // „Beide“: erste Person bekommt den Eintrag, die zweite einen Team-Teach-Eintrag.
        // Bei „ausgefallen“ zählt nur der eine Eintrag der ersten Person.
        trainerId: trainerId === BOTH ? row.trainer_id : trainerId,
        teamTeachTrainerId: isBoth ? partnerId : null,
        courseTypeId: needsCourseType ? courseTypeId : null,
        participantCount: participantsMode === "off" ? null : parseParticipants(participants),
        notes,
      });
      onDone();
    } catch (err) {
      const code = courseSessionErrorCode(err);
      setErrorMsg(
        code === "month_invoiced"
          ? t.platformInvoices.lockError
          : code in R.errors
            ? R.errors[code as keyof typeof R.errors]
            : R.errors.generic
      );
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" data-testid="resolve-overdue-form">
      <div className="rounded-xl border border-border bg-background/60 px-4 py-3">
        <p className="font-semibold text-foreground">
          {row.course_type_name ?? row.slot_title ?? t.plans.specialDefaultTitle}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="size-3.5" />
            {formatDateDE(row.course_date)}, {formatTimeShort(row.start_time)} – {formatTimeShort(row.end_time)}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3.5" />
            {row.studio_name}
          </span>
        </p>
      </div>

      <div className="space-y-1.5">
        <Label>{R.question}</Label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-pressed={status === "completed"}
            onClick={() => setStatus("completed")}
            className={cn(
              "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold transition-colors",
              status === "completed"
                ? "border-success bg-success-bg text-success"
                : "border-border bg-background/50 text-muted-foreground hover:text-foreground"
            )}
          >
            <Check className="size-4" />
            <span>{R.statusCompleted}</span>
          </button>
          <button
            type="button"
            aria-pressed={status === "cancelled"}
            onClick={() => setStatus("cancelled")}
            className={cn(
              "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold transition-colors",
              status === "cancelled"
                ? "border-destructive bg-destructive-bg text-destructive"
                : "border-border bg-background/50 text-muted-foreground hover:text-foreground"
            )}
          >
            <XCircle className="size-4" />
            <span>{R.statusCancelled}</span>
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="resolve-trainer">{R.trainerLabel}</Label>
        <Select value={trainerId} onValueChange={(v) => v && setTrainerId(v)}>
          <SelectTrigger id="resolve-trainer" className="w-full">
            <SelectValue placeholder={R.trainerPlaceholder}>
              {(v: string) => (v ? trainerLabel(v) : R.trainerPlaceholder)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {canBoth && <SelectItem value={BOTH}>{bothLabel}</SelectItem>}
            {trainerOptions.map((o) => (
              <SelectItem key={o.trainer_id} value={o.trainer_id}>
                {trainerLabel(o.trainer_id)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isBoth && <p className="text-xs text-muted-foreground">{R.teamTeachBothHint}</p>}
        {isSubstitution && (
          <p className="text-xs text-muted-foreground">
            {fillTemplate(R.substitutionHint, {
              name: row.scheduled_trainer_name ?? row.trainer_name ?? row.trainer_email ?? "",
            })}
          </p>
        )}
      </div>

      {needsCourseType && (
        <div className="space-y-1.5">
          <Label htmlFor="resolve-course-type">{R.courseTypeLabel}</Label>
          <Select value={courseTypeId} onValueChange={(v) => v && setCourseTypeId(v)}>
            <SelectTrigger id="resolve-course-type" className="w-full">
              <SelectValue placeholder={t.trainer.selectCourseType}>
                {(v: string) =>
                  studioCourseTypes.find((ct) => ct.id === v)?.name ?? t.trainer.selectCourseType
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {studioCourseTypes.map((ct) => (
                <SelectItem key={ct.id} value={ct.id}>
                  {ct.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {status === "completed" && (
        <ParticipantsField
          id="resolve-participants"
          mode={participantsMode}
          value={participants}
          onChange={setParticipants}
        />
      )}

      <div className="space-y-1.5">
        <Label htmlFor="resolve-notes">
          {R.notesLabel} <span className="font-normal text-muted-foreground">({t.trainer.optional})</span>
        </Label>
        <textarea
          id="resolve-notes"
          rows={3}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={status === "completed" ? R.notesPlaceholderCompleted : R.notesPlaceholderCancelled}
          className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg bg-destructive-bg px-3.5 py-2.5 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="space-y-2">
        <Button type="submit" size="lg" disabled={resolve.isPending} className="h-11 w-full gap-2">
          <Check className="size-4" />
          <span>{R.save}</span>
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} className="w-full">
          {t.common.cancel}
        </Button>
      </div>
    </form>
  );
}
