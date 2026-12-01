"use client";

import { X } from "lucide-react";
import { SearchSelect } from "@/components/search-select";
import { fillTemplate, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

export interface TrainerChipOption {
  trainer_id: string;
  full_name: string | null;
  email: string;
}

/**
 * Trainer:innen als Chips mit Suche zum Hinzufügen (Kursplan-Dialog, Kurs für Trainer:in
 * eintragen). Die erste Person ist die Trainer:in, eine zweite gibt im Team Teach mit.
 */
export function TrainerChipsField({
  id,
  trainers,
  value,
  onChange,
  max,
  disabled,
  emptyPlaceholder = t.plans.searchTrainer,
  emptyText = t.plans.searchTrainerEmpty,
  searchPlaceholder = t.plans.searchTrainer,
  className,
}: {
  /** ID des Such-Auslösers (für Label und Tests). */
  id: string;
  trainers: TrainerChipOption[];
  value: string[];
  onChange: (next: string[]) => void;
  /** Höchstens so viele Personen (1 ohne, 2 mit Team Teach). */
  max: number;
  disabled?: boolean;
  /** Platzhalter, solange niemand gewählt ist. */
  emptyPlaceholder?: string;
  emptyText?: string;
  /** Platzhalter im Suchfeld der Liste. */
  searchPlaceholder?: string;
  className?: string;
}) {
  const selected = value
    .map((tid) => trainers.find((tr) => tr.trainer_id === tid))
    .filter((tr): tr is TrainerChipOption => !!tr);
  const full = selected.length >= max;
  const addable = trainers
    .filter((tr) => !value.includes(tr.trainer_id))
    .map((tr) => ({ value: tr.trainer_id, label: tr.full_name || tr.email, description: tr.email }))
    .sort((a, b) => a.label.localeCompare(b.label, "de", { sensitivity: "base" }));

  return (
    <div
      className={cn(
        "flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-card px-1.5 py-1",
        className,
      )}
    >
      {selected.map((tr) => {
        const name = tr.full_name || tr.email;
        return (
          <span
            key={tr.trainer_id}
            data-testid="trainer-chip"
            className="inline-flex items-center gap-1.5 rounded-full bg-primary-50 py-0.5 pr-1 pl-0.5 text-sm font-semibold text-primary-700 dark:bg-primary-950/60 dark:text-primary-200"
          >
            <span className="grid size-[22px] place-items-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              {getInitials(tr.full_name, tr.email)}
            </span>
            {name}
            <button
              type="button"
              onClick={() => onChange(value.filter((x) => x !== tr.trainer_id))}
              aria-label={fillTemplate(t.plans.removeTrainerNamed, { name })}
              title={t.plans.removeTrainer}
              className="grid size-5 place-items-center rounded-full opacity-70 hover:bg-foreground/10 hover:opacity-100"
            >
              <X className="size-3" />
            </button>
          </span>
        );
      })}
      {!full && (
        <SearchSelect
          id={id}
          aria-label={selected.length ? t.plans.addSecondTrainer : emptyPlaceholder}
          className="h-7 min-w-36 flex-1 border-0 bg-transparent px-1.5 focus-visible:ring-2"
          value=""
          onValueChange={(tid) => onChange(value.includes(tid) ? value : [...value, tid])}
          disabled={disabled}
          options={addable}
          placeholder={selected.length ? t.plans.addSecondTrainer : emptyPlaceholder}
          searchPlaceholder={searchPlaceholder}
          emptyText={emptyText}
        />
      )}
    </div>
  );
}
