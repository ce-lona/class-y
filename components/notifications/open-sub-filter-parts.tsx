"use client";

import { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { GroupDot } from "@/components/course-type-groups-card";
import type { FilterCompanyOptions } from "@/hooks/useNotifications";
import type { TrainerStudioSlot } from "@/lib/courseSessions";
import type { OpenSubFilter, TimeRow } from "@/lib/notifications";
import { fillTemplate, formatTimeShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const F = () => t.notify.filter;
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export function dayShort(d: number): string {
  return t.plans.weekdaysShort[d as 1 | 2 | 3 | 4 | 5 | 6 | 7];
}

/** „Mo–Fr“, „Mo, Do“, „Sa, So“. */
export function daysLabel(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (const d of [...sorted.slice(1), 99]) {
    if (d === prev + 1) {
      prev = d;
      continue;
    }
    parts.push(prev - start >= 2 ? `${dayShort(start)}–${dayShort(prev)}` : start === prev ? dayShort(start) : `${dayShort(start)}, ${dayShort(prev)}`);
    start = d;
    prev = d;
  }
  return parts.join(", ");
}

export function timeRowLabel(r: TimeRow): string {
  const time =
    !r.from && !r.to
      ? F().allDay
      : !r.to
        ? `${F().rowFrom} ${r.from}`
        : !r.from
          ? `${F().rowTo} ${r.to}`
          : `${r.from}–${r.to}`;
  return `${daysLabel(r.days)} ${time}`;
}

/** Eine Zeile Text für Profil und Zusammenfassung. */
export function filterSummary(
  f: OpenSubFilter,
  companies: FilterCompanyOptions[],
  slots: TrainerStudioSlot[] | undefined
): string {
  const S = t.notify.summary;
  if (f.only_slots) return fillTemplate(S.onlySlots, { count: f.slot_ids.length });
  const parts: string[] = [];
  const studios = companies.flatMap((c) => c.studios).filter((s) => f.studio_ids.includes(s.id));
  if (studios.length > 0) {
    parts.push(studios.length <= 3 ? studios.map((s) => s.name).join(", ") : fillTemplate(S.studios, { count: studios.length }));
  }
  const groupNames = companies.flatMap((c) => c.groups).filter((g) => f.course_type_group_ids.includes(g.id)).map((g) => g.name);
  const typeNames = companies.flatMap((c) => c.types).filter((ct) => f.course_type_ids.includes(ct.id)).map((ct) => ct.name);
  const formatNames = [...groupNames, ...typeNames];
  if (formatNames.length > 0) {
    parts.push(formatNames.length <= 3 ? formatNames.join(", ") : fillTemplate(S.formats, { count: formatNames.length }));
  }
  if (f.availability.length > 0) parts.push(fillTemplate(S.can, { rows: f.availability.map(timeRowLabel).join(", ") }));
  if (f.blockers.length > 0) parts.push(fillTemplate(S.cant, { rows: f.blockers.map(timeRowLabel).join(", ") }));
  if (f.min_lead_days) parts.push(fillTemplate(S.lead, { count: f.min_lead_days }));
  if (f.slot_ids.length > 0) {
    const known = new Set((slots ?? []).map((s) => s.slot_id));
    parts.push(fillTemplate(S.slots, { count: f.slot_ids.filter((id) => known.size === 0 || known.has(id)).length }));
  }
  return parts.length === 0 ? S.all : parts.join(" · ");
}

export function Chip({
  on,
  disabled,
  faded,
  title,
  onClick,
  children,
  testId,
}: {
  on: boolean;
  disabled?: boolean;
  faded?: boolean;
  title?: string;
  onClick?: () => void;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold transition-colors",
        on ? "border-primary bg-accent text-primary" : "border-border bg-card text-foreground hover:bg-muted",
        faded && "opacity-60",
        disabled && "cursor-not-allowed border-dashed text-muted-foreground opacity-50 hover:bg-card"
      )}
    >
      {children}
    </button>
  );
}

