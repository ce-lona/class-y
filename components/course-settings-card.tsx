"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Check } from "lucide-react";
import { useCourseSettings, useSaveCourseSettings } from "@/hooks/useCourseSettings";
import { useTransientSaveState } from "@/hooks/useTransientSaveState";
import { DEFAULT_OPEN_SLOT_LABEL, type CourseSettings, type ParticipantsMode } from "@/lib/courseSettings";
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

/** Einstellungen → Kurse: „Kurserfassung“ mit je einer Card für Teilnehmerzahl, Bezahltes Team Teach, offene Slots und Vertretungen. */
export function CourseSettingsCard({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const { data: saved, isLoading } = useCourseSettings(companyId);
  const save = useSaveCourseSettings(companyId);
  const [optimistic, setOptimistic] = useState<CourseSettings | null>(null);
  const feedback = useTransientSaveState();
  // Bezeichnung offener Kursslots: tippen lokal, gespeichert beim Verlassen des Felds.
  const [labelDraft, setLabelDraft] = useState<string | null>(null);

  if (isLoading || !saved) {
    return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  }

  const current = optimistic ?? saved;

  async function applyChange(patch: Partial<CourseSettings>) {
    if (!canEdit) return;
    const next: CourseSettings = { ...current, ...patch };
    setOptimistic(next);
    feedback.markPending();
    try {
      await save.mutateAsync(next);
      setOptimistic(null);
      feedback.markSaved();
    } catch (err) {
      console.error(err);
      setOptimistic(null);
      feedback.markError(T.saveError);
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
    feedback.state.status === "error" ? (
      <span className="text-xs text-destructive">{feedback.state.message}</span>
    ) : feedback.state.status === "saved" ? (
      <span
        key={feedback.state.seq}
        title={T.saved}
        aria-label={T.saved}
        className="inline-flex items-center rounded-full bg-success-bg px-1.5 py-0.5 text-success animate-in fade-in duration-150"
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
        <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card px-4 py-3 lg:mr-3" data-testid="open-slots-setting">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">{T.openSlotsLabel}</span>
            <Segmented
              name={T.openSlotsLabel}
              value={current.open_slots ? "on" : "off"}
              options={teamTeachOptions}
              disabled={!canEdit || save.isPending}
              onChange={(next) => void applyChange({ open_slots: next === "on" })}
            />
          </div>
          <p className="text-xs text-muted-foreground">{T.openSlotsDescription}</p>
          {current.open_slots && (
            <label className="mt-2 block space-y-1">
              <span className="text-xs font-semibold text-muted-foreground">{T.openSlotsNameLabel}</span>
              <Input
                value={labelDraft ?? current.open_slot_label}
                maxLength={24}
                placeholder={DEFAULT_OPEN_SLOT_LABEL}
                disabled={!canEdit}
                onChange={(e) => setLabelDraft(e.target.value)}
                onBlur={() => {
                  if (labelDraft === null) return;
                  const next = labelDraft.trim() || DEFAULT_OPEN_SLOT_LABEL;
                  setLabelDraft(null);
                  if (next !== current.open_slot_label) void applyChange({ open_slot_label: next });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                className="h-8"
              />
              <span className="block text-xs text-muted-foreground">{T.openSlotsNameHint}</span>
            </label>
          )}
        </div>
        <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card px-4 py-3 lg:mr-3" data-testid="substitution-approval-setting">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">{t.substReports.settingLabel}</span>
            <Segmented
              name={t.substReports.settingLabel}
              value={current.substitution_studio_approval ? "on" : "off"}
              options={[
                { value: "on", label: t.substReports.settingOn },
                { value: "off", label: t.substReports.settingOff },
              ]}
              disabled={!canEdit || save.isPending}
              onChange={(next) => void applyChange({ substitution_studio_approval: next === "on" })}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t.substReports.settingDescription}</p>
        </div>
      </div>
    </section>
  );
}
