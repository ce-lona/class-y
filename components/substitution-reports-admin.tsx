"use client";

import { useState } from "react";
import { ArrowRight, Bell, Check, CheckCheck, Circle, Repeat, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popconfirm } from "@/components/ui/popconfirm";
import { SelectPill } from "@/components/choice-pills";
import {
  useAdminConfirmSubstitutionReport,
  useCompanySubstitutionReports,
  useDecideSubstitutionReport,
  useRemindSubstitutionReport,
  useSubstitutionCandidates,
  useUndoSubstitutionReport,
} from "@/hooks/useSubstitutionReports";
import {
  reportPartyName,
  reporterName,
  substitutionReportErrorMessage,
  type CompanySubstitutionReport,
} from "@/lib/substitutionReports";
import { formatEuro } from "@/lib/billingExport";
import { fillTemplate, formatShortDayMonth, formatTimeShort, getIsoWeekday } from "@/lib/format";
import { PILL_ACTIVE } from "@/lib/pillStyles";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.substReports;

export type SubstitutionReportFilter = "studio" | "party" | "closed" | "all";

function matchesFilter(r: CompanySubstitutionReport, filter: SubstitutionReportFilter): boolean {
  if (filter === "studio") return r.status === "pending_studio";
  if (filter === "party") return r.status === "pending_party" || r.status === "declined";
  if (filter === "closed") return r.status === "accepted" || r.status === "rejected";
  return true;
}

/** Offen aus Sicht des Studios: wartet auf jemanden oder widersprochen. */
export function isOpenForStudio(r: Pick<CompanySubstitutionReport, "status">): boolean {
  return r.status === "pending_party" || r.status === "pending_studio" || r.status === "declined";
}

function dayLabel(iso: string): string {
  const wd = getIsoWeekday(iso) as keyof typeof t.plans.weekdaysShort;
  return `${t.plans.weekdaysShort[wd]} ${formatShortDayMonth(iso)}`;
}

const shortDate = (ts: string | null) => (ts ? formatShortDayMonth(ts.slice(0, 10)) : "");

/** Anzahl für den Tab „Vertretungen (n)“: offene Meldungen. */
export function useOpenSubstitutionReportCount(companyId: string | undefined, studioId: string | null): number {
  const { data } = useCompanySubstitutionReports(companyId, studioId);
  return (data ?? []).filter(isOpenForStudio).length;
}

/**
 * Kurse › Vertretungen (Admins, Kurskoordination für ihre Studios): gemeldete Vertretungen mit
 * Filtern, Schritten und Aktionen. Prototyp: https://claude.ai/artifact/K5nT9wBhyDHUAcn8f628w7
 */
