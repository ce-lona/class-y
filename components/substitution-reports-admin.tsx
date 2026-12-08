"use client";

import { useState, type ReactNode } from "react";
import { Bell, Check, CheckCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popconfirm } from "@/components/ui/popconfirm";
import { SelectPill } from "@/components/choice-pills";
import { ListAvatar, ListCell, ListRow, ListTh } from "@/components/list-page";
import {
  useAdminConfirmSubstitutionReport,
  useCompanySubstitutionReports,
  useDecideSubstitutionReport,
  useRemindSubstitutionReport,
  useSubstitutionCandidates,
} from "@/hooks/useSubstitutionReports";
import {
  reportPartyName,
  reporterName,
  substitutionReportErrorMessage,
  type CompanySubstitutionReport,
} from "@/lib/substitutionReports";
import { fillTemplate, formatShortDayMonth, formatTimeShort, getInitials, getIsoWeekday } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.substReports;

/** Offen aus Sicht des Studios: wartet auf jemanden oder widersprochen. */
export function isOpenForStudio(r: Pick<CompanySubstitutionReport, "status">): boolean {
  return r.status === "pending_party" || r.status === "pending_studio" || r.status === "declined";
}

function dayLabel(iso: string): string {
  const wd = getIsoWeekday(iso) as keyof typeof t.plans.weekdaysShort;
  return `${t.plans.weekdaysShort[wd]} ${formatShortDayMonth(iso)}`;
}

/** Stand der Meldung in einem Satz (Spalte „Stand“). */
function stateLabel(r: CompanySubstitutionReport): { label: string; tone: "wait" | "bad" } {
  if (r.status === "declined") return { label: T.status.declined, tone: "bad" };
  if (r.status === "pending_party") {
    return { label: fillTemplate(T.status.waitParty, { name: reportPartyName(r) ?? "" }), tone: "wait" };
  }
  return { label: r.substitute_trainer_id ? T.status.waitStudio : T.steps.studioFind, tone: "wait" };
}

/** Knöpfe der Aktionen-Spalte: gleiche Breite, Icon + Text, wie „Erledigen“ in der Kursliste. */
const actionClass = "h-7 w-full justify-center gap-1 px-2 text-xs";

/**
 * Kurse › oben: offene Vertretungsmeldungen (alle Zeiträume) als Tabelle mit festen Aktions-Plätzen:
 * links Erinnern bzw. Ablehnen, rechts Bestätigen bzw. Eintragen. Verschwindet, wenn nichts offen ist.
 * Prototyp: design/prototypes/kurse-vertretungen.html (Variante A).
 */
