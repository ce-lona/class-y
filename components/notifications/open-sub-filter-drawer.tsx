"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import {
  Chip,
  FieldHead,
  FormatChips,
  SlotPicker,
  StudioChips,
  TimeRowsEditor,
  slotLabel,
} from "@/components/notifications/open-sub-filter-parts";
import { useTrainerStudioSlots } from "@/hooks/useCourseSessions";
import {
  useMyOpenSubFilter,
  useOpenSubFilterOptions,
  useOpenSubFilterPreview,
  useSaveMyOpenSubFilter,
} from "@/hooks/useNotifications";
import { timeRowsOverlap, type OpenSubFilter } from "@/lib/notifications";
import { formatMonth } from "@/lib/billingExport";
import { fillTemplate } from "@/lib/format";
import { t } from "@/i18n";

const LEAD_OPTIONS: (number | null)[] = [null, 1, 2, 7];

/** Entwurf nur mit gültigen Zeilen an die Vorschau geben (ohne Tage zählt eine Zeile nicht). */
function cleaned(f: OpenSubFilter): OpenSubFilter {
  return {
    ...f,
    availability: f.availability.filter((r) => r.days.length > 0),
    blockers: f.blockers.filter((r) => r.days.length > 0),
  };
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * „Welche Ausschreibungen?“: ein Filter für die Liste „Offene Vertretungen“ in „Meine Kurse“ und für die
 * Benachrichtigungen. Vorschau zählt den Vormonat. Prototyp benachrichtigungen.html, Ansicht T2.
 */
export function OpenSubFilterDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <FilterLoader onClose={onClose} />;
}

function FilterLoader({ onClose }: { onClose: () => void }) {
  const { data: saved } = useMyOpenSubFilter();
  if (!saved) {
    return (
      <Drawer open onClose={onClose} title={t.notify.filter.title}>
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      </Drawer>
    );
  }
  return <FilterEditor saved={saved} onClose={onClose} />;
}

