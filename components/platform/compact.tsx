"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Bausteine der Plattform-Seiten im kompakten Stil der Übersicht: kleine graue Überschriften mit
 * Icon, Karten ohne große Kopfzeilen, Zeilen mit Bezeichnung links und Wert rechts.
 */

/** Kleine graue Überschrift über einer Karte (wie „Zu prüfen“ in der Übersicht). */
export function SectionHeading({
  icon: Icon,
  title,
  meta,
  children,
}: {
  icon: LucideIcon;
  title: string;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mb-2 flex min-h-7 items-center gap-1.5 px-0.5 text-[12.5px] font-bold text-muted-foreground">
      <Icon className="size-[15px] shrink-0" aria-hidden="true" />
      <h2>{title}</h2>
      {meta}
      <span className="flex-1" />
      {children}
    </div>
  );
}

/** Zähler neben einer Überschrift; `warn` färbt ihn amber („zu prüfen“). */
export function HeadingCount({ value, warn }: { value: number; warn?: boolean }) {
  if (warn)
    return (
      <span className="rounded-full bg-warning-bg px-1.5 text-xs leading-[18px] text-warning tabular-nums">{value}</span>
    );
  return <span className="tabular-nums">· {value}</span>;
}

/** Karte mit kleiner grauer Überschrift in Großbuchstaben, Aktion rechts daneben. */
export function MiniCard({
  icon: Icon,
  title,
  meta,
  action,
  children,
  className,
  testId,
}: {
  icon: LucideIcon;
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section
      className={cn("rounded-xl border border-border bg-card px-4 pt-2.5 pb-3 text-[13.5px]", className)}
      data-testid={testId}
    >
      <div className="flex min-h-8 items-center gap-2">
        <h2 className="flex min-w-0 flex-1 items-center gap-1.5 text-[11.5px] font-bold tracking-[0.06em] text-muted-foreground uppercase">
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{title}</span>
          {meta}
        </h2>
        {action && <div className="flex shrink-0 items-center gap-1">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** Zeile in einer MiniCard: Bezeichnung links (grau), Inhalt rechts. */
export function KV({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-8 items-center justify-between gap-3 border-t border-border/60 py-1.5 first:border-t-0", className)}>
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right">{children}</span>
    </div>
  );
}

/** Listenzeile in einer MiniCard (mit Trennlinie, die erste ohne). */
export const rowClass = "flex min-h-9 items-center justify-between gap-3 border-t border-border/60 py-1.5 first:border-t-0";

/** Kleines Status-Pill wie im Prototyp. */
export function StatusPill({
  tone,
  children,
  title,
}: {
  tone: "ok" | "warn" | "bad" | "muted";
  children: ReactNode;
  title?: string;
}) {
  const cls = {
    ok: "bg-success-bg text-success",
    warn: "bg-warning-bg text-warning",
    bad: "bg-destructive-bg text-destructive",
    muted: "bg-muted text-muted-foreground",
  }[tone];
  return (
    <span title={title} className={cn("inline-block rounded-md px-2 py-px text-[12px] font-bold whitespace-nowrap", cls)}>
      {children}
    </span>
  );
}
