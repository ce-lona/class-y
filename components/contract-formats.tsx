"use client";

import { Check } from "lucide-react";
import { GroupDot } from "@/components/course-type-groups-card";
import type { CourseTypeGroup } from "@/lib/courseTypeGroups";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const A = t.formats.agreement;

export interface FormatsValue {
  courseTypeIds: string[];
  groupIds: string[];
}

interface TypeLite {
  id: string;
  name: string;
}

/** Alle Formate, die die Auswahl abdeckt (einzeln oder über ganze Gruppen); `null` = alle. */
export function coveredTypeIds(value: FormatsValue, groups: CourseTypeGroup[]): Set<string> | null {
  if (value.courseTypeIds.length === 0 && value.groupIds.length === 0) return null;
  const set = new Set(value.courseTypeIds);
  for (const g of groups) if (value.groupIds.includes(g.id)) g.course_type_ids.forEach((id) => set.add(id));
  return set;
}

/** Eine Zeile Text: „Alle Formate“ oder „3 Formate: Yoga, Pilates, BODYPUMP“. */
export function formatsSummary(value: FormatsValue, types: TypeLite[], groups: CourseTypeGroup[]): string {
  const covered = coveredTypeIds(value, groups);
  if (!covered) return A.all;
  const names = types.filter((ct) => covered.has(ct.id)).map((ct) => ct.name);
  return fillTemplate(names.length === 1 ? A.summaryOne : A.summary, { count: names.length, names: names.join(", ") });
}

/**
 * Formate einer Vereinbarung wählen: je Gruppe ein Haken („ganze Gruppe“, auch neue Formate) und
 * die Formate einzeln. Formate, die über eine angehakte Gruppe kommen, sind blass und nicht einzeln
 * abwählbar. Formate ohne Gruppe stehen in einer eigenen Zeile.
 */
export function ContractFormatsPicker({
  value,
  onChange,
  types,
  groups,
}: {
  value: FormatsValue;
  onChange: (next: FormatsValue) => void;
  types: TypeLite[];
  groups: CourseTypeGroup[];
}) {
  const viaGroup = new Set<string>();
  for (const g of groups) if (value.groupIds.includes(g.id)) g.course_type_ids.forEach((id) => viaGroup.add(id));
  const grouped = new Set(groups.flatMap((g) => g.course_type_ids));
  const ungrouped = types.filter((ct) => !grouped.has(ct.id));
  const typeById = new Map(types.map((ct) => [ct.id, ct]));

  function toggleType(id: string) {
    if (viaGroup.has(id)) return;
    const on = value.courseTypeIds.includes(id);
    onChange({ ...value, courseTypeIds: on ? value.courseTypeIds.filter((x) => x !== id) : [...value.courseTypeIds, id] });
  }

  function toggleGroup(g: CourseTypeGroup) {
    const on = value.groupIds.includes(g.id);
    onChange({
      groupIds: on ? value.groupIds.filter((x) => x !== g.id) : [...value.groupIds, g.id],
      // Einzeln gewählte Formate der Gruppe werden überflüssig.
      courseTypeIds: on ? value.courseTypeIds : value.courseTypeIds.filter((id) => !g.course_type_ids.includes(id)),
    });
  }

  const chip = (ct: TypeLite) => {
    const fromGroup = viaGroup.has(ct.id);
    const on = fromGroup || value.courseTypeIds.includes(ct.id);
    return (
      <button
        key={ct.id}
        type="button"
        aria-pressed={on}
        title={fromGroup ? A.viaGroup : undefined}
        onClick={() => toggleType(ct.id)}
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px] font-semibold",
          on ? "border-primary-200 bg-accent text-accent-foreground" : "border-border text-muted-foreground hover:border-muted-foreground",
          fromGroup && "cursor-default opacity-60",
        )}
      >
        {on && <Check className="size-3" strokeWidth={2.6} />}
        {ct.name}
      </button>
    );
  };

  const covered = coveredTypeIds(value, groups);
  const wholeGroups = groups.filter((g) => value.groupIds.includes(g.id)).map((g) => g.name);

  return (
    <div className="space-y-2" data-testid="contract-formats-picker">
      <div className="divide-y divide-border">
        {groups.map((g) => (
          <div key={g.id} className="flex flex-wrap items-center gap-1.5 py-2">
            <label className="flex w-36 shrink-0 cursor-pointer items-center gap-2 text-[13px] font-bold">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={value.groupIds.includes(g.id)}
                onChange={() => toggleGroup(g)}
              />
              <GroupDot color={g.color} />
              <span className="truncate">{g.name}</span>
            </label>
            <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {g.course_type_ids
                .map((id) => typeById.get(id))
                .filter((ct): ct is TypeLite => !!ct)
                .map(chip)}
            </span>
          </div>
        ))}
        {ungrouped.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 py-2">
            {groups.length > 0 && <span className="w-36 shrink-0 text-[13px] font-bold text-muted-foreground">{A.ungrouped}</span>}
            <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">{ungrouped.map(chip)}</span>
          </div>
        )}
      </div>
      <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-[12.5px]">
        <b>{formatsSummary(value, types, groups)}</b>
        {covered && wholeGroups.length > 0 && (
          <span className="block text-muted-foreground">{fillTemplate(A.wholeGroups, { groups: wholeGroups.join(", ") })}</span>
        )}
      </div>
      <p className="text-[12.5px] text-muted-foreground">{A.hint}</p>
    </div>
  );
}
