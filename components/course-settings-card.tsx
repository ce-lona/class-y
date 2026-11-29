"use client";

import { useState } from "react";
import { Check, Users } from "lucide-react";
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

/** Einstellungen → Kurse: flache einzeilige Leiste für Teilnehmerzahl & Bezahltes Team Teach. */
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

  return (
    <section
      data-testid="course-settings"
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-2.5"
    >
      <div className="flex items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <Users className="size-3.5" />
        </span>
        <h2 className="font-heading text-sm font-extrabold tracking-tight">{T.entryTitle}</h2>
        {justSaved && !error && (
          <span
            title={T.saved}
            aria-label={T.saved}
            className="inline-flex items-center gap-1 rounded-full bg-success-bg px-2 py-0.5 text-[11px] font-bold text-success"
          >
            <Check className="size-3" />
          </span>
        )}
        {error && <span className="text-xs text-destructive">{error}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">{T.participantsLabel}</span>
          <Segmented
            name={T.participantsLabel}
            value={current.participants_mode}
            options={participantOptions}
            disabled={!canEdit || save.isPending}
            onChange={(next) => void applyChange({ participants_mode: next })}
          />
        </div>

        <span aria-hidden="true" className="hidden h-5 w-px bg-border sm:inline-block" />

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">{T.teamTeachLabel}</span>
          <Segmented
            name={T.teamTeachLabel}
            value={current.team_teach ? "on" : "off"}
            options={teamTeachOptions}
            disabled={!canEdit || save.isPending}
            onChange={(next) => void applyChange({ team_teach: next === "on" })}
          />
        </div>
      </div>
    </section>
  );
}