export function SubstitutionReportsAdmin({
  companyId,
  studioId,
  multiStudio,
}: {
  companyId: string | undefined;
  studioId: string | null;
  multiStudio: boolean;
}) {
  const { data: reports, isLoading, isError } = useCompanySubstitutionReports(companyId, studioId);
  const decide = useDecideSubstitutionReport();
  const [filterChoice, setFilterChoice] = useState<SubstitutionReportFilter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const all = (reports ?? []).slice().sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  const counts: Record<SubstitutionReportFilter, number> = {
    studio: all.filter((r) => matchesFilter(r, "studio")).length,
    party: all.filter((r) => matchesFilter(r, "party")).length,
    closed: all.filter((r) => matchesFilter(r, "closed")).length,
    all: all.length,
  };
  // Standard: wo etwas zu tun ist.
  const filter: SubstitutionReportFilter =
    filterChoice ?? (counts.studio > 0 ? "studio" : counts.party > 0 ? "party" : "all");
  const visible = all.filter((r) => matchesFilter(r, filter));
  const openCount = all.filter(isOpenForStudio).length;
  const approvable = visible.filter(
    (r) => r.status === "pending_studio" && r.substitute_trainer_id && !r.needs_participants,
  );

  async function approveAll() {
    setError(null);
    setBulkBusy(true);
    try {
      for (const r of approvable) {
        await decide.mutateAsync({ reportId: r.id, decision: "approve" });
      }
    } catch (err) {
      console.error(err);
      setError(substitutionReportErrorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  }

  const pillClass =
    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap transition-colors";
  const pillIdle = "border-border bg-card text-foreground/85 hover:border-muted-foreground";

  return (
    <div className="space-y-3" data-testid="substitution-reports-admin">
      {openCount > 0 && (
        <div className="rounded-xl border border-warning/35 bg-warning-bg px-4 py-2.5 text-sm">
          <p className="font-semibold text-warning">
            {openCount === 1 ? T.openHintOne : fillTemplate(T.openHint, { count: openCount })}
          </p>
          <p className="text-xs text-muted-foreground">{T.openHintRule}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <div role="radiogroup" aria-label={T.tabReports} className="flex flex-wrap gap-1.5" data-testid="subst-filter">
          {(["studio", "party", "closed", "all"] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={filter === key}
              onClick={() => setFilterChoice(key)}
              className={cn(pillClass, filter === key ? PILL_ACTIVE : pillIdle)}
            >
              {T.filters[key]}
              <span className="text-xs tabular-nums opacity-70">{counts[key]}</span>
            </button>
          ))}
        </div>
        {filter === "studio" && approvable.length > 1 && (
          <Popconfirm
            tone="primary"
            title={fillTemplate(T.approveAllTitle, { count: approvable.length })}
            hint={T.approveAllText}
            actionLabel={T.confirm}
            disabled={bulkBusy}
            onConfirm={() => void approveAll()}
            trigger={
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="ml-auto gap-1.5 border-success/30 bg-success-bg text-success hover:bg-success-bg/80 hover:text-success"
                disabled={bulkBusy}
                data-testid="subst-approve-all"
              />
            }
          >
            <CheckCheck className="size-3.5" />
            {fillTemplate(T.approveAll, { count: approvable.length })}
          </Popconfirm>
        )}
      </div>

      {error && <div className="rounded-xl bg-destructive-bg px-4 py-3 text-sm text-destructive">{error}</div>}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      ) : isError ? (
        <p className="text-sm text-destructive">{t.common.error}</p>
      ) : visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
          {filter === "all" ? T.emptyAll : T.empty}
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          {visible.map((r) => (
            <ReportRow key={r.id} report={r} multiStudio={multiStudio} onError={setError} busy={bulkBusy} />
          ))}
        </ul>
      )}
    </div>
  );
}

function statusChip(r: CompanySubstitutionReport): { label: string; className: string } {
  switch (r.status) {
    case "pending_party":
      return {
        label: fillTemplate(T.status.waitParty, { name: reportPartyName(r) ?? "" }),
        className: "bg-warning-bg text-warning",
      };
    case "pending_studio":
      return { label: T.status.waitStudio, className: "bg-warning-bg text-warning" };
    case "declined":
      return { label: T.status.declined, className: "bg-destructive-bg text-destructive" };
    case "accepted":
      return { label: T.status.accepted, className: "bg-success-bg text-success" };
    case "rejected":
      return { label: T.status.rejected, className: "bg-muted text-muted-foreground" };
    default:
      return { label: T.status.withdrawn, className: "bg-muted text-muted-foreground" };
  }
}

type Step = { label: string; state: "done" | "todo" | "bad" };

function reportSteps(r: CompanySubstitutionReport): Step[] {
  const steps: Step[] = [
    {
      label: fillTemplate(T.steps.reported, { name: reporterName(r) ?? "", date: shortDate(r.created_at) }),
      state: "done",
    },
  ];
  const party = reportPartyName(r);
  if (party) {
    if (r.status === "declined") steps.push({ label: fillTemplate(T.steps.partyDeclined, { name: party }), state: "bad" });
    else if (r.party_confirmed_at)
      steps.push({
        label: fillTemplate(r.confirmed_on_behalf ? T.steps.partyOnBehalf : T.steps.partyDone, { name: party }),
        state: "done",
      });
    else if (r.status === "pending_party") steps.push({ label: fillTemplate(T.steps.party, { name: party }), state: "todo" });
  }
  const unknownAtStart = r.direction === "was_substituted" && !r.party_confirmed_at && r.status !== "pending_party" && r.status !== "declined";
  if (r.status === "pending_studio" && !r.substitute_trainer_id) {
    steps.push({ label: T.steps.studioFind, state: "todo" });
  } else if (r.status === "rejected") {
    steps.push({ label: T.steps.studioRejected, state: "bad" });
  } else if (r.status === "accepted" && unknownAtStart && r.substitute_trainer_name && !party) {
    steps.push({ label: fillTemplate(T.steps.studioAssigned, { name: r.substitute_trainer_name }), state: "done" });
  } else if (r.studio_approval || r.status === "pending_studio") {
    if (r.status === "accepted") steps.push({ label: T.steps.studioDone, state: "done" });
    else if (r.status !== "declined") steps.push({ label: T.steps.studio, state: "todo" });
  }
  return steps;
}

