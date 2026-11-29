"use client";

import type { ReactNode } from "react";
import { fillTemplate } from "@/lib/format";
import { t } from "@/i18n/de";

/** Leiste für die Mehrfachauswahl, unten an der Tabelle klebend. */
export function BulkBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div
      role="toolbar"
      aria-label={t.bulk.label}
      data-testid="bulk-bar"
      className="sticky bottom-3 z-10 mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-foreground py-2 pr-2.5 pl-4 text-background shadow-xl"
    >
      <b className="mr-auto">{fillTemplate(t.bulk.selected, { count })}</b>
      {children}
      <button
        type="button"
        onClick={onClear}
        className="rounded-lg border border-background/35 px-3 py-1.5 text-[13.5px] font-semibold hover:bg-background/10"
      >
        {t.bulk.clear}
      </button>
    </div>
  );
}

/** Knopf in der BulkBar (primär = hell gefüllt). */
export function BulkButton({
  primary = false,
  disabled,
  onClick,
  children,
}: {
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={
        primary
          ? "inline-flex items-center gap-1.5 rounded-lg border border-background bg-background px-3 py-1.5 text-[13.5px] font-semibold text-foreground disabled:opacity-60"
          : "inline-flex items-center gap-1.5 rounded-lg border border-background/35 px-3 py-1.5 text-[13.5px] font-semibold hover:bg-background/10 disabled:opacity-60"
      }
    >
      {children}
    </button>
  );
}
