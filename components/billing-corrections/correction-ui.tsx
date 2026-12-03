"use client";

import { Check, X } from "lucide-react";
import { StatusTag } from "@/components/status-tag";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import type {
  CorrectionItemStatus,
  CorrectionKind,
  CorrectionValues,
  EmploymentType,
} from "@/lib/billingCorrections";
import { fillTemplate as fill, formatShortDayMonth, getIsoWeekday } from "@/lib/format";
import type { TagColor } from "@/lib/listFilters";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Gemeinsame Bausteine für „Korrektur mit Vorschlägen“: Fall-Icon, Status, einzeilige Beschreibung
 * eines Punkts (Trainer-Dialog, Korrekturverlauf, Admin-Liste).
 */

const T = t.corrections;

const KIND_STYLE: Record<CorrectionKind, { cls: string; sign: string }> = {
  missing_session: { cls: "bg-success-bg text-success", sign: "+" },
  extra_session: { cls: "bg-destructive-bg text-destructive", sign: "−" },
  session_change: { cls: "bg-warning-bg text-warning", sign: "✎" },
  contract_rate: { cls: "bg-note-bg text-note", sign: "€" },
  contract_type: { cls: "bg-accent text-accent-foreground", sign: "⇄" },
  other: { cls: "bg-muted text-muted-foreground", sign: "…" },
};

export const CORRECTION_KINDS: CorrectionKind[] = [
  "missing_session",
  "extra_session",
  "session_change",
  "contract_type",
  "contract_rate",
  "other",
];

export function KindIcon({ kind, size = "sm", className }: { kind: CorrectionKind; size?: "sm" | "md"; className?: string }) {
  const s = KIND_STYLE[kind];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md font-bold",
        size === "sm" ? "size-5 text-[12px]" : "size-8 text-sm",
        s.cls,
        className,
      )}
    >
      {s.sign}
    </span>
  );
}

const STATUS_COLOR: Record<CorrectionItemStatus, TagColor> = {
  open: "gray",
  accepted: "sage",
  adjusted: "sage",
  rejected: "coral",
  done: "sage",
};

export function CorrectionStatusTag({ status }: { status: CorrectionItemStatus }) {
  return <StatusTag color={STATUS_COLOR[status]}>{T.status[status]}</StatusTag>;
}

/** Grünes Häkchen (übernommen/erledigt) oder rotes Kreuz (abgelehnt); offen = nichts. */
export function StatusIcon({ status, className }: { status: CorrectionItemStatus; className?: string }) {
  if (status === "open") return null;
  const ok = status !== "rejected";
  return (
    <span
      title={T.status[status]}
      aria-label={T.status[status]}
      className={cn(
        "inline-flex size-4.5 shrink-0 items-center justify-center rounded-full",
        ok ? "bg-success-bg text-success" : "bg-destructive-bg text-destructive",
        className,
      )}
    >
      {ok ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}
    </span>
  );
}

/** „Do 19.11.“ */
export function dayLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const wd = getIsoWeekday(iso) as keyof typeof t.plans.weekdaysShort;
  return `${t.plans.weekdaysShort[wd]} ${formatShortDayMonth(iso)}`;
}

export function sinceLabel(validFrom: string | null | undefined): string {
  return validFrom ? fill(T.sinceMonth, { month: formatMonth(validFrom.slice(0, 7)) }) : T.sinceAlways;
}

export function employmentLabel(type: EmploymentType | string | null | undefined): string {
  return type ? (T.employmentTypes[type as EmploymentType] ?? type) : "–";
}

export function rateModelLabel(model: string | null | undefined): string {
  return model ? (t.contracts.rateModels[model as keyof typeof t.contracts.rateModels] ?? model) : "";
}

const time = (v: string | null | undefined) => (v ? v.slice(0, 5) : "");

