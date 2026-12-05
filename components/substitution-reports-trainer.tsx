"use client";

import { useState } from "react";
import { Check, Repeat, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popconfirm } from "@/components/ui/popconfirm";
import { useCourseSettings } from "@/hooks/useCourseSettings";
import {
  useReportSubstitution,
  useRespondSubstitutionReport,
  useSubstitutionCandidates,
  useWithdrawSubstitutionReport,
} from "@/hooks/useSubstitutionReports";
import {
  firstName,
  reportPartyId,
  reportPartyName,
  substitutionReportErrorMessage,
  type MySubstitutionReport,
} from "@/lib/substitutionReports";
import { fillTemplate, formatShortDayMonth, formatTimeShort, getIsoWeekday } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.substReports;

/** Rolle der angesehenen Person in einer Meldung. */
export function isReportSubstitute(r: MySubstitutionReport, selfId: string | undefined): boolean {
  return !!selfId && r.substitute_trainer_id === selfId;
}

/** Tag in der Kursliste: „⇄ Vertretung für Tom“ bzw. „⇄ Vertreten von Mia“. */
export function reportTagLabel(r: MySubstitutionReport, selfId: string | undefined): string {
  if (isReportSubstitute(r, selfId)) return `⇄ ${fillTemplate(T.roleSubFor, { name: firstName(r.original_trainer_name) })}`;
  return r.substitute_trainer_name
    ? `⇄ ${fillTemplate(T.roleSubBy, { name: firstName(r.substitute_trainer_name) })}`
    : `⇄ ${T.roleSubUnknown}`;
}

/** Kleine Zeile unter dem Tag: „Wartet auf Studio“, „Wartet auf Tom“, „Du bestätigst“. */
export function reportWaitText(r: MySubstitutionReport, selfId: string | undefined): string | null {
  if (r.status === "pending_studio") return T.status.waitStudio;
  if (r.status !== "pending_party") return null;
  if (selfId && reportPartyId(r) === selfId) return T.status.youConfirm;
  return fillTemplate(T.status.waitParty, { name: firstName(reportPartyName(r)) });
}

function courseTitle(r: MySubstitutionReport): string {
  return r.slot_title || r.course_type_name || t.plans.specialDefaultTitle;
}

function dayLabel(iso: string): string {
  const wd = getIsoWeekday(iso) as keyof typeof t.plans.weekdaysShort;
  return `${t.plans.weekdaysShort[wd]} ${formatShortDayMonth(iso)}`;
}

function courseLine(r: MySubstitutionReport): string {
  return `${dayLabel(r.date)} · ${formatTimeShort(r.start_time)} · ${r.studio_name}`;
}

function CardShell({
  title,
  count,
  tone,
  testId,
  children,
}: {
  title: string;
  count: number;
  tone: "warning" | "neutral";
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <section
      data-testid={testId}
      className={cn(
        "overflow-hidden rounded-2xl border bg-card shadow-xs",
        tone === "warning" ? "border-warning/40" : "border-border",
      )}
    >
      <h2
        className={cn(
          "flex items-center gap-2 border-b px-4 py-2.5 font-heading text-sm font-extrabold",
          tone === "warning" ? "border-warning/30 bg-warning-bg text-warning" : "border-border",
        )}
      >
        <Repeat className="size-4 shrink-0" />
        <span className="flex-1">{title}</span>
        <span className="font-sans text-xs font-bold tabular-nums">{count}</span>
      </h2>
      <ul className="divide-y divide-border">{children}</ul>
    </section>
  );
}

/** „Bitte bestätigen“: Meldungen, bei denen die angesehene Person die Gegenseite ist. */
export function ConfirmReportsCard({
  reports,
  readOnly,
  onError,
}: {
  reports: MySubstitutionReport[];
  readOnly: boolean;
  onError: (message: string | null) => void;
}) {
  if (reports.length === 0) return null;
  return (
    <CardShell title={T.confirmTitle} count={reports.length} tone="warning" testId="subst-confirm-card">
      {reports.map((r) => (
        <ConfirmItem key={r.id} report={r} readOnly={readOnly} onError={onError} />
      ))}
    </CardShell>
  );
}