export function SubstitutionReportsSection({
  companyId,
  studioId,
  multiStudio,
}: {
  companyId: string | undefined;
  studioId: string | null;
  multiStudio: boolean;
}) {
  const { data: reports } = useCompanySubstitutionReports(companyId, studioId);
  const decide = useDecideSubstitutionReport();
  const [error, setError] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const open = (reports ?? [])
    .filter(isOpenForStudio)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  if (open.length === 0) return null;

  const approvable = open.filter(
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

  return (
    <section
      id="vertretungen-offen"
      className="scroll-mt-4 overflow-hidden rounded-xl border border-warning/30 bg-card"
      data-testid="substitution-reports-section"
      aria-label={T.sectionTitle}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-warning/30 bg-warning-bg px-4 py-2.5">
        <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden="true" />
        <h2 className="font-heading text-[15px] font-bold">
          {T.sectionTitle} · {open.length}
        </h2>
        <span className="text-[13px] text-muted-foreground">{T.openHintRule}</span>
        {approvable.length > 1 && (
          <div className="ml-auto">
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
                  className="h-7 gap-1 px-2 text-xs"
                  disabled={bulkBusy}
                  data-testid="subst-approve-all"
                />
              }
            >
              <CheckCheck className="size-3.5" />
              {fillTemplate(T.approveAll, { count: approvable.length })}
            </Popconfirm>
          </div>
        )}
      </div>
      {error && <div className="border-b border-border bg-destructive-bg px-4 py-2 text-sm text-destructive">{error}</div>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] table-auto border-collapse text-sm">
          <thead>
            <tr>
              <ListTh className="h-9">{T.colDate}</ListTh>
              <ListTh className="h-9">{T.colCourse}</ListTh>
              {multiStudio && <ListTh className="h-9">{T.colStudio}</ListTh>}
              <ListTh className="h-9">{T.colSubstitute}</ListTh>
              <ListTh className="h-9">{T.colOriginal}</ListTh>
              <ListTh className="h-9">{T.colState}</ListTh>
              <ListTh className="h-9" align="right">
                {T.colActions}
              </ListTh>
            </tr>
          </thead>
          <tbody>
            {open.map((r) => (
              <ReportRow key={r.id} report={r} multiStudio={multiStudio} onError={setError} busy={bulkBusy} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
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
  const needsPicker = r.status === "pending_studio" && !r.substitute_trainer_id;
  const { data: candidates } = useSubstitutionCandidates(
    needsPicker ? r.course_plan_slot_id : null,
    needsPicker ? r.date : null,
  );
  const [pick, setPick] = useState<string | null>(null);
  const pending = busy || remind.isPending || confirm.isPending || decide.isPending;
  const party = reportPartyName(r) ?? "";
  const reporter = reporterName(r) ?? "";
  const title = r.slot_title || r.course_type_name || t.plans.specialDefaultTitle;
  const pickedName = candidates?.find((c) => c.trainer_id === pick)?.display_name ?? "";
  const state = stateLabel(r);
  // Volle Geschichte als Tooltip auf „Stand“: wer gemeldet hat, Notiz, Widerspruch.
  const stateTitle = [
    fillTemplate(r.direction === "i_substituted" ? T.reportedByHadSub : T.reportedByWasSub, { name: reporter }),
    r.note ? `„${r.note}“` : null,
    r.status === "declined"
      ? fillTemplate(r.direction === "was_substituted" ? T.conflictTextAway : T.conflictText, {
          reporter,
          name: r.original_trainer_name,
        })
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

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

  // Linker Platz: Erinnern (wartet auf Person) bzw. Ablehnen (Studio entscheidet).
  let secondary: ReactNode = null;
  // Rechter Platz: Bestätigen (für die Person bzw. als Studio) oder Eintragen (wer hat vertreten?).
  let primary: ReactNode = null;
  if (r.status === "pending_party") {
    secondary = (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={actionClass}
        disabled={pending}
        title={r.reminded_at ? fillTemplate(T.remindedAt, { date: formatShortDayMonth(r.reminded_at.slice(0, 10)) }) : undefined}
        onClick={() => void run(() => remind.mutateAsync(r.id))}
        data-testid="subst-remind"
      >
        <Bell className="size-3.5" />
        {T.remind}
      </Button>
    );
    primary = (
      <Popconfirm
        tone="primary"
        testId="subst-confirm-for"
        title={fillTemplate(T.confirmForTitle, { name: party })}
        hint={fillTemplate(T.confirmForText, { name: party })}
        inputPlaceholder={r.needs_participants ? T.participantsPlaceholder : undefined}
        actionLabel={T.confirm}
        disabled={pending}
        onConfirm={(text) => void run(() => confirm.mutateAsync({ reportId: r.id, participantCount: pcFrom(text) }))}
        trigger={
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={actionClass}
            disabled={pending}
            title={fillTemplate(T.confirmFor, { name: party })}
          />
        }
      >
        <Check className="size-3.5" />
        {T.confirm}
      </Popconfirm>
    );
  } else if (r.status === "pending_studio") {
    secondary = (
      <Popconfirm
        testId="subst-reject"
        title={T.rejectTitle}
        hint={fillTemplate(T.rejectText, { name: r.original_trainer_name })}
        inputPlaceholder={T.rejectPlaceholder}
        actionLabel={T.reject}
        disabled={pending}
        onConfirm={(note) => void run(() => decide.mutateAsync({ reportId: r.id, decision: "reject", note: note || null }))}
        trigger={<Button type="button" size="sm" variant="outline" className={actionClass} disabled={pending} />}
      >
        <X className="size-3.5" />
        {T.reject}
      </Popconfirm>
    );
    primary = needsPicker ? (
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
            variant="outline"
            className={actionClass}
            disabled={pending || !pick}
            disabledReason={pending ? null : T.pickWho}
          />
        }
      >
        <Check className="size-3.5" />
        {T.assign}
      </Popconfirm>
    ) : (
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
        trigger={
          <Button type="button" size="sm" variant="outline" className={actionClass} disabled={pending} title={T.approve} />
        }
      >
        <Check className="size-3.5" />
        {T.confirm}
      </Popconfirm>
    );
  }

  return (
    <ListRow className="h-[42px]" testId="subst-admin-row">
      <ListCell className="text-muted-foreground tabular-nums">
        {dayLabel(r.date)} · {formatTimeShort(r.start_time)}
      </ListCell>
      <ListCell>
        <span className="font-semibold text-foreground">{title}</span>
      </ListCell>
      {multiStudio && <ListCell className="text-muted-foreground">{r.studio_name}</ListCell>}
      <ListCell>
        {needsPicker ? (
          <SelectPill
            testId="subst-assign-pick"
            title={T.assignPlaceholder}
            placeholder={T.assignPlaceholder}
            value={pick}
            onChange={setPick}
            options={(candidates ?? []).map((c) => ({ value: c.trainer_id, label: c.display_name }))}
          />
        ) : r.substitute_trainer_name ? (
          <span className="flex items-center gap-2">
            <ListAvatar small initials={getInitials(r.substitute_trainer_name, null)} className="bg-accent text-accent-foreground" />
            <span className="font-medium text-foreground">{r.substitute_trainer_name}</span>
          </span>
        ) : (
          <span className="text-warning">{T.whoUnknown}</span>
        )}
      </ListCell>
      <ListCell className="text-muted-foreground">{r.original_trainer_name}</ListCell>
      <ListCell fill title={stateTitle}>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn("min-w-0 truncate", state.tone === "bad" ? "text-destructive" : "text-muted-foreground")}>
            {state.label}
          </span>
          {r.needs_participants && (
            <span className="shrink-0 text-xs font-semibold text-warning">· {T.participantsNeeded}</span>
          )}
        </span>
      </ListCell>
      <ListCell stop>
        <div className="grid grid-cols-[6.5rem_6.5rem] justify-end gap-1.5">
          <div>{secondary}</div>
          <div>{primary}</div>
        </div>
      </ListCell>
    </ListRow>
  );
}