function ReportRow({
  report: r,
  multiStudio,
  onError,
  busy,
}: {
  report: CompanySubstitutionReport;
  multiStudio: boolean;
  onError: (message: string | null) => void;
  busy: boolean;
}) {
  const remind = useRemindSubstitutionReport();
  const confirm = useAdminConfirmSubstitutionReport();
  const decide = useDecideSubstitutionReport();
  const undo = useUndoSubstitutionReport();
  const needsPicker = r.status === "pending_studio" && !r.substitute_trainer_id;
  const { data: candidates } = useSubstitutionCandidates(
    needsPicker ? r.course_plan_slot_id : null,
    needsPicker ? r.date : null,
  );
  const [pick, setPick] = useState<string | null>(null);
  const pending = busy || remind.isPending || confirm.isPending || decide.isPending || undo.isPending;
  const chip = statusChip(r);
  const party = reportPartyName(r) ?? "";
  const reporter = reporterName(r) ?? "";
  const title = r.slot_title || r.course_type_name || t.plans.specialDefaultTitle;
  const pickedName = candidates?.find((c) => c.trainer_id === pick)?.display_name ?? "";

  async function run(action: () => Promise<unknown>) {
    onError(null);
    try {
      await action();
    } catch (err) {
      console.error(err);
      onError(substitutionReportErrorMessage(err));
    }
  }
  /** Teilnehmerzahl aus dem Popconfirm-Feld (nur wenn sie fehlt und Pflicht ist). */
  const pcFrom = (text: string) => (r.needs_participants && /^\d+$/.test(text) ? Number(text) : null);

  return (
    <li className="space-y-2 px-4 py-3.5" data-testid="subst-admin-row" data-status={r.status}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 space-y-0.5">
          <p className="flex flex-wrap items-center gap-1.5 font-heading text-sm font-bold">
            <Repeat className="size-3.5 text-link-600 dark:text-link-400" />
            <span className="text-muted-foreground line-through decoration-muted-foreground">{r.original_trainer_name}</span>
            <ArrowRight className="size-3.5 text-muted-foreground" />
            {r.substitute_trainer_name ? (
              <span>{r.substitute_trainer_name}</span>
            ) : (
              <span className="text-warning">{T.whoUnknown}</span>
            )}
            <span className={cn("rounded-full px-2 py-0.5 font-sans text-[11px] font-bold", chip.className)}>{chip.label}</span>
            {r.month_billed && (r.status === "accepted" || r.status === "pending_studio") && (
              <span className="rounded-full bg-muted px-2 py-0.5 font-sans text-[11px] font-semibold text-muted-foreground">
                {T.billedTag}
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            <span className="font-semibold text-foreground">{title}</span> · {dayLabel(r.date)} · {formatTimeShort(r.start_time)}–
            {formatTimeShort(r.end_time)}
            {multiStudio ? ` · ${r.studio_name}` : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {fillTemplate(r.direction === "i_substituted" ? T.reportedByHadSub : T.reportedByWasSub, { name: reporter })}
            {r.note ? ` · „${r.note}“` : ""}
          </p>
        </div>
        {r.amount != null && (
          <span className="shrink-0 text-sm font-semibold tabular-nums">{formatEuro(r.amount)}</span>
        )}
      </div>

      <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {reportSteps(r).map((s, i) => (
          <li
            key={i}
            className={cn(
              "inline-flex items-center gap-1",
              s.state === "done" ? "text-success" : s.state === "bad" ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {s.state === "done" ? <Check className="size-3" /> : s.state === "bad" ? <X className="size-3" /> : <Circle className="size-2.5" />}
            <span className={s.state === "done" ? "text-foreground/80" : undefined}>{s.label}</span>
          </li>
        ))}
      </ol>

      {r.status === "declined" && (
        <p className="text-xs text-muted-foreground">
          {r.decline_note ? `„${r.decline_note}“ · ` : ""}
          {fillTemplate(r.direction === "was_substituted" ? T.conflictTextAway : T.conflictText, {
            reporter,
            name: r.original_trainer_name,
          })}
        </p>
      )}
      {r.status === "rejected" && r.decision_note && (
        <p className="text-xs text-muted-foreground">{fillTemplate(T.rejectedNote, { note: r.decision_note })}</p>
      )}
      {r.needs_participants && (r.status === "pending_party" || r.status === "pending_studio") && (
        <p className="text-xs font-semibold text-warning">{T.participantsNeeded}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {r.status === "pending_party" && (
          <>
            <span className="text-xs text-muted-foreground">
              {fillTemplate(T.waitingSince, { name: party, date: shortDate(r.created_at) })}
              {r.reminded_at ? ` · ${fillTemplate(T.remindedAt, { date: shortDate(r.reminded_at) })}` : ""}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              disabled={pending}
              onClick={() => void run(() => remind.mutateAsync(r.id))}
              data-testid="subst-remind"
            >
              <Bell className="size-3.5" />
              {T.remind}
            </Button>
            <Popconfirm
              tone="primary"
              testId="subst-confirm-for"
              title={fillTemplate(T.confirmForTitle, { name: party })}
              hint={fillTemplate(T.confirmForText, { name: party })}
              inputPlaceholder={r.needs_participants ? T.participantsPlaceholder : undefined}
              actionLabel={T.confirm}
              disabled={pending}
              onConfirm={(text) =>
                void run(() => confirm.mutateAsync({ reportId: r.id, participantCount: pcFrom(text) }))
              }
              trigger={<Button type="button" size="sm" className="gap-1.5" disabled={pending} />}
            >
              <Check className="size-3.5" />
              {fillTemplate(T.confirmFor, { name: party })}
            </Popconfirm>
          </>
        )}

        {r.status === "pending_studio" && r.substitute_trainer_id && (
          <Popconfirm
            tone="primary"
            testId="subst-approve"
            title={T.approve}
            hint={fillTemplate(T.assignText, { name: r.substitute_trainer_name ?? "" })}
            inputPlaceholder={r.needs_participants ? T.participantsPlaceholder : undefined}
            actionLabel={T.confirm}
            disabled={pending}
            onConfirm={(text) =>
              void run(() => decide.mutateAsync({ reportId: r.id, decision: "approve", participantCount: pcFrom(text) }))
            }
            trigger={<Button type="button" size="sm" className="gap-1.5" disabled={pending} />}
          >
            <Check className="size-3.5" />
            {T.approve}
          </Popconfirm>
        )}

        {needsPicker && (
          <>
            <SelectPill
              testId="subst-assign-pick"
              title={T.assignPlaceholder}
              placeholder={T.assignPlaceholder}
              value={pick}
              onChange={setPick}
              options={(candidates ?? []).map((c) => ({ value: c.trainer_id, label: c.display_name }))}
            />
            <Popconfirm
              tone="primary"
              testId="subst-assign"
              title={fillTemplate(T.assignTitle, { name: pickedName })}
              hint={fillTemplate(T.assignText, { name: pickedName })}
              inputPlaceholder={r.needs_participants ? T.participantsPlaceholder : undefined}
              actionLabel={T.assign}
              disabled={pending || !pick}
              onConfirm={(text) =>
                void run(() =>
                  decide.mutateAsync({
                    reportId: r.id,
                    decision: "assign",
                    substituteTrainerId: pick,
                    participantCount: pcFrom(text),
                  }),
                )
              }
              trigger={
                <Button
                  type="button"
                  size="sm"
                  disabled={pending || !pick}
                  disabledReason={pending ? null : T.pickWho}
                />
              }
            >
              {T.assign}
            </Popconfirm>
          </>
        )}

        {r.status === "pending_studio" && (
          <Popconfirm
            testId="subst-reject"
            title={T.rejectTitle}
            hint={fillTemplate(T.rejectText, { name: r.original_trainer_name })}
            inputPlaceholder={T.rejectPlaceholder}
            actionLabel={T.reject}
            disabled={pending}
            onConfirm={(note) => void run(() => decide.mutateAsync({ reportId: r.id, decision: "reject", note: note || null }))}
            trigger={<Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={pending} />}
          >
            <X className="size-3.5" />
            {T.reject}
          </Popconfirm>
        )}

        {(r.status === "accepted" || r.status === "rejected") && (
          <>
            {r.decided_by_name && r.decided_at && (
              <span className="text-xs text-muted-foreground">
                {r.decided_by_name} · {shortDate(r.decided_at)}
              </span>
            )}
            {r.can_undo && (
              <Popconfirm
                testId="subst-undo"
                title={T.undoTitle}
                hint={T.undoText}
                actionLabel={T.undo}
                disabled={pending}
                onConfirm={() => void run(() => undo.mutateAsync(r.id))}
                trigger={<Button type="button" size="sm" variant="ghost" className="gap-1.5 text-muted-foreground" disabled={pending} />}
              >
                <RotateCcw className="size-3.5" />
                {T.undo}
              </Popconfirm>
            )}
          </>
        )}
      </div>
    </li>
  );
}
