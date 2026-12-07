"use client";

import { useState } from "react";
import { useActingUserId } from "@/hooks/useViewAs";
import { useMyContracts } from "@/hooks/useContracts";
import {
  useLogCourseSession,
  useMyBilledMonths,
  useMyCourseSessions,
  useMyTeamTeachInvites,
  useTrainerStudios,
  useTrainerStudioSlots,
  useUpdateCourseSessionStatus,
} from "@/hooks/useCourseSessions";
import { useMySubstitutions, useVisibleOpenSubstitutions } from "@/hooks/useSubstitutions";
import { useMySubstitutionReports } from "@/hooks/useSubstitutionReports";
import { useMyBillingDocuments } from "@/hooks/useCreditNotes";
import { useMyMonthBilling } from "@/hooks/useBillingExport";
import { isSessionBilled } from "@/lib/courseSessions";
import { buildMyOccurrences, myOccurrenceState, type MyOccurrence } from "@/lib/myCourseOccurrences";
import { summarizeBilling } from "@/lib/billingExport";
import type { MyBillingDocument } from "@/lib/creditNotes";
import { needsCreditNoteReconsent, type MyContract } from "@/lib/contracts";
import { formatTimeShort, toLocalISO } from "@/lib/format";
import { mondayOf } from "@/lib/period";
import { intlLocale, t } from "@/i18n";

export function courseName(item: MyOccurrence): string {
  if (item.slot.is_special) return item.slot.title || item.slot.course_type_name || t.plans.specialDefaultTitle;
  return item.session?.course_type_name ?? item.slot.course_type_name ?? t.plans.specialDefaultTitle;
}

export function weekdayShort(isoDate: string): string {
  return new Date(`${isoDate}T00:00`).toLocaleDateString(intlLocale(), { weekday: "short" });
}

/** Start und Ende eines Termins als Date (lokale Zeit). */
export function occurrenceTimes(o: MyOccurrence): { start: Date; end: Date } {
  return {
    start: new Date(`${o.isoDate}T${formatTimeShort(o.slot.start_time)}:00`),
    end: new Date(`${o.isoDate}T${formatTimeShort(o.slot.end_time)}:00`),
  };
}

/** Satz der Vereinbarung am Kurstag, geschätzt je Kurs (Pauschale zählt nicht je Kurs). */
function estimateFee(contracts: MyContract[], item: MyOccurrence): number {
  const c = contracts.find(
    (x) =>
      x.status === "active" &&
      x.company_id === item.slot.company_id &&
      x.valid_from <= item.isoDate &&
      (!x.valid_to || x.valid_to >= item.isoDate),
  );
  if (!c) return 0;
  const [sh, sm] = formatTimeShort(item.slot.start_time).split(":").map(Number);
  const [eh, em] = formatTimeShort(item.slot.end_time).split(":").map(Number);
  const minutes = Math.max(0, eh * 60 + em - (sh * 60 + sm));
  const amount = Number(c.rate_amount) || 0;
  if (c.rate_model === "per_course") return amount;
  if (c.rate_model === "hourly") return (amount * minutes) / 60;
  if (c.rate_model === "per_minute") return amount * minutes;
  return 0;
}

/**
 * Daten und Aktionen der Trainer-Übersicht (/home), gemeinsam für Desktop (Spalten) und Handy
 * (Start-Tab). Prototypen: design/prototypes/trainer-mobil.html, trainer-start-mobil.html.
 */
