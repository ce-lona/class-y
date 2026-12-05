import type { MyCourseSession, TrainerStudioSlot } from "@/lib/courseSessions";
import { hasCourseStarted } from "@/lib/courseSessions";
import type { MySubstitution } from "@/lib/substitutions";
import type { MySubstitutionReport } from "@/lib/substitutionReports";
import { formatTimeShort, getIsoWeekday, toLocalISO } from "@/lib/format";

/**
 * Termine der eingeloggten (bzw. angesehenen) Trainer:in in einem Zeitraum: eigene Plan-Slots,
 * angenommene Vertretungen und erfasste Kurse ohne Plan-Termin. Gleiche Regeln wie die Zeitleiste
 * in „Meine Kurse“ (app/(trainer)/courses/page.tsx), dort noch inline.
 */
export interface MyOccurrence {
  key: string;
  slot: TrainerStudioSlot;
  isoDate: string;
  isToday: boolean;
  session: MyCourseSession | null;
  outgoingSubstitution: MySubstitution | null;
  incomingAcceptedSubstitution: MySubstitution | null;
}

/** open = begonnen, aber noch nicht bestätigt; away = an jemand anderen abgegeben. */
export type MyOccurrenceState = "open" | "planned" | "done" | "cancelled" | "away";

export function myOccurrenceState(item: MyOccurrence, now: Date = new Date()): MyOccurrenceState {
  const s = item.session;
  if (s?.status === "completed") return "done";
  if (s?.status === "cancelled") return "cancelled";
  const out = item.outgoingSubstitution?.status;
  if (!s && (out === "accepted" || out === "pending")) return "away";
  return hasCourseStarted(item.isoDate, formatTimeShort(item.slot.start_time), now) ? "open" : "planned";
}

/** Alle Tage von `from` bis `to` (ISO-Datum, beide inklusive). */
export function isoDaysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  const [y, m, d] = from.split("-").map(Number);
  const cursor = new Date(y, m - 1, d);
  for (let iso = toLocalISO(cursor); iso <= to; iso = toLocalISO(cursor)) {
    days.push(iso);
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

export function buildMyOccurrences(params: {
  from: string;
  to: string;
  actingUserId: string | undefined;
  slots: TrainerStudioSlot[] | undefined;
  sessions: MyCourseSession[] | undefined;
  substitutions: MySubstitution[] | undefined;
  /** Vertretungsmeldungen: eigene Termine, die (vorerst) nicht bei mir zählen, fallen weg. */
  reports?: MySubstitutionReport[];
  now?: Date;
}): MyOccurrence[] {
  const { from, to, actingUserId } = params;
  const sessions = params.sessions ?? [];
  const substitutions = params.substitutions ?? [];
  const todayIso = toLocalISO(params.now ?? new Date());
  const ownSlots = (params.slots ?? []).filter(
    (sl) =>
      sl.scheduled_trainer_id === actingUserId || (!!actingUserId && sl.team_teach_trainer_id === actingUserId),
  );

  const out: MyOccurrence[] = [];
  const keys = new Set<string>();
  // Wie „Meine Kurse“: gemeldet (offen/übergeben) oder widersprochene eigene Meldung → nicht bei mir.
  const awayByReport = new Set(
    (params.reports ?? [])
      .filter(
        (r) =>
          r.original_trainer_id === actingUserId &&
          (r.status === "pending_party" ||
            r.status === "pending_studio" ||
            r.status === "accepted" ||
            (r.status === "declined" && r.direction === "was_substituted")),
      )
      .map((r) => `${r.course_plan_slot_id}-${r.date}`),
  );

  // 1. Eigene Plan-Termine mit Eintrag und ausgehender Vertretung
  for (const isoDate of isoDaysBetween(from, to)) {
    const weekday = getIsoWeekday(isoDate);
    for (const slot of ownSlots) {
      if (slot.weekday !== weekday || slot.plan_valid_from > isoDate) continue;
      const key = `${slot.slot_id}-${isoDate}`;
      keys.add(key);
      if (awayByReport.has(key)) continue;
      const outgoing = substitutions.filter(
        (sub) =>
          sub.direction === "outgoing" &&
          sub.course_plan_slot_id === slot.slot_id &&
          sub.date === isoDate &&
          sub.status !== "cancelled",
      );
      out.push({
        key,
        slot,
        isoDate,
        isToday: isoDate === todayIso,
        session: sessions.find((s) => s.course_plan_slot_id === slot.slot_id && s.date === isoDate) ?? null,
        outgoingSubstitution:
          outgoing.find((sub) => sub.status === "accepted") ??
          outgoing.find((sub) => sub.status === "pending") ??
          outgoing[0] ??
          null,
        incomingAcceptedSubstitution: null,
      });
    }
  }

  // 2. Angenommene Vertretungen für andere
  for (const sub of substitutions) {
    if (sub.direction !== "incoming" || sub.status !== "accepted" || sub.date < from || sub.date > to) continue;
    const key = `${sub.course_plan_slot_id}-${sub.date}`;
    if (keys.has(key)) continue;
    keys.add(key);
    out.push({
      key,
      slot: {
        slot_id: sub.course_plan_slot_id,
        studio_id: sub.studio_id,
        studio_name: sub.studio_name,
        company_id: sub.company_id,
        company_name: sub.company_name,
        course_plan_id: "",
        plan_valid_from: sub.date,
        weekday: sub.weekday,
        start_time: sub.start_time,
        end_time: sub.end_time,
        course_type_id: sub.course_type_id,
        course_type_name: sub.course_type_name,
        scheduled_trainer_id: sub.original_trainer_id,
        scheduled_trainer_name: sub.original_trainer_name,
        is_special: false,
        title: null,
        team_teach_trainer_id: null,
        team_teach_trainer_name: null,
      },
      isoDate: sub.date,
      isToday: sub.date === todayIso,
      session: sessions.find((s) => s.course_plan_slot_id === sub.course_plan_slot_id && s.date === sub.date) ?? null,
      outgoingSubstitution: null,
      incomingAcceptedSubstitution: sub,
    });
  }

  // 3. Erfasste Kurse ohne eigenen Plan-Termin (Ad-hoc, spontane Vertretung, archivierter Plan)
  const covered = new Set(out.map((o) => o.session?.id).filter(Boolean));
  for (const s of sessions) {
    if (covered.has(s.id) || s.date < from || s.date > to) continue;
    out.push({
      key: `session-${s.id}`,
      slot: {
        slot_id: s.course_plan_slot_id ?? "",
        studio_id: s.studio_id,
        studio_name: s.studio_name,
        company_id: s.company_id,
        company_name: s.company_name,
        course_plan_id: "",
        plan_valid_from: s.date,
        weekday: getIsoWeekday(s.date),
        start_time: s.start_time,
        end_time: s.end_time,
        course_type_id: s.course_type_id,
        course_type_name: s.course_type_name,
        scheduled_trainer_id: s.trainer_id,
        scheduled_trainer_name: s.scheduled_trainer_name,
        is_special: false,
        title: null,
        team_teach_trainer_id: null,
        team_teach_trainer_name: null,
      },
      isoDate: s.date,
      isToday: s.date === todayIso,
      session: s,
      outgoingSubstitution: null,
      incomingAcceptedSubstitution: null,
    });
  }

  return out.sort(
    (a, b) =>
      a.isoDate.localeCompare(b.isoDate) ||
      formatTimeShort(a.slot.start_time).localeCompare(formatTimeShort(b.slot.start_time)),
  );
}