function ConfirmItem({
  report: r,
  readOnly,
  onError,
}: {
  report: MySubstitutionReport;
  readOnly: boolean;
  onError: (message: string | null) => void;
}) {
  const respond = useRespondSubstitutionReport();
  const [tn, setTn] = useState("");
  const iAmOriginal = r.direction === "i_substituted";
  const other = firstName(iAmOriginal ? r.substitute_trainer_name : r.original_trainer_name);
  const tnMissing = r.needs_participants && !/^\d+$/.test(tn.trim());

  async function answer(accept: boolean, note: string | null) {
    onError(null);
    try {
      await respond.mutateAsync({
        reportId: r.id,
        accept,
        note,
        participantCount: accept && r.needs_participants ? Number(tn.trim()) : null,
      });
    } catch (error) {
      console.error(error);
      onError(substitutionReportErrorMessage(error));
    }
  }

  return (
    <li className="space-y-2 px-4 py-3" data-testid="subst-confirm-item">
      <p className="font-heading text-sm font-bold">
        {fillTemplate(iAmOriginal ? T.askWasI : T.askDidI, { name: other })}
      </p>
      <div className="text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">{courseTitle(r)}</p>
        <p className="tabular-nums">{courseLine(r)}</p>
        <p>{fillTemplate(T.reportedOn, { date: formatShortDayMonth(r.created_at.slice(0, 10)) })}</p>
      </div>
      {r.note && <p className="rounded-md bg-muted/50 px-2.5 py-1.5 text-xs">„{r.note}“</p>}
      <p className="text-xs text-muted-foreground">
        {iAmOriginal ? fillTemplate(T.effectOriginal, { name: other }) : T.effectSubstitute}
        {r.studio_approval ? ` ${T.effectStudio}` : ""}
      </p>
      {r.reminded_at && (
        <p className="text-xs font-semibold text-warning">
          {fillTemplate(T.remindedOn, { date: formatShortDayMonth(r.reminded_at.slice(0, 10)) })}
        </p>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {r.needs_participants && (
            <Input
              value={tn}
              onChange={(e) => setTn(e.target.value)}
              inputMode="numeric"
              placeholder={T.participantsPlaceholder}
              aria-label={T.participantsPlaceholder}
              className="h-8 w-28 text-xs tabular-nums"
            />
          )}
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={respond.isPending || tnMissing}
            disabledReason={respond.isPending ? null : T.errors.participants}
            onClick={() => void answer(true, null)}
            data-testid="subst-confirm-yes"
          >
            <Check className="size-3.5" />
            {iAmOriginal ? T.yesOriginal : T.yesSubstitute}
          </Button>
          <Popconfirm
            testId="subst-decline"
            title={T.declineTitle}
            hint={fillTemplate(T.declineText, { name: firstName(iAmOriginal ? r.substitute_trainer_name : r.original_trainer_name) })}
            inputPlaceholder={T.declinePlaceholder}
            actionLabel={T.declineAction}
            disabled={respond.isPending}
            onConfirm={(note) => void answer(false, note || null)}
            trigger={<Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={respond.isPending} />}
          >
            <X className="size-3.5" />
            {T.no}
          </Popconfirm>
        </div>
      )}
    </li>
  );
}

/** Darf die meldende Person zurückziehen? (wie withdraw_substitution_report) */
export function canWithdrawReport(r: MySubstitutionReport, selfId: string | undefined): boolean {
  if (!selfId || r.reported_by !== selfId) return false;
  return (
    r.status === "pending_party" ||
    r.status === "declined" ||
    (r.status === "pending_studio" && !r.party_confirmed_at)
  );
}