export function FieldHead({ title, hint, children }: { title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="mt-5 mb-2 flex items-baseline gap-2">
      <h3 className="text-sm font-bold">{title}</h3>
      {hint && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={hint}>{hint}</span>}
      {children}
    </div>
  );
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

/** Studios: leer = alle, für die die Person freigegeben ist. */
export function StudioChips({
  companies,
  value,
  onChange,
}: {
  companies: FilterCompanyOptions[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const multi = companies.length > 1;
  return (
    <div className="flex flex-col gap-2" data-testid="filter-studios">
      <div className="flex flex-wrap gap-1.5">
        <Chip on={value.length === 0} onClick={() => onChange([])}>
          {F().studiosAll}
        </Chip>
      </div>
      {companies.map((c) => (
        <div key={c.companyId} className="flex flex-wrap items-center gap-1.5">
          {multi && <span className="mr-1 text-xs font-semibold text-muted-foreground">{c.companyName}</span>}
          {c.studios.map((s) => (
            <Chip key={s.id} on={value.includes(s.id)} onClick={() => onChange(toggle(value, s.id))}>
              {s.name}
            </Chip>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Formate nach Gruppen: nur Formate aus der Vereinbarung wählbar, übrige grau. Gruppe = alle darin,
 * auch neue. Beides leer = alle Formate aus der Vereinbarung.
 */
export function FormatChips({
  companies,
  typeIds,
  groupIds,
  onChange,
}: {
  companies: FilterCompanyOptions[];
  typeIds: string[];
  groupIds: string[];
  onChange: (next: { typeIds: string[]; groupIds: string[] }) => void;
}) {
  const multi = companies.length > 1;
  return (
    <div className="flex flex-col gap-3" data-testid="filter-formats">
      <div className="flex flex-wrap gap-1.5">
        <Chip on={typeIds.length === 0 && groupIds.length === 0} onClick={() => onChange({ typeIds: [], groupIds: [] })}>
          {F().formatsAll}
        </Chip>
      </div>
      {companies.map((c) => {
        const allowed = (id: string) => !c.allowed || c.allowed.has(id);
        const viaGroup = new Set(
          c.groups.filter((g) => groupIds.includes(g.id)).flatMap((g) => g.course_type_ids)
        );
        const grouped = new Set(c.groups.flatMap((g) => g.course_type_ids));
        const ungrouped = c.types.filter((ct) => !grouped.has(ct.id));
        return (
          <div key={c.companyId} className="flex flex-col gap-2">
            {multi && <span className="text-xs font-semibold text-muted-foreground">{c.companyName}</span>}
            {c.groups.map((g) => {
              const members = c.types.filter((ct) => g.course_type_ids.includes(ct.id));
              if (members.length === 0) return null;
              const groupAllowed = members.some((ct) => allowed(ct.id));
              return (
                <div key={g.id} className="flex flex-wrap items-center gap-1.5">
                  <Chip
                    on={groupIds.includes(g.id)}
                    disabled={!groupAllowed}
                    title={!groupAllowed ? F().notInAgreement : undefined}
                    onClick={() => onChange({ typeIds, groupIds: toggle(groupIds, g.id) })}
                  >
                    <GroupDot color={g.color} />
                    {g.name}
                  </Chip>
                  {members.map((ct) => (
                    <Chip
                      key={ct.id}
                      on={typeIds.includes(ct.id) || viaGroup.has(ct.id)}
                      faded={viaGroup.has(ct.id)}
                      disabled={!allowed(ct.id) || viaGroup.has(ct.id)}
                      title={!allowed(ct.id) ? F().notInAgreement : undefined}
                      onClick={() => onChange({ typeIds: toggle(typeIds, ct.id), groupIds })}
                    >
                      {ct.name}
                    </Chip>
                  ))}
                </div>
              );
            })}
            {ungrouped.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {c.groups.length > 0 && <span className="mr-1 text-xs text-muted-foreground">{F().noGroup}</span>}
                {ungrouped.map((ct) => (
                  <Chip
                    key={ct.id}
                    on={typeIds.includes(ct.id)}
                    disabled={!allowed(ct.id)}
                    title={!allowed(ct.id) ? F().notInAgreement : undefined}
                    onClick={() => onChange({ typeIds: toggle(typeIds, ct.id), groupIds })}
                  >
                    {ct.name}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export const PRESETS: Record<"evening" | "weekend" | "morning" | "monThu", TimeRow> = {
  evening: { days: [1, 2, 3, 4, 5, 6, 7], from: "18:00", to: "" },
  weekend: { days: [6, 7], from: "", to: "" },
  morning: { days: [1, 2, 3, 4, 5], from: "", to: "12:00" },
  monThu: { days: [1, 4], from: "", to: "16:00" },
};

export function presetLabel(key: keyof typeof PRESETS): string {
  const map = {
    evening: F().presetEvening,
    weekend: F().presetWeekend,
    morning: F().presetMorning,
    monThu: F().presetMonThu,
  };
  return map[key];
}

function sameRow(a: TimeRow, b: TimeRow) {
  return a.from === b.from && a.to === b.to && a.days.join() === [...b.days].sort().join();
}

export function hasPreset(rows: TimeRow[], key: keyof typeof PRESETS) {
  return rows.some((r) => sameRow(r, PRESETS[key]));
}

export function togglePreset(rows: TimeRow[], key: keyof typeof PRESETS): TimeRow[] {
  return hasPreset(rows, key) ? rows.filter((r) => !sameRow(r, PRESETS[key])) : [...rows, { ...PRESETS[key] }];
}

/** Zeilen „Tage + von/bis“ für „Wann kannst du?“ und „Wann kannst du nicht?“. */
export function TimeRowsEditor({
  rows,
  onChange,
  addLabel,
  presets,
  testId,
}: {
  rows: TimeRow[];
  onChange: (rows: TimeRow[]) => void;
  addLabel: string;
  presets?: (keyof typeof PRESETS)[];
  testId?: string;
}) {
  const set = (i: number, patch: Partial<TimeRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      {rows.map((r, i) => (
        <div key={i} className="rounded-lg border border-border bg-muted/30 p-2.5" data-testid="time-row">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={F().rowDays}>
            {DAYS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={r.days.includes(d)}
                onClick={() => set(i, { days: toggle(r.days, d).sort((a, b) => a - b) })}
                className={cn(
                  "h-7 min-w-8 rounded-md border px-1.5 text-xs font-bold",
                  r.days.includes(d) ? "border-primary bg-accent text-primary" : "border-border bg-card text-muted-foreground"
                )}
              >
                {dayShort(d)}
              </button>
            ))}
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => onChange(rows.filter((_, j) => j !== i))}
              aria-label={F().rowRemove}
              title={F().rowRemove}
              className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <label className="flex items-center gap-1.5">
              {F().rowFrom}
              <input
                type="time"
                value={r.from}
                onChange={(e) => set(i, { from: e.target.value })}
                className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground"
              />
            </label>
            <label className="flex items-center gap-1.5">
              {F().rowTo}
              <input
                type="time"
                value={r.to}
                onChange={(e) => set(i, { to: e.target.value })}
                className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground"
              />
            </label>
          </div>
          {r.days.length === 0 && <p className="mt-1.5 text-xs text-destructive">{F().rowNoDays}</p>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onChange([...rows, { days: [1, 2, 3, 4, 5], from: "", to: "" }])}
          className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline"
        >
          <Plus className="size-3.5" />
          {addLabel}
        </button>
        {presets && presets.length > 0 && (
          <>
            <span className="ml-2 text-xs text-muted-foreground">{F().quick}</span>
            {presets.map((p) => (
              <Chip key={p} on={hasPreset(rows, p)} onClick={() => onChange(togglePreset(rows, p))}>
                {presetLabel(p)}
              </Chip>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

export function slotLabel(s: TrainerStudioSlot): string {
  return `${dayShort(s.weekday)} ${formatTimeShort(s.start_time)} ${s.title?.trim() || s.course_type_name || ""}`.trim();
}

/** Plan-Slots der eigenen Studios zum Anhaken, mit Suche. */
export function SlotPicker({
  slots,
  value,
  onChange,
}: {
  slots: TrainerStudioSlot[] | undefined;
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const unique = useMemo(() => {
    const seen = new Set<string>();
    return (slots ?? [])
      .filter((s) => (seen.has(s.slot_id) ? false : (seen.add(s.slot_id), true)))
      .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  }, [slots]);
  const q = query.trim().toLowerCase();
  const shown = q
    ? unique.filter((s) => `${slotLabel(s)} ${s.studio_name}`.toLowerCase().includes(q))
    : unique;
  if (unique.length === 0) return <p className="text-sm text-muted-foreground">{F().slotsEmpty}</p>;
  return (
    <div className="flex flex-col gap-2" data-testid="slot-picker">
      <label className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={F().slotsSearch}
          aria-label={F().slotsSearch}
          className="h-9 w-full rounded-md border border-border bg-card pr-2 pl-8 text-sm"
        />
      </label>
      <ul className="max-h-64 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border">
        {shown.map((s) => (
          <li key={s.slot_id}>
            <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[13.5px] hover:bg-muted/50">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={value.includes(s.slot_id)}
                onChange={() => onChange(toggle(value, s.slot_id))}
              />
              <span className="min-w-0 flex-1 truncate">
                <b>{slotLabel(s)}</b> · {s.studio_name}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
