"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { PILL_ACTIVE, PILL_ACTIVE_COUNT } from "@/lib/pillStyles";
import { cn } from "@/lib/utils";

/**
 * Auswahl als Pills: bis drei Optionen direkt antippbar (ChoicePills), mehr als drei als eine Pill
 * mit dem aktuellen Wert, die ein Sheet mit allen Optionen öffnet (SelectPill). Aktive Pill türkis.
 */
export type ChoiceOption<V extends string> = {
  value: V;
  label: string;
  count?: number;
  /** Kleines Zeichen vor dem Text (Farbpunkt, Kursart-Icon). */
  mark?: ReactNode;
};

const pillBase =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap transition-colors";
const pillIdle = "border-border bg-card text-foreground/85 hover:border-muted-foreground";

export function ChoicePills<V extends string>({
  options,
  value,
  onChange,
  label,
  className,
  stretch = false,
}: {
  options: ChoiceOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  label: string;
  className?: string;
  /** Pills teilen sich die Breite (z. B. zwei Optionen untereinander gleich breit). */
  stretch?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(stretch ? "grid auto-cols-fr grid-flow-col gap-1.5" : "flex flex-wrap gap-1.5", className)}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(pillBase, stretch && "justify-center", active ? PILL_ACTIVE : pillIdle)}
          >
            {o.mark}
            <span className="truncate">{o.label}</span>
            {o.count != null && (
              <span className={cn("tabular-nums", active ? PILL_ACTIVE_COUNT : "text-muted-foreground")}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Eine Pill mit Pfeil: ohne Auswahl zeigt sie `placeholder`, mit Auswahl den Wert (türkis).
 * Tippen öffnet ein Sheet mit allen Optionen samt Anzahl. `allValue` = Option „Alle“ (gilt als
 * keine Auswahl, Pill bleibt neutral).
 */
export function SelectPill<V extends string>({
  options,
  value,
  onChange,
  placeholder,
  title,
  allValue,
  testId,
}: {
  options: ChoiceOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  placeholder: string;
  title: string;
  allValue?: V;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  const active = Boolean(current) && value !== allValue;
  return (
    <>
      <button
        type="button"
        data-testid={testId}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn(pillBase, "pr-2", active ? PILL_ACTIVE : pillIdle)}
      >
        {active && current?.mark}
        <span className="max-w-40 truncate">{active ? current?.label : placeholder}</span>
        <ChevronDown className={cn("size-3.5", active ? "text-accent-foreground" : "text-muted-foreground")} />
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={title}>
        <ul role="listbox" aria-label={title} className="-mx-2 flex flex-col">
          {options.map((o) => {
            const selected = o.value === value;
            return (
              <li key={o.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-semibold",
                    selected ? "bg-accent text-accent-foreground" : "hover:bg-muted",
                  )}
                >
                  <Check className={cn("size-4 text-primary", !selected && "invisible")} />
                  {o.mark}
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.count != null && <span className="text-muted-foreground tabular-nums">{o.count}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </BottomSheet>
    </>
  );
}