/** „Vertretungen“: offene, widersprochene und abgelehnte Meldungen im Zeitraum (ohne „Bitte bestätigen“). */
export function MyReportsCard({
  reports,
  selfId,
  readOnly,
  onError,
}: {
  reports: MySubstitutionReport[];
  selfId: string | undefined;
  readOnly: boolean;
  onError: (message: string | null) => void;
}) {
  const withdraw = useWithdrawSubstitutionReport();
  if (reports.length === 0) return null;

  async function handleWithdraw(id: string) {
    onError(null);
    try {
      await withdraw.mutateAsync(id);
    } catch (error) {
      console.error(error);
      onError(substitutionReportErrorMessage(error));
    }
  }

  return (
    <CardShell title={T.reportsTitle} count={reports.length} tone="neutral" testId="subst-reports-card">
      {reports.map((r) => {
        const iAmSub = isReportSubstitute(r, selfId);
        const iReported = r.reported_by === selfId;
        const other = firstName(iAmSub ? r.original_trainer_name : r.substitute_trainer_name);
        const statusText =
          r.status === "declined"
            ? T.status.declined
            : r.status === "rejected"
              ? T.status.rejected
              : reportWaitText(r, selfId);
        const statusTone =
          r.status === "declined" || r.status === "rejected"
            ? "bg-destructive-bg text-destructive"
            : "bg-warning-bg text-warning";
        // Wer hat widersprochen? Die Gegenseite der meldenden Person.
        const decliner = firstName(reportPartyName(r));
        const reporter = firstName(r.direction === "i_substituted" ? r.substitute_trainer_name : r.original_trainer_name);
        const withdrawHint =
          r.direction === "was_substituted"
            ? r.status === "declined"
              ? fillTemplate(T.withdrawConflict, { name: firstName(r.original_trainer_name) })
              : T.withdrawOriginal
            : r.status === "declined"
              ? fillTemplate(T.withdrawConflict, { name: firstName(r.original_trainer_name) })
              : fillTemplate(T.withdrawParty, { name: firstName(r.original_trainer_name) });
        return (
          <li key={r.id} className="space-y-1.5 px-4 py-3" data-testid="subst-report-item">
            <div className="flex items-start justify-between gap-2">
              <p className="font-heading text-sm font-bold">
                {iAmSub
                  ? fillTemplate(T.roleSubFor, { name: other })
                  : other
                    ? fillTemplate(T.roleSubBy, { name: other })
                    : T.roleSubUnknown}
              </p>
              {statusText && (
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold", statusTone)}>{statusText}</span>
              )}
            </div>
            <div className="text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">{courseTitle(r)}</p>
              <p className="tabular-nums">{courseLine(r)}</p>
              <p>{iReported ? T.reportedByYou : fillTemplate(T.reportedBy, { name: reporter })}</p>
            </div>
            {r.status === "declined" && iReported && (
              <div className="space-y-1 rounded-md bg-destructive-bg/60 px-2.5 py-1.5 text-xs">
                <p className="font-semibold text-destructive">{fillTemplate(T.declinedByOther, { name: decliner })}</p>
                {r.decline_note && <p>„{r.decline_note}“</p>}
                <p className="text-muted-foreground">{fillTemplate(T.declinedHint, { name: decliner })}</p>
              </div>
            )}
            {r.status === "declined" && !iReported && (
              <p className="text-xs text-muted-foreground">{fillTemplate(T.declinedByYou, { name: reporter })}</p>
            )}
            {r.status === "rejected" && (
              <p className="text-xs text-muted-foreground">
                {fillTemplate(T.rejectedByStudio, { name: firstName(r.original_trainer_name) })}
                {r.decision_note ? ` ${fillTemplate(T.rejectedNote, { note: r.decision_note })}` : ""}
              </p>
            )}
            {!readOnly && canWithdrawReport(r, selfId) && (
              <Popconfirm
                testId="subst-withdraw"
                title={T.withdrawTitle}
                hint={withdrawHint}
                actionLabel={T.withdraw}
                disabled={withdraw.isPending}
                onConfirm={() => void handleWithdraw(r.id)}
                trigger={<Button type="button" variant="outline" size="sm" className="mt-1" disabled={withdraw.isPending} />}
              >
                {T.withdraw}
              </Popconfirm>
            )}
          </li>
        );
      })}
    </CardShell>
  );
}

/** Termin, für den „Wer hat dich vertreten?“ geöffnet wird. */
export interface WasSubstitutedTarget {
  slotId: string;
  date: string;
  companyId: string;
  studioName: string;
  title: string;
  startTime: string;
  endTime: string;
}

