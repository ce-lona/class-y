"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { needsCreditNoteReconsent, type MyContract } from "@/lib/contracts";
import { cn } from "@/lib/utils";

/**
 * Bausteine der Profilseite (Trainer:innen): kleine graue Abschnittsüberschrift über einer Card,
 * Zeilen mit Label links und Wert rechts, Schalter und Icon-Buttons mit kleiner Rückfrage.
 */

/**
 * Offene Angebote, aktive Verträge mit fehlenden Stammdaten und Zustimmungen zum
 * Gutschriftverfahren in älterer Fassung: hier ist die Person dran.
 */
export function countContractsNeedingAction(contracts: MyContract[] | undefined) {
  return (
    contracts?.filter(
      (c) =>
        c.status === "pending" ||
        (c.status === "active" && (c.master_data_gaps?.length ?? 0) > 0) ||
        needsCreditNoteReconsent(c),
    ).length ?? 0
  );
}

export function SectionHeading({
  icon: Icon,
  title,
  children,
  hideTitle = false,
}: {
  icon: LucideIcon;
  title: string;
  /** Rechte Seite: Zähler, Gespeichert-Hinweis, Icon-Buttons. */
  children?: ReactNode;
  /** Im Sheet steht der Titel schon oben; dann nur die rechte Seite. */
  hideTitle?: boolean;
}) {
  return (
    <div className="mb-1.5 flex h-7 items-center gap-1.5">
      <Icon className={cn("size-3.5 shrink-0 text-muted-foreground", hideTitle && "hidden")} aria-hidden="true" />
      <h2 className={cn("text-xs font-bold text-muted-foreground", hideTitle && "sr-only")}>{title}</h2>
      {children}
    </div>
  );
}

/** Überschrift einer Gruppe innerhalb einer Card (z. B. Kontakt, Anschrift). */
export function GroupHeading({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex h-9 items-center gap-1.5 px-4 pt-1">
      <h3 className="text-xs font-bold text-muted-foreground">{title}</h3>
      {hint && <span className="truncate text-xs text-muted-foreground">· {hint}</span>}
      <span className="flex-1" />
      {children}
    </div>
  );
}

/** Zeile mit Label links und Wert rechts. Feste Mindesthöhe, damit Bearbeiten nichts verschiebt. */
export function Row({
  label,
  children,
  error,
  compact,
}: {
  label: string;
  children: ReactNode;
  error?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-[112px_minmax(0,1fr)] items-center gap-x-2 px-4",
        compact ? "min-h-[27px]" : "min-h-10",
      )}
    >
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
      {error && <p className="col-start-2 pb-1.5 pl-3 text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Wert in der Leseansicht, bündig mit dem Text eines Eingabefelds (h-8, px-3, Rahmen). */
export function Value({ children, muted, title }: { children: ReactNode; muted?: boolean; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "flex h-8 min-w-0 items-center truncate rounded-lg border border-transparent px-3 text-sm",
        muted ? "text-muted-foreground" : "font-semibold",
      )}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

export function Switch({
  checked,
  label,
  disabled,
  title,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  title?: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-[22px] w-10 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-primary" : "bg-input",
      )}
    >
      <span
        className={cn(
          "absolute top-[3px] size-4 rounded-full bg-white shadow-sm transition-[left]",
          checked ? "left-[21px]" : "left-[3px]",
        )}
      />
    </button>
  );
}

export function IconButton({
  label,
  tone,
  type = "button",
  disabled,
  onClick,
  children,
}: {
  label: string;
  tone?: "danger" | "primary";
  type?: "button" | "submit";
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        tone === "danger"
          ? "hover:bg-destructive-bg hover:text-destructive"
          : tone === "primary"
            ? "text-primary hover:bg-primary-50 dark:hover:bg-primary-900/40"
            : "hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/** Icon-Button mit kleiner Rückfrage („Ja“) direkt darunter. */
export function ConfirmIconButton({
  label,
  question,
  yes,
  tone,
  onConfirm,
  children,
}: {
  label: string;
  question: string;
  yes: string;
  tone?: "danger";
  onConfirm: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex">
      <IconButton label={label} tone={tone} onClick={() => setOpen((o) => !o)}>
        {children}
      </IconButton>
      {open && (
        <span
          role="dialog"
          aria-label={label}
          className="absolute top-8 right-0 z-20 w-60 rounded-lg border border-border bg-card p-2.5 text-[13px] shadow-lg"
        >
          <span className="mb-2 block text-foreground/80">{question}</span>
          <span className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
              className={cn(
                "cursor-pointer rounded-md px-3 py-1 text-xs font-semibold text-white",
                tone === "danger" ? "bg-destructive" : "bg-primary",
              )}
            >
              {yes}
            </button>
          </span>
        </span>
      )}
    </span>
  );
}
