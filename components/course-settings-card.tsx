"use client";

import { useState } from "react";
import { Check } from "lucide-react";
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
    <div
      role="radiogroup"
      aria-label={name}
      className="inline-flex shrink-0 flex-wrap gap-0.5 rounded-[9px] border border-border bg-muted p-[2px]"
    >
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => {
              if (!selected) onChange(option.value);
            }}
            className={cn(
              "rounded-[7px] px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-default",
              selected
                ? "bg-card text-foreground shadow-sm ring-1 ring-border"
                : "text-muted-foreground enabled:hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Einstellungen → Kurse: „Kurserfassung“ mit je einer Card für Teilnehmerzahl und Bezahltes Team Teach. */
export function CourseSettingsCard({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const { data: saved, isLoading } = useCourseSettings(companyId);
  const save = useSaveCourseSettings(companyId);
  const [optimistic, setOptimistic] = useState<CourseSettings | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isLoading || !saved) {
    return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  }

  const current = optimistic ?? saved;

  async function applyChange(patch: Partial<CourseSettings>) {
    if (!canEdit) return;
    const next: CourseSettings = { ...current, ...patch };
    setOptimistic(next);
    setError(null);
    setJustSaved(false);
    try {
      await save.mutateAsync(next);
      setOptimistic(null);
      setJustSaved(true);
    } catch (err) {
      console.error(err);
      setOptimistic(null);
      setError(T.saveError);
    }
  }

  const participantOptions = [
    { value: "off", label: T.participantsOff },
    { value: "optional", label: T.participantsOptional },
    { value: "required", label: T.participantsRequired },
  ] as const satisfies readonly { value: ParticipantsMode; label: string }[];

  const teamTeachOptions = [
    { value: "off", label: T.teamTeachOff },
    { value: "on", label: T.teamTeachOn },
  ] as const;

  const saveState =
    error ? (
      <span className="text-xs text-destructive">{error}</span>
    ) : justSaved ? (
      <span
        title={T.saved}
        aria-label={T.saved}
        className="inline-flex items-center rounded-full bg-success-bg px-1.5 py-0.5 text-success"
      >
        <Check className="size-3" />
      </span>
    ) : null;

  return (
    <section data-testid="course-settings" aria-labelledby="course-settings-title">
      <div className="mb-1.5 flex items-center gap-2 px-0.5">
        <h2 id="course-settings-title" className="text-xs font-semibold text-muted-foreground">
          {T.sectionTitle}
        </h2>
        {saveState}
      </div>
      {/* Desktop: im selben Dreier-Raster wie die Kurstypen, je Card eine Spalte breit. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-0">
        <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card px-4 py-3 lg:mr-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">{T.participantsLabel}</span>
            <Segmented
              name={T.participantsLabel}
              value={current.participants_mode}
              options={participantOptions}
              disabled={!canEdit || save.isPending}
              onChange={(next) => void applyChange({ participants_mode: next })}
            />
          </div>
          <p className="text-xs text-muted-foreground">{T.participantsDescription}</p>
        </div>
        <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card px-4 py-3 lg:mr-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">{T.teamTeachLabel}</span>
            <Segmented
              name={T.teamTeachLabel}
              value={current.team_teach ? "on" : "off"}
              options={teamTeachOptions}
              disabled={!canEdit || save.isPending}
              onChange={(next) => void applyChange({ team_teach: next === "on" })}
            />
          </div>
          <p className="text-xs text-muted-foreground">{T.teamTeachDescription}</p>
        </div>
      </div>
    </section>
  );
}