export function useTrainerHome() {
  const actingUserId = useActingUserId();
  const { data: contracts } = useMyContracts();
  const { data: slots } = useTrainerStudioSlots();
  const { data: sessions } = useMyCourseSessions();
  const { data: substitutions } = useMySubstitutions();
  const { data: reports } = useMySubstitutionReports();
  const { data: trainerStudios } = useTrainerStudios();
  const { data: billedMonths } = useMyBilledMonths();
  const { data: teamTeachInvites } = useMyTeamTeachInvites();
  // Passend zum eigenen Filter und ohne „Kann nicht“; die übrigen hinter „N weitere … anzeigen“.
  const { visible: openSubs, hidden: hiddenSubs, declinedIds } = useVisibleOpenSubstitutions();
  const { data: documents } = useMyBillingDocuments();

  const logSession = useLogCourseSession();
  const updateStatus = useUpdateCourseSessionStatus();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const now = new Date();
  const todayIso = toLocalISO(now);
  const monday = mondayOf(now);
  const weekDays = Array.from({ length: 7 }, (_, i) => toLocalISO(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
  const monthStart = toLocalISO(new Date(now.getFullYear(), now.getMonth(), 1));
  const monthEnd = toLocalISO(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const prevMonthStart = toLocalISO(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  // Eine Woche voraus, damit „Als Nächstes“ auch am Sonntag den Kurs der nächsten Woche findet.
  const weekAhead = toLocalISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
  const from = weekDays[0] < prevMonthStart ? weekDays[0] : prevMonthStart;
  const to = [weekDays[6], monthEnd, weekAhead].sort().at(-1) ?? monthEnd;

  const occurrences = buildMyOccurrences({ from, to, actingUserId, slots, sessions, substitutions, reports, now });
  const stateOf = (o: MyOccurrence) => myOccurrenceState(o, now);
  const billed = (o: MyOccurrence) =>
    isSessionBilled(billedMonths, { company_id: o.slot.company_id, studio_id: o.slot.studio_id, isoDate: o.isoDate });

  const toConfirm = occurrences.filter((o) => stateOf(o) === "open" && !billed(o));
  const participantsRequired = (o: MyOccurrence) =>
    trainerStudios?.find((st) => st.studio_id === o.slot.studio_id)?.participants_mode === "required";
  const quickConfirmable = (o: MyOccurrence) =>
    !participantsRequired(o) &&
    !!(o.session?.course_type_id ?? o.slot.course_type_id) &&
    (o.session ? o.session.status === "planned" : !!o.slot.slot_id);
  const confirmables = toConfirm.filter(quickConfirmable);

  const pendingIncoming = (substitutions ?? []).filter(
    (s) => s.direction === "incoming" && s.status === "pending" && s.date >= todayIso,
  );
  const invites = teamTeachInvites ?? [];
  const pendingOffers = (contracts ?? []).filter((c) => c.status === "pending");
  // Aktive Vereinbarungen mit fehlenden Stammdaten (z. B. Steuernummer): ohne sie keine Gutschrift.
  const gapContracts = (contracts ?? []).filter((c) => c.status === "active" && (c.master_data_gaps?.length ?? 0) > 0);
  // Zustimmung zum Gutschriftverfahren in älterer Fassung: „Neue Regeln zur Gutschrift“ (sperrt nichts).
  const reconsentContracts = (contracts ?? []).filter(
    (c) => needsCreditNoteReconsent(c) && (c.master_data_gaps?.length ?? 0) === 0,
  );
  const openDocuments = (documents ?? []).filter(
    (d) => (d.kind === "credit_note" || d.kind === "statement") && d.status === "open",
  );
  const requestCount = pendingIncoming.length + invites.length;
  const todoCount =
    toConfirm.length + requestCount + pendingOffers.length + openDocuments.length + reconsentContracts.length;

  const weekItems = occurrences.filter((o) => o.isoDate >= weekDays[0] && o.isoDate <= weekDays[6]);
  const weekCount = weekItems.filter((o) => !["away", "cancelled"].includes(stateOf(o))).length;
  const upcoming = weekItems.find((o) => stateOf(o) === "planned");

  // Läuft gerade (begonnen, noch nicht vorbei) oder als Nächstes geplant; dazu der Termin danach.
  const ahead = occurrences.filter((o) => {
    const st = stateOf(o);
    if (st === "planned") return true;
    if (st !== "open" && st !== "done") return false;
    const { start, end } = occurrenceTimes(o);
    return start <= now && now < end;
  });
  const nextCourse = ahead[0] ?? null;
  const afterNext = ahead[1] ?? null;

  // Abrechnung des laufenden Monats
  const monthLabel = new Date(`${monthStart}T00:00`).toLocaleDateString(intlLocale(), { month: "long" });
  const billing = useMyMonthBilling(monthStart);
  const summary = summarizeBilling(billing.rows);
  const givenCount = summary.given + summary.substitution;
  const remaining = occurrences.filter(
    (o) => o.isoDate >= monthStart && o.isoDate <= monthEnd && ["open", "planned"].includes(stateOf(o)),
  );
  const plannedCount = givenCount + remaining.length;
  const plannedAmount = summary.total + remaining.reduce((sum, o) => sum + estimateFee(contracts ?? [], o), 0);
  const gaps = [...new Set(gapContracts.flatMap((c) => c.master_data_gaps ?? []))];
  const lastDocument: MyBillingDocument | undefined = (documents ?? [])
    .filter((d) => (d.kind === "credit_note" || d.kind === "statement") && !["superseded", "cancelled"].includes(d.status))
    .sort((a, b) => b.month.localeCompare(a.month) || b.issue_date.localeCompare(a.issue_date))[0];

  async function run(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
    } catch (e) {
      console.error(e);
      setError(t.trainer.saveError);
    } finally {
      setBusy(null);
    }
  }

  function setState(o: MyOccurrence, status: "completed" | "cancelled") {
    if (o.session) return updateStatus.mutateAsync({ sessionId: o.session.id, status });
    return logSession.mutateAsync({
      studio_id: o.slot.studio_id,
      course_plan_slot_id: o.slot.slot_id,
      course_type_id: o.slot.course_type_id,
      date: o.isoDate,
      start_time: formatTimeShort(o.slot.start_time),
      end_time: formatTimeShort(o.slot.end_time),
      is_substitution: Boolean(o.incomingAcceptedSubstitution),
      status,
      notes: null,
    });
  }

  async function confirmAll() {
    for (const o of confirmables) await setState(o, "completed");
  }

  return {
    now,
    todayIso,
    weekDays,
    contracts: contracts ?? [],
    occurrences,
    stateOf,
    toConfirm,
    quickConfirmable,
    confirmables,
    pendingIncoming,
    invites,
    pendingOffers,
    gapContracts,
    reconsentContracts,
    openDocuments,
    requestCount,
    todoCount,
    weekItems,
    weekCount,
    upcoming,
    nextCourse,
    afterNext,
    openSubs: openSubs ?? [],
    hiddenSubs: hiddenSubs ?? [],
    declinedIds,
    monthLabel,
    summary,
    givenCount,
    plannedCount,
    plannedAmount,
    gaps,
    lastDocument,
    busy,
    error,
    notice,
    run,
    setState,
    confirmAll,
  };
}

export type TrainerHome = ReturnType<typeof useTrainerHome>;