/** „Wer hat dich vertreten?“: Person (für das Studio freigegeben) oder „Weiß ich nicht“, optional Notiz. */
export function WasSubstitutedDrawer({
  target,
  onClose,
  onDone,
}: {
  target: WasSubstitutedTarget | null;
  onClose: () => void;
  onDone?: () => void;
}) {
  const { data: candidates, isLoading } = useSubstitutionCandidates(target?.slotId ?? null, target?.date ?? null);
  const { data: settings } = useCourseSettings(target?.companyId);
  const report = useReportSubstitution();
  const [choice, setChoice] = useState<string>("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const studioApproval = settings?.substitution_studio_approval ?? true;
  const unknown = choice === "unknown";
  const chosenName = candidates?.find((c) => c.trainer_id === choice)?.display_name ?? "";

  function close() {
    setChoice("");
    setNote("");
    setError(null);
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!target || !choice) return;
    setError(null);
    try {
      await report.mutateAsync({
        slotId: target.slotId,
        date: target.date,
        direction: "was_substituted",
        substituteTrainerId: unknown ? null : choice,
        note,
      });
      close();
      onDone?.();
    } catch (err) {
      console.error(err);
      setError(substitutionReportErrorMessage(err));
    }
  }

  const option = (value: string, label: string, hint: string) => (
    <button
      key={value}
      type="button"
      role="radio"
      aria-checked={choice === value}
      onClick={() => setChoice(value)}
      data-testid="was-sub-option"
      className={cn(
        "flex w-full items-center gap-2.5 rounded-[10px] border px-3 py-2.5 text-left",
        choice === value ? "border-primary bg-accent ring-1 ring-primary ring-inset" : "border-border bg-card hover:bg-muted/50",
      )}
    >
      <span
        aria-hidden="true"
        className={cn("size-4 shrink-0 rounded-full border-2", choice === value ? "border-[5px] border-primary" : "border-border")}
      />
      <span className="min-w-0">
        <span className="block text-sm font-bold">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );

  return (
    <Drawer
      open={Boolean(target)}
      onClose={close}
      title={T.drawerTitle}
      description={
        target
          ? `${target.title} · ${dayLabel(target.date)}, ${formatTimeShort(target.startTime)} – ${formatTimeShort(target.endTime)} · ${target.studioName}`
          : undefined
      }
    >
      {target && (
        <form onSubmit={submit} className="space-y-4" data-testid="was-substituted-drawer">
          <div className="space-y-1.5">
            <div className="text-sm font-semibold">{T.whoLabel}</div>
            {isLoading ? (
              <p className="text-sm text-muted-foreground">{t.common.loading}</p>
            ) : (
              <div role="radiogroup" aria-label={T.whoLabel} className="space-y-2">
                {(candidates ?? []).map((c) =>
                  option(c.trainer_id, c.display_name, fillTemplate(T.clearedFor, { studio: target.studioName })),
                )}
                {(candidates ?? []).length === 0 && <p className="text-xs text-muted-foreground">{T.noCandidates}</p>}
                {option("unknown", T.unknown, T.unknownHint)}
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="was-sub-note">
              {T.noteLabel} <span className="font-normal text-muted-foreground">{T.optional}</span>
            </Label>
            <textarea
              id="was-sub-note"
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={T.notePlaceholder}
              className="w-full rounded-lg border border-input bg-card px-3 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
          </div>
          {choice && (
            <div className="space-y-1 rounded-lg border border-link-500/30 bg-link-500/5 px-3.5 py-2.5 text-xs text-foreground/85">
              <p className="font-semibold">{T.infoAway}</p>
              <p>
                {unknown
                  ? T.infoUnknown
                  : fillTemplate(studioApproval ? T.infoNamedStudio : T.infoNamed, { name: firstName(chosenName) })}
              </p>
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button
              type="submit"
              className="flex-1 gap-1.5"
              disabled={report.isPending || !choice}
              disabledReason={report.isPending ? null : T.pickWho}
              data-testid="was-sub-submit"
            >
              <Repeat className="size-4" />
              {T.submit}
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              {t.common.cancel}
            </Button>
          </div>
        </form>
      )}
    </Drawer>
  );
}
