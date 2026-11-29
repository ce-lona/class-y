import type { TimetableSlot, SlotMarker } from "@/components/weekly-timetable";

export interface PlanDiff {
  added: TimetableSlot[];
  changed: { before: TimetableSlot; after: TimetableSlot }[];
  removed: TimetableSlot[];
  markers: Record<string, SlotMarker>;
}

const key = (s: TimetableSlot) =>
  [s.weekday, s.start_time.slice(0, 5), s.end_time.slice(0, 5), s.course_type_id ?? "", s.trainer_id ?? "", s.team_teach_trainer_id ?? "", s.is_special ? "special" : "", s.title ?? ""].join("|");

/** Unterschiede eines Kursplan-Entwurfs gegenüber der aktiven Version (Slot-IDs bleiben beim Bearbeiten). */
export function diffPlan(existing: TimetableSlot[], draft: TimetableSlot[]): PlanDiff {
  const before = new Map(existing.map((s) => [s.id, s]));
  const draftIds = new Set(draft.map((s) => s.id));
  const added: TimetableSlot[] = [];
  const changed: PlanDiff["changed"] = [];
  const markers: Record<string, SlotMarker> = {};
  for (const slot of draft) {
    const old = before.get(slot.id);
    if (!old) {
      added.push(slot);
      markers[slot.id] = "new";
    } else if (key(old) !== key(slot)) {
      changed.push({ before: old, after: slot });
      markers[slot.id] = "changed";
    }
  }
  const removed = existing.filter((s) => !draftIds.has(s.id));
  return { added, changed, removed, markers };
}

const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

/** Überschneiden sich zwei Zeiträume am selben Wochentag? */
export function overlaps(
  a: { weekday: number; start_time: string; end_time: string },
  b: { weekday: number; start_time: string; end_time: string },
): boolean {
  return (
    a.weekday === b.weekday &&
    toMinutes(a.start_time) < toMinutes(b.end_time) &&
    toMinutes(b.start_time) < toMinutes(a.end_time)
  );
}