/** Kurs als „Do 19.11. · 19:00–20:00 · Bodyworkout · City Nord“. */
export function courseText(v: CorrectionValues | null | undefined, withStudio = true): string {
  if (!v) return "";
  return [
    dayLabel(v.date),
    v.start_time && v.end_time ? `${time(v.start_time)}–${time(v.end_time)}` : null,
    v.course_type_name,
    withStudio ? v.studio_name : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface FieldChange {
  key: "start_time" | "end_time" | "course_type" | "studio" | "participant_count";
  label: string;
  from: string;
  to: string;
}

/** Geänderte Felder bei „Kurs falsch erfasst“ (Vorher → wirksamer Vorschlag). */
export function sessionChanges(before: CorrectionValues, eff: CorrectionValues): FieldChange[] {
  const out: FieldChange[] = [];
  const add = (key: FieldChange["key"], from: unknown, to: unknown) => {
    const a = from == null || from === "" ? "–" : String(from);
    const b = to == null || to === "" ? "–" : String(to);
    if (a !== b) out.push({ key, label: T.fields[key], from: a, to: b });
  };
  if ("start_time" in eff) add("start_time", time(before.start_time), time(eff.start_time));
  if ("end_time" in eff) add("end_time", time(before.end_time), time(eff.end_time));
  if ("course_type_id" in eff && eff.course_type_id !== before.course_type_id)
    add("course_type", before.course_type_name, eff.course_type_name ?? eff.course_type_id);
  if ("participant_count" in eff) add("participant_count", before.participant_count, eff.participant_count);
  return out;
}

export function reasonText(v: CorrectionValues): string {
  if (!v.reason) return "";
  const base = T.reasons[v.reason];
  return v.reason === "substituted" && v.substituted_by_name
    ? `${base} (${fill(T.substitutedBy, { name: v.substituted_by_name })})`
    : base;
}

/** Ein Punkt als eine Zeile (ohne Fall-Titel). */
export function pointText(p: {
  kind: CorrectionKind;
  proposal: CorrectionValues;
  before: CorrectionValues;
  adjustment?: CorrectionValues | null;
  note?: string | null;
}): string {
  const eff = { ...p.proposal, ...(p.adjustment ?? {}) };
  const b = p.before ?? {};
  switch (p.kind) {
    case "missing_session":
      return courseText(eff);
    case "extra_session":
      return [courseText(b, false), reasonText(eff)].filter(Boolean).join(" · ");
    case "session_change":
      return [
        dayLabel(b.date),
        b.course_type_name,
        sessionChanges(b, eff)
          .map((c) => `${c.label} ${c.from} → ${c.to}`)
          .join(", "),
      ]
        .filter(Boolean)
        .join(" · ");
    case "contract_type":
      return `${employmentLabel(b.employment_type)} → ${employmentLabel(eff.employment_type)} · ${sinceLabel(eff.valid_from)}`;
    case "contract_rate":
      return `${b.rate_amount != null ? formatEuro(Number(b.rate_amount)) : "–"} → ${
        eff.rate_amount != null ? formatEuro(Number(eff.rate_amount)) : "–"
      } ${rateModelLabel(b.rate_model)} · ${sinceLabel(eff.valid_from)}`;
    default:
      return p.note ?? "";
  }
}

/** Zeile „Icon Titel: Text“ mit optionalem Status rechts (kompakt, einzeilig mit Ellipsis). */
export function PointLine({
  kind,
  text,
  status,
  className,
  testId,
}: {
  kind: CorrectionKind;
  text: string;
  status?: CorrectionItemStatus;
  className?: string;
  testId?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center gap-1.5 text-[12.5px]", className)} data-testid={testId}>
      <KindIcon kind={kind} className="size-4 text-[11px]" />
      <span className="min-w-0 flex-1 truncate" title={`${T.kinds[kind]}: ${text}`}>
        <span className="font-semibold">{T.kinds[kind]}:</span> {text}
      </span>
      {status && <StatusIcon status={status} />}
    </div>
  );
}

/** Ausführlicher Punkt (Trainer-Ansicht): Titel, Status-Tag, Text und Kommentar des Studios. */
export function PointCard({
  kind,
  text,
  status,
  note,
  decisionNote,
  onRemove,
  testId,
}: {
  kind: CorrectionKind;
  text: string;
  status?: CorrectionItemStatus;
  note?: string | null;
  decisionNote?: string | null;
  onRemove?: () => void;
  testId?: string;
}) {
  return (
    <div
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 gap-y-0.5 rounded-lg border border-border bg-card px-3 py-2 text-[13px]"
      data-testid={testId}
    >
      <KindIcon kind={kind} className="mt-px" />
      <span className="font-semibold">{T.kinds[kind]}</span>
      <span className="flex items-center justify-end">
        {status && <CorrectionStatusTag status={status} />}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={T.request.remove}
            title={T.request.remove}
            className="-mr-1 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </span>
      <span className="col-span-2 col-start-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {text}
        {note && kind !== "other" ? ` · ${fill(T.quoted, { text: note })}` : ""}
        {decisionNote && (
          <span className="mt-0.5 block text-foreground/80">{fill(T.studioSays, { text: decisionNote })}</span>
        )}
      </span>
    </div>
  );
}

/** Zeitstempel als „03.12. 19:42“ (lokale Zeit). */
export function shortDateTime(ts: string | null | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}
