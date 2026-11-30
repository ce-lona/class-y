"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/** Dokument mit „PDF“ darin: PDF-Vorschau (nie ein Auge). */
export function PdfIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-5", className)}
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <text
        x="12"
        y="17.5"
        textAnchor="middle"
        fontSize="6.5"
        fontWeight="800"
        fill="currentColor"
        stroke="none"
        fontFamily="system-ui,sans-serif"
      >
        PDF
      </text>
    </svg>
  );
}

/** Kleiner Icon-Knopf in Zeilen (Name als aria-label und Tooltip). */
export function IconAction({
  label,
  onClick,
  children,
  testId,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/** Karte eines Blocks: Kopf mit Icon, Titel, Zähler und Hinweis rechts. */
export function BillingBlock({
  icon,
  title,
  count,
  hint,
  action,
  children,
  testId,
  className,
}: {
  icon: ReactNode;
  title: string;
  count?: number;
  hint?: ReactNode;
  /** Knopf rechts im Kopf (z. B. „Gutschriften erstellen“). */
  action?: ReactNode;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <section className={cn("overflow-hidden rounded-xl border border-border bg-card", className)} data-testid={testId}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2.5">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-bold">
          <span className="text-muted-foreground [&>svg]:size-4">{icon}</span>
          <span className="truncate">{title}</span>
          {count != null && <span className="text-xs font-semibold text-muted-foreground tabular-nums">{count}</span>}
        </h2>
        {(hint || action) && (
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
            {action}
          </div>
        )}
      </div>
      <div>{children}</div>
    </section>
  );
}

export function BlockEmpty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}

/**
 * Kompakte Zeile: links Name und Details, dann Tag (eigene Spalte), Betrag und Aktionen.
 * `tagWidth` hält die Tag-Spalte in einer Liste gleich breit.
 */
export function BillingRow({
  name,
  sub,
  tag,
  amount,
  actions,
  testId,
  tagWidth = "w-[112px]",
  muted = false,
}: {
  name: ReactNode;
  sub?: ReactNode;
  tag?: ReactNode;
  amount?: ReactNode;
  actions?: ReactNode;
  testId?: string;
  tagWidth?: string;
  muted?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid min-h-12 grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-2.5 border-t border-border px-4 py-2 first:border-t-0",
        muted && "opacity-60",
      )}
      data-testid={testId}
    >
      <div className="min-w-0">
        <div className="truncate text-[13px] font-semibold">{name}</div>
        {sub && <div className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{sub}</div>}
      </div>
      <div className={cn("flex", tag ? tagWidth : "w-auto")}>{tag}</div>
      <div className="flex min-w-[84px] flex-col items-end gap-0.5 text-[13px] font-semibold whitespace-nowrap tabular-nums">
        {amount}
      </div>
      <div className="flex items-center">{actions}</div>
    </div>
  );
}

export type TagTone = "open" | "ok" | "warn" | "muted" | "paid";

const TONES: Record<TagTone, string> = {
  open: "bg-link-500/15 text-link-600 dark:text-link-400",
  ok: "bg-success-bg text-success",
  warn: "bg-warning-bg text-warning",
  muted: "bg-muted text-muted-foreground",
  paid: "bg-primary-50 text-primary dark:bg-primary-900/40",
};

export function Tag({ tone, children, title }: { tone: TagTone; children: ReactNode; title?: string }) {
  return (
    <Badge className={cn("font-medium whitespace-nowrap", TONES[tone])} title={title}>
      {children}
    </Badge>
  );
}

/** Zwei Kennzahlen nebeneinander (z. B. Überweisungen | Summe). */
export function Stats({ items }: { items: { label: string; value: ReactNode; testId?: string }[] }) {
  return (
    <div className="flex gap-8">
      {items.map((s) => (
        <div key={s.label}>
          <div className="text-xs font-semibold text-muted-foreground">{s.label}</div>
          <div className="font-heading text-xl font-extrabold tabular-nums" data-testid={s.testId}>
            {s.value}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Schmale Zeile „Name … Betrag“ in Karten rechts. */
export function MiniLine({ label, value, testId }: { label: ReactNode; value: ReactNode; testId?: string }) {
  return (
    <div
      className="flex items-baseline justify-between gap-3 border-b border-dashed border-border py-1.5 text-[13px] last:border-b-0"
      data-testid={testId}
    >
      <span className="min-w-0">{label}</span>
      <b className="tabular-nums whitespace-nowrap">{value}</b>
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-[440px] rounded-2xl border border-border bg-card p-5 shadow-2xl"
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-[15px] font-bold">{title}</h3>
          <IconAction label={t.common.close} onClick={onClose}>
            <X className="size-4" />
          </IconAction>
        </div>
        {children}
      </div>
    </div>
  );
}
