"use client";

import { ChevronDown } from "lucide-react";
import type { OpenSubstitution } from "@/lib/substitutions";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/** Text der Zeile unter der Liste: „N weitere passen nicht zu deinem Filter“ bzw. ausgeblendet. */
export function openSubMoreLabel(hidden: OpenSubstitution[], declinedIds: Set<string>): string {
  const O = t.notify.openSubs;
  const declined = hidden.filter((o) => declinedIds.has(o.id)).length;
  if (declined === hidden.length) return fillTemplate(O.moreDeclined, { count: declined });
  if (declined > 0) return fillTemplate(O.moreMixed, { count: hidden.length });
  return hidden.length === 1 ? O.moreOneNotMatching : fillTemplate(O.moreNotMatching, { count: hidden.length });
}

/** Grund in einer gedimmten Zeile: „Kann nicht“ oder warum der Filter nicht passt. */
export function openSubReasonLabel(o: OpenSubstitution, declined: boolean): string {
  const O = t.notify.openSubs;
  if (declined) return O.declined;
  return O.reasons[o.reason ?? "other"] ?? O.reasons.other;
}

/** Dezente Zeile unter der Liste, klappt die übrigen Ausschreibungen auf und wieder zu. */
export function OpenSubMoreToggle({
  hidden,
  declinedIds,
  open,
  onToggle,
  className,
}: {
  hidden: OpenSubstitution[];
  declinedIds: Set<string>;
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const O = t.notify.openSubs;
  if (hidden.length === 0) return null;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={cn(
        "flex w-full items-center gap-1 text-left text-[13px] text-muted-foreground hover:text-foreground",
        className,
      )}
      data-testid="open-substitutions-more"
    >
      <span>
        {openSubMoreLabel(hidden, declinedIds)} – <span className="font-semibold underline-offset-2 hover:underline">{open ? O.moreHide : O.moreShow}</span>
      </span>
      <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
    </button>
  );
}

/** Kennzeichen „Rundfrage“: das Studio fragt alle, auch außerhalb des eigenen Filters. */
export function RundfrageBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-block rounded-md bg-tag-lavender/15 px-1.5 align-middle text-[11px] leading-[18px] font-bold text-tag-lavender",
        className,
      )}
      data-testid="open-substitution-rundfrage"
    >
      {t.notify.openSubs.rundfrage}
    </span>
  );
}
