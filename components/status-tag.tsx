import type { ReactNode } from "react";
import type { TagColor } from "@/lib/listFilters";
import { cn } from "@/lib/utils";

/** Punktfarbe je Pastellton (Tokens in app/globals.css, Dark Mode inklusive). */
export const TAG_DOT: Record<TagColor, string> = {
  sage: "bg-tag-sage",
  petrol: "bg-tag-petrol",
  sky: "bg-tag-sky",
  lavender: "bg-tag-lavender",
  rose: "bg-tag-rose",
  sand: "bg-tag-sand",
  coral: "bg-tag-coral",
  gray: "bg-tag-gray",
};

export function TagDot({ color, className }: { color: TagColor; className?: string }) {
  return <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", TAG_DOT[color], className)} />;
}

/**
 * Filterbarer Wert (Status, Kategorie, Rolle) als Punkt auf neutralem grauem Tag. Dieselbe Farbe
 * steht in der Pill und im Spaltenfilter. Farbige Flächen bleiben Handlungsbedarf vorbehalten
 * (siehe HintBadge).
 */
export function StatusTag({
  color,
  children,
  title,
  className,
}: {
  color?: TagColor;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted py-0.5 pr-2.5 pl-2 text-[13px] leading-5 font-medium whitespace-nowrap text-foreground/80",
        !color && "pl-2.5",
        className,
      )}
    >
      {color && <TagDot color={color} />}
      <span className="truncate">{children}</span>
    </span>
  );
}

export type HintTone = "warn" | "danger" | "info" | "neutral";

const HINT_TONE: Record<HintTone, string> = {
  warn: "bg-warning-bg text-warning",
  danger: "bg-destructive-bg text-destructive",
  info: "bg-info-bg text-info",
  neutral: "bg-accent text-accent-foreground",
};

/** Hinweis mit farbiger Fläche, nur für Handlungsbedarf (Prüf-Card, Korrekturwunsch, Löschung). */
export function HintBadge({
  tone = "warn",
  children,
  title,
  className,
}: {
  tone?: HintTone;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 text-[12px] leading-5 font-semibold whitespace-nowrap",
        HINT_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
