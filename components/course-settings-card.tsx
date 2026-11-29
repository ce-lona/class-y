"use client";

import { useState } from "react";
import { ClipboardCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCourseSettings, useSaveCourseSettings } from "@/hooks/useCourseSettings";
import type { CourseSettings, ParticipantsMode } from "@/lib/courseSettings";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.courseSettings;

function Segmented<V extends string>({
  name,
  value,
  options,
  disabled,
  onChange,
}: {
  name: string;
  value: V;
  options: readonly { value: V; label: string }[];
  disabled: boolean;
  onChange: (next: V) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="inline-flex flex-wrap rounded-lg border border-border bg-muted/50 p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-default",
            value === option.value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground enabled:hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function CheckRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className={cn("flex items-start gap-3 p-3.5", !disabled && "cursor-pointer")}
    >
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

/** Einstellungen → Kurserfassung: Teilnehmerzahl, Team Teach und Prüfliste je Company. */
export function CourseSettingsCard({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const { data: saved, isLoading } = useCourseSettings(companyId);
  const save = useSaveCourseSettings(companyId);
  const [draft, setDraft] = useState<CourseSettings | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (isLoading || !saved) {
    return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  }

  const current = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const toleranceValid =
    Number.isInteger(current.review_time_tolerance_min) &&
    current.review_time_tolerance_min >= 0 &&
    current.review_time_tolerance_min <= 120;

  function update(patch: Partial<CourseSettings>) {
    setMessage(null);
    setDraft({ ...current, ...patch });
  }

  async function handleSave() {
    if (!draft || !toleranceValid) return;
    try {
      await save.mutateAsync(draft);
      setDraft(null);
      setMessage(T.saved);
    } catch (error) {
      console.error(error);
      setMessage(T.saveError);
    }
  }

  const participantOptions = [
    { value: "off", label: T.participantsOff },
    { value: "optional", label: T.participantsOptional },
    { value: "required", label: T.participantsRequired },
  ] as const satisfies readonly { value: ParticipantsMode; label: string }[];

  return (
    <div className="space-y-6" data-testid="course-settings">
      <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
        <div>
          <h2 className="flex items-center gap-2 font-heading text-lg font-bold">
            <Users className="size-5 text-primary" />
            <span>{T.entryTitle}</span>
          </h2>
          <p className="text-sm text-muted-foreground">{canEdit ? T.entryHint : T.readOnly}</p>
        </div>

        <div className="divide-y divide-border rounded-xl border border-border">
          <div className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{T.participantsLabel}</p>
              <p className="text-xs text-muted-foreground">
                {T.participantsHints[current.participants_mode]}
              </p>
            </div>
            <Segmented
              name={T.participantsLabel}
              value={current.participants_mode}
              options={participantOptions}
              disabled={!canEdit}
              onChange={(next) => update({ participants_mode: next })}
            />
          </div>
          <CheckRow
            id="course-settings-team-teach"
            label={T.teamTeachLabel}
            hint={T.teamTeachHint}
            checked={current.team_teach}
            disabled={!canEdit}
            onChange={(next) => update({ team_teach: next })}
          />
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
        <div>
          <h2 className="flex items-center gap-2 font-heading text-lg font-bold">
            <ClipboardCheck className="size-5 text-primary" />
            <span>{T.reviewTitle}</span>
          </h2>
          <p className="text-sm text-muted-foreground">{T.reviewHint}</p>
        </div>

        <div className="divide-y divide-border rounded-xl border border-border">
          <CheckRow
            id="course-settings-review"
            label={T.reviewLabel}
            hint={T.reviewLabelHint}
            checked={current.review_deviations}
            disabled={!canEdit}
            onChange={(next) => update({ review_deviations: next })}
          />
          <div
            className={cn(
              "flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between",
              !current.review_deviations && "opacity-60",
            )}
          >
            <div className="min-w-0">
              <label htmlFor="course-settings-tolerance" className="text-sm font-semibold">
                {T.toleranceLabel}
              </label>
              <p className="text-xs text-muted-foreground">{T.toleranceHint}</p>
            </div>
            <div className="flex items-center gap-2">
              <Input
                id="course-settings-tolerance"
                type="number"
                min={0}
                max={120}
                className="w-20 text-right"
                value={Number.isNaN(current.review_time_tolerance_min) ? "" : current.review_time_tolerance_min}
                disabled={!canEdit || !current.review_deviations}
                aria-invalid={!toleranceValid}
                onChange={(e) => update({ review_time_tolerance_min: e.target.valueAsNumber })}
              />
              <span className="text-sm text-muted-foreground">{T.minutes}</span>
            </div>
          </div>
          <CheckRow
            id="course-settings-hold"
            label={T.holdLabel}
            hint={T.holdHint}
            checked={current.review_hold_unreviewed}
            disabled={!canEdit || !current.review_deviations}
            onChange={(next) => update({ review_hold_unreviewed: next })}
          />
        </div>
      </section>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={!dirty || !toleranceValid || save.isPending}
            disabledReason={!dirty ? t.hints.noChanges : !toleranceValid ? t.hints.toleranceInvalid : null}
            onClick={handleSave}>
            {t.common.save}
          </Button>
          {!toleranceValid && <p className="text-sm text-destructive">{T.toleranceInvalid}</p>}
          {message && <p className="text-sm text-muted-foreground">{message}</p>}
        </div>
      )}
    </div>
  );
}