function FilterEditor({ saved, onClose }: { saved: OpenSubFilter; onClose: () => void }) {
  const F = t.notify.filter;
  const open = true;
  const { companies } = useOpenSubFilterOptions();
  const { data: slots } = useTrainerStudioSlots();
  const save = useSaveMyOpenSubFilter();
  const [draft, setDraft] = useState<OpenSubFilter | null>(saved);
  const [pickSlots, setPickSlots] = useState(false);

  const debounced = useDebounced(draft ? cleaned(draft) : null, 400);
  const { data: preview } = useOpenSubFilterPreview(debounced);

  const f = draft;
  const set = (patch: Partial<OpenSubFilter>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const overlap = !!f && timeRowsOverlap(f.availability, f.blockers);
  const invalidRows = !!f && [...f.availability, ...f.blockers].some((r) => r.days.length === 0);
  const chosenSlots = (slots ?? []).filter(
    (s, i, all) => f?.slot_ids.includes(s.slot_id) && all.findIndex((x) => x.slot_id === s.slot_id) === i
  );

  async function submit() {
    if (!f) return;
    try {
      await save.mutateAsync(cleaned(f));
      onClose();
    } catch (e) {
      console.error(e);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={F.title}
      description={F.intro}
      className="max-w-lg"
      footer={
        <div className="flex items-center gap-3" data-testid="filter-footer">
          <div className="min-w-0 flex-1">
            {preview && preview.month && (
              <>
                <p className="truncate text-sm font-bold" data-testid="filter-preview">
                  {preview.total === 0
                    ? fillTemplate(F.previewEmpty, { month: formatMonth(preview.month) })
                    : fillTemplate(F.previewMonth, { month: formatMonth(preview.month), count: preview.matched })}
                </p>
                {preview.total > 0 && (
                  <p className="text-xs text-muted-foreground">{fillTemplate(F.previewOf, { total: preview.total })}</p>
                )}
              </>
            )}
            {save.isError && <p className="text-xs text-destructive">{F.error}</p>}
          </div>
          <Button type="button" variant="outline" onClick={onClose}>
            {F.cancel}
          </Button>
          <Button type="button" onClick={submit} disabled={!f || save.isPending || invalidRows} data-testid="filter-save">
            {F.save}
          </Button>
        </div>
      }
    >
      {!f ? (
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      ) : (
        <div className="pb-4" data-testid="open-sub-filter">
          <div className="flex gap-2 rounded-lg border border-border bg-accent/50 px-3 py-2.5 text-[13px]">
            <Info className="mt-0.5 size-4 flex-none text-primary" />
            <span>{F.directInfo}</span>
          </div>

          {!f.only_slots && (
            <>
              <FieldHead title={F.studios} />
              <StudioChips companies={companies} value={f.studio_ids} onChange={(studio_ids) => set({ studio_ids })} />

              <FieldHead title={F.formats} hint={F.formatsHint} />
              <FormatChips
                companies={companies}
                typeIds={f.course_type_ids}
                groupIds={f.course_type_group_ids}
                onChange={({ typeIds, groupIds }) => set({ course_type_ids: typeIds, course_type_group_ids: groupIds })}
              />

              <FieldHead title={F.can} />
              <TimeRowsEditor
                rows={f.availability}
                onChange={(availability) => set({ availability })}
                addLabel={F.addCan}
                presets={["evening", "weekend", "morning"]}
                testId="filter-can"
              />
              <p className="mt-1.5 text-xs text-muted-foreground">{F.canHint}</p>

              <FieldHead title={F.cant} />
              <TimeRowsEditor
                rows={f.blockers}
                onChange={(blockers) => set({ blockers })}
                addLabel={F.addCant}
                testId="filter-cant"
              />
              <p className="mt-1.5 text-xs text-muted-foreground">{F.cantHint}</p>
              {overlap && (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-warning-bg px-3 py-2 text-[13px] text-warning" data-testid="filter-overlap" role="status">
                  <AlertTriangle className="mt-0.5 size-4 flex-none" />
                  {F.overlap}
                </p>
              )}

              <label className="mt-4 flex items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={f.skip_conflicts}
                  onChange={(e) => set({ skip_conflicts: e.target.checked })}
                />
                {F.skipConflicts}
              </label>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm">
                <span className="mr-1">{F.leadTime}</span>
                {LEAD_OPTIONS.map((d) => (
                  <Chip key={d ?? "none"} on={f.min_lead_days === d} onClick={() => set({ min_lead_days: d })}>
                    {d === null ? F.leadNone : d === 1 ? F.leadOne : d === 7 ? F.leadWeek : fillTemplate(F.leadDays, { count: d })}
                  </Chip>
                ))}
              </div>
            </>
          )}

          <FieldHead title={F.slots} hint={F.slotsHint} />
          <div className="flex flex-col gap-1.5">
            {chosenSlots.map((s) => (
              <div key={s.slot_id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate">
                  <b>{slotLabel(s)}</b> · {s.studio_name}
                </span>
                <button
                  type="button"
                  onClick={() => set({ slot_ids: f.slot_ids.filter((id) => id !== s.slot_id) })}
                  className="text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  {F.remove}
                </button>
              </div>
            ))}
            {pickSlots ? (
              <>
                <SlotPicker slots={slots} value={f.slot_ids} onChange={(slot_ids) => set({ slot_ids })} />
                <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setPickSlots(false)}>
                  {F.slotsDone}
                </Button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setPickSlots(true)}
                className="self-start text-[13px] font-semibold text-primary hover:underline"
              >
                + {F.slotsAdd}
              </button>
            )}
            {f.slot_ids.length > 0 && (
              <label className="mt-1 flex items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={f.only_slots}
                  onChange={(e) => set({ only_slots: e.target.checked })}
                />
                {F.onlySlots}
              </label>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
