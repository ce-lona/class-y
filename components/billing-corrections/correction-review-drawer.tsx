"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, Check } from "lucide-react";
import { ChoicePills, SelectPill, type ChoiceOption } from "@/components/choice-pills";
import {
  CorrectionStatusTag,
  KindIcon,
  courseText,
  employmentLabel,
  rateModelLabel,
  sessionChanges,
  shortDateTime,
  sinceLabel,
} from "@/components/billing-corrections/correction-ui";
import { HintBadge } from "@/components/status-tag";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TimeInput } from "@/components/ui/time-input";
import {
  useApplyBillingCorrectionItem,
  useFinishBillingCorrection,
  useMarkBillingCorrectionItemDone,
  useRejectBillingCorrectionItem,
  useReopenBillingCorrectionItem,
} from "@/hooks/useBillingCorrections";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useStudios } from "@/hooks/useStudios";
import {
  correctionErrorCode,
  effectiveValues,
  isTaken,
  type CorrectionCase,
  type CorrectionItem,
  type CorrectionOverrides,
} from "@/lib/billingCorrections";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import { fillTemplate as fill } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Admin/Kurskoordination: „Korrekturwunsch von X“. Je Punkt eine Karte mit Kurs, Änderung,
 * Notiz und Übernehmen / Anpassen / Ablehnen. Übernommene Punkte ändern die Daten sofort; die neue
 * Version entsteht danach wie bisher unter „Korrekturen“.
 */

const T = t.corrections;
const V = T.review;

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

function errorText(err: unknown): string {
  return T.errors[correctionErrorCode(err)];
}

function ChangeRow({ label, from, to }: { label: string; from?: string | null; to: string }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 text-[13px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="[overflow-wrap:anywhere]">
        {from != null && (
          <>
            <s className="text-muted-foreground">{from}</s>
            <span className="mx-1.5 text-muted-foreground">→</span>
          </>
        )}
        <b className="font-semibold">{to}</b>
      </span>
    </div>
  );
}

function changeRows(i: CorrectionItem): React.ReactNode {
  const eff = effectiveValues(i);
  const b = i.before ?? {};
  const name = i.trainer_name;
  switch (i.kind) {
    case "missing_session":
      return eff.slot_trainer_id && eff.slot_trainer_id !== i.trainer_id && eff.slot_trainer_name ? (
        <>
          <ChangeRow label={V.trainerLabel} from={eff.slot_trainer_name} to={name} />
          <ChangeRow label={V.statusLabel} to={V.given} />
        </>
      ) : (
        <ChangeRow label={V.changeLabel} to={fill(V.logFor, { name })} />
      );
    case "extra_session":
      return (
        <ChangeRow
          label={V.statusLabel}
          from={V.given}
          to={
            eff.reason === "cancelled"
              ? T.reasons.cancelled
              : eff.reason === "duplicate"
                ? V.duplicateDelete
                : eff.substituted_by_name
                  ? fill(V.givenBy, { name: eff.substituted_by_name })
                  : V.givenByUnknown
          }
        />
      );
    case "session_change":
      return sessionChanges(b, eff).map((c) => <ChangeRow key={c.key} label={c.label} from={c.from} to={c.to} />);
    case "contract_type": {
      const docKind = (type: string | null | undefined) =>
        type === "freelancer" ? t.creditNotes.kind.credit_note : t.creditNotes.kind.statement;
      return (
        <>
          <ChangeRow label={V.contractTypeLabel} from={employmentLabel(b.employment_type)} to={employmentLabel(eff.employment_type)} />
          <ChangeRow label={V.sinceLabel} to={sinceLabel(eff.valid_from)} />
          <ChangeRow label={V.documentLabel} from={docKind(b.employment_type)} to={docKind(eff.employment_type)} />
        </>
      );
    }
    case "contract_rate":
      return (
        <>
          <ChangeRow
            label={fill(V.rateLabel, { model: rateModelLabel(b.rate_model) })}
            from={b.rate_amount != null ? formatEuro(Number(b.rate_amount)) : "–"}
            to={eff.rate_amount != null ? formatEuro(Number(eff.rate_amount)) : "–"}
          />
          <ChangeRow label={V.sinceLabel} to={sinceLabel(eff.valid_from)} />
        </>
      );
    default:
      return null;
  }
}

function doesText(i: CorrectionItem): string {
  const eff = effectiveValues(i);
  const name = firstName(i.trainer_name);
  const doc = `${t.creditNotes.kind[i.document_kind]} ${i.document_number ?? ""}`.trim();
  switch (i.kind) {
    case "missing_session":
      return fill(V.does.missing_session, { name });
    case "extra_session":
      return eff.reason === "cancelled"
        ? V.does.cancelled
        : eff.reason === "duplicate"
          ? V.does.duplicate
          : eff.substituted_by_name
            ? fill(V.does.substituted, { name: eff.substituted_by_name })
            : V.does.substitutedUnknown;
    case "session_change":
      return V.does.session_change;
    case "contract_type":
      return `${fill(V.does.contract_type, { name, document: doc })} ${
        eff.employment_type === "freelancer" ? fill(V.does.contract_type_freelancer, { name }) : V.does.contract_type_employee
      }`;
    case "contract_rate":
      return eff.valid_from
        ? fill(V.does.contract_rate_split, { name, month: formatMonth(eff.valid_from.slice(0, 7)) })
        : fill(V.does.contract_rate_always, { name });
    default:
      return V.does.other;
  }
}

/** Kurs der Karte (grau oben): beim fehlenden Kurs der Vorschlag, sonst der Kurs vom Beleg. */
function courseOf(i: CorrectionItem): string | null {
  if (i.kind === "missing_session") return courseText(effectiveValues(i));
  if (i.kind === "extra_session" || i.kind === "session_change") return courseText(i.before);
  return null;
}

interface Draft {
  start_time: string;
  end_time: string;
  course_type_id: string | null;
  studio_id: string | null;
  participant_count: string;
}

function draftOf(i: CorrectionItem): Draft {
  const v = { ...i.before, ...effectiveValues(i) };
  return {
    start_time: (v.start_time ?? "").slice(0, 5),
    end_time: (v.end_time ?? "").slice(0, 5),
    course_type_id: v.course_type_id ?? null,
    studio_id: v.studio_id ?? null,
    participant_count: v.participant_count != null ? String(v.participant_count) : "",
  };
}

function overridesOf(i: CorrectionItem, d: Draft): CorrectionOverrides {
  const base = draftOf(i);
  const out: CorrectionOverrides = {};
  if (d.start_time && d.start_time !== base.start_time) out.start_time = d.start_time;
  if (d.end_time && d.end_time !== base.end_time) out.end_time = d.end_time;
  if (d.course_type_id && d.course_type_id !== base.course_type_id) out.course_type_id = d.course_type_id;
  if (d.participant_count !== base.participant_count)
    out.participant_count = d.participant_count.trim() === "" ? null : Number(d.participant_count);
  if (i.kind === "missing_session" && !i.proposal.slot_id && d.studio_id && d.studio_id !== base.studio_id)
    out.studio_id = d.studio_id;
  return out;
}

export function CorrectionReviewDrawer({
  companyId,
  month,
  correction,
  onClose,
  onFinished,
}: {
  companyId: string;
  /** Abrechnungsmonat „YYYY-MM…“. */
  month: string;
  correction: CorrectionCase;
  onClose: () => void;
  onFinished: (message: string) => void;
}) {
  const apply = useApplyBillingCorrectionItem(companyId);
  const reject = useRejectBillingCorrectionItem(companyId);
  const done = useMarkBillingCorrectionItemDone(companyId);
  const reopen = useReopenBillingCorrectionItem(companyId);
  const finish = useFinishBillingCorrection(companyId);
  const { data: courseTypes } = useCourseTypes(companyId, { approvedOnly: true });
  const { data: studios } = useStudios(companyId);

  const [strike, setStrike] = useState<Record<string, boolean>>({});
  const [confirm, setConfirm] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [footError, setFootError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (flash > 0) confirmRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [flash]);

  const items = correction.items;
  const open = items.filter((i) => i.status === "open");
  const resolved = !!correction.resolved_at;
  const name = correction.trainer_name;
  const short = firstName(name);
  const kindName = t.creditNotes.kind[correction.document_kind];
  const docTitle = `${kindName} ${correction.document_number ?? ""}`.trim();
  const hasContract = items.some((i) => (i.kind === "contract_type" || i.kind === "contract_rate") && isTaken(i.status));
  const net = items[0]?.document_net ?? null;
  const newNet = net != null ? items.filter((i) => isTaken(i.status)).reduce((s, i) => s + (i.amount_delta ?? 0), net) : null;

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    setErrors((e) => ({ ...e, [id]: "" }));
    try {
      await fn();
      return true;
    } catch (err) {
      if (correctionErrorCode(err) === "strike_decision_required") {
        setConfirm(id);
        setFlash((f) => f + 1);
      } else {
        setErrors((e) => ({ ...e, [id]: errorText(err) }));
      }
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function onAccept(i: CorrectionItem, opts: { strikeOther?: boolean; overrides?: CorrectionOverrides } = {}) {
    const needsDecision = !!i.other_trainer_id && i.kind === "missing_session";
    let strikeOther: boolean | null = null;
    if (needsDecision) {
      if (opts.strikeOther != null) strikeOther = opts.strikeOther;
      else if (strike[i.id]) strikeOther = true;
      else {
        setConfirm(i.id);
        setFlash((f) => f + 1);
        return false;
      }
    }
    const ok = await act(i.id, () => apply.mutateAsync({ itemId: i.id, overrides: opts.overrides ?? null, strikeOther }));
    if (ok) {
      setConfirm(null);
      setEditing(null);
    }
    return ok;
  }

  async function onAcceptAll() {
    setFootError(null);
    let pending: string | null = null;
    for (const i of open) {
      if (!i.can_decide || i.kind === "other") continue;
      if (i.kind === "missing_session" && i.other_trainer_id && !strike[i.id]) {
        pending ??= i.id;
        continue;
      }
      await onAccept(i);
    }
    if (pending) {
      setConfirm(pending);
      setFlash((f) => f + 1);
    }
  }

  async function onFinish() {
    setFootError(null);
    try {
      const res = await finish.mutateAsync(correction.comment_id);
      onFinished(
        res.approved ? V.finishedApproved : items.some((i) => isTaken(i.status) && i.kind !== "other") ? V.finished : V.finishedNothing,
      );
    } catch (err) {
      setFootError(errorText(err));
    }
  }

  const finishReason = open.length > 0 ? V.stillOpenHint : null;
  const anyAuto = open.some((i) => i.kind !== "other" && i.can_decide);

  return (
    <Drawer
      open
      onClose={onClose}
      title={fill(V.drawerTitle, { name })}
      description={fill(hasContract ? V.drawerDescriptionContract : V.drawerDescription, {
        document: docTitle,
        month: formatMonth(month.slice(0, 7)),
        date: shortDateTime(correction.created_at),
      })}
      className="md:max-w-xl"
      footer={
        <div className="space-y-2">
          {footError && <p className="text-sm text-destructive">{footError}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {net != null && newNet != null && (
              <span className="mr-auto text-[13px] text-muted-foreground" data-testid="correction-sum">
                {kindName} {formatEuro(net)} → <b className="text-foreground tabular-nums">{formatEuro(newNet)}</b>
              </span>
            )}
            {!resolved && anyAuto && (
              <Button variant="outline" disabled={!!busy} onClick={onAcceptAll} data-testid="correction-accept-all">
                {V.acceptAll}
              </Button>
            )}
            {!resolved && (
              <Button
                disabled={open.length > 0 || finish.isPending || !!busy}
                disabledReason={finishReason}
                onClick={onFinish}
                data-testid="correction-finish"
              >
                {open.length > 0 ? fill(V.stillOpen, { count: open.length }) : V.finish}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-3" data-testid="correction-review">
        {correction.body && (
          <p className="border-l-2 border-warning py-px pl-2.5 text-[13px] whitespace-pre-wrap">{correction.body}</p>
        )}
        {items.map((i) => {
          const isOpen = i.status === "open";
          const eff = effectiveValues(i);
          const course = courseOf(i);
          const manual = i.kind === "other";
          const contract = i.kind === "contract_type" || i.kind === "contract_rate";
          const notAllowed = i.can_decide ? null : contract ? V.notAllowedContract : V.notAllowedStudio;
          const other = i.other_trainer_name;
          const amount = manual ? (
            <HintBadge tone="neutral">{V.noteTag}</HintBadge>
          ) : contract ? (
            <HintBadge tone="info">{V.agreementTag}</HintBadge>
          ) : i.amount_delta != null && i.amount_delta !== 0 ? (
            <span className={cn("font-bold tabular-nums", i.amount_delta < 0 ? "text-destructive" : "text-success")}>
              {i.amount_delta > 0 ? "+" : ""}
              {formatEuro(i.amount_delta)}
            </span>
          ) : null;

          return (
            <div
              key={i.id}
              className={cn(
                "overflow-hidden rounded-xl border bg-card",
                isTaken(i.status) ? "border-success/40" : i.status === "rejected" ? "border-destructive/30" : "border-border",
              )}
              data-testid="correction-card"
              data-kind={i.kind}
              data-status={i.status}
            >
              <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-3.5 py-2">
                <KindIcon kind={i.kind} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                  {T.kinds[i.kind]}
                  {i.kind === "extra_session" && eff.reason ? ` · ${T.reasons[eff.reason]}` : ""}
                </span>
                {amount}
              </div>
              <div className="space-y-2.5 px-3.5 py-3">
                {course && (
                  <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Calendar className="size-3.5 shrink-0" />
                    <span className="min-w-0 truncate">{course}</span>
                  </p>
                )}
                {!manual && <div className="space-y-1">{changeRows(i)}</div>}
                {i.note && (
                  <p className="border-l-2 border-border pl-2.5 text-[13px] text-foreground/85 italic">
                    {manual ? fill(T.quoted, { text: i.note }) : fill(V.quote, { name: short, text: i.note })}
                  </p>
                )}
                {isOpen && <p className="text-xs text-muted-foreground">{doesText(i)}</p>}

                {i.kind === "missing_session" && other && (
                  isOpen ? (
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-[13px]",
                        strike[i.id] ? "border-primary/50 bg-accent/50" : "border-border",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-[var(--primary)]"
                        checked={!!strike[i.id]}
                        onChange={(e) => setStrike((s) => ({ ...s, [i.id]: e.target.checked }))}
                        data-testid="correction-strike"
                      />
                      <span>
                        <b className="block font-semibold">{fill(V.strike, { name: other })}</b>
                        <span className="text-xs text-muted-foreground">
                          {i.other_document_number
                            ? fill(V.strikeHint, {
                                name: other,
                                document: `${t.creditNotes.kind.credit_note} ${i.other_document_number}`,
                                amount: i.other_amount != null ? formatEuro(-i.other_amount) : "–",
                              })
                            : fill(V.strikeHintNoDoc, { name: other })}
                        </span>
                      </span>
                    </label>
                  ) : isTaken(i.status) ? (
                    <p className="text-xs text-muted-foreground">
                      {fill(i.strike_other ? V.struck : V.kept, { name: other })}
                    </p>
                  ) : null
                )}

                {isOpen && confirm === i.id ? (
                  <div
                    ref={confirmRef}
                    key={flash}
                    className="animate-[pulse_0.5s_ease-in-out_3] space-y-2 rounded-lg border border-warning/50 bg-warning-bg px-3 py-2.5 text-[13px]"
                    data-testid="correction-confirm"
                  >
                    <p>
                      <b>{fill(V.confirmTitle, { name: other ?? "" })}</b> {V.confirmText}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={busy === i.id} onClick={() => onAccept(i, { strikeOther: true })}>
                        {fill(V.confirmStrike, { name: other ?? "" })}
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy === i.id} onClick={() => onAccept(i, { strikeOther: false })}>
                        {V.confirmKeep}
                      </Button>
                    </div>
                  </div>
                ) : isOpen && editing === i.id && draft ? (
                  <AdjustForm
                    item={i}
                    draft={draft}
                    onChange={setDraft}
                    courseTypes={(courseTypes ?? []).map((ct) => ({ value: ct.id, label: ct.name }))}
                    studios={(studios ?? []).map((s) => ({ value: s.id, label: s.name }))}
                    busy={busy === i.id}
                    onSubmit={() => onAccept(i, { overrides: overridesOf(i, draft) })}
                    onCancel={() => setEditing(null)}
                  />
                ) : isOpen && rejecting === i.id ? (
                  <div className="space-y-2">
                    <Label htmlFor={`reject-${i.id}`} className="text-[13px]">
                      {fill(V.rejectReason, { name: short })}
                      <span className="font-normal text-muted-foreground"> {T.request.optional}</span>
                    </Label>
                    <Input
                      id={`reject-${i.id}`}
                      value={rejectNote}
                      maxLength={1000}
                      placeholder={V.rejectPlaceholder}
                      onChange={(e) => setRejectNote(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy === i.id}
                        onClick={async () => {
                          if (await act(i.id, () => reject.mutateAsync({ itemId: i.id, note: rejectNote }))) {
                            setRejecting(null);
                            setRejectNote("");
                          }
                        }}
                        data-testid="correction-reject-confirm"
                      >
                        {V.reject}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRejecting(null)}>
                        {V.cancel}
                      </Button>
                    </div>
                  </div>
                ) : isOpen ? (
                  <div className="flex flex-wrap gap-2">
                    {manual ? (
                      <Button
                        size="sm"
                        className="gap-1.5"
                        disabled={!i.can_decide || busy === i.id}
                        disabledReason={notAllowed}
                        onClick={() => act(i.id, () => done.mutateAsync(i.id))}
                        data-testid="correction-done"
                      >
                        <Check className="size-3.5" />
                        {V.done}
                      </Button>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          className="gap-1.5"
                          disabled={!i.can_decide || busy === i.id}
                          disabledReason={notAllowed}
                          onClick={() => onAccept(i)}
                          data-testid="correction-accept"
                        >
                          <Check className="size-3.5" />
                          {V.accept}
                        </Button>
                        {(i.kind === "missing_session" || i.kind === "session_change") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!i.can_decide || busy === i.id}
                            disabledReason={notAllowed}
                            onClick={() => {
                              setEditing(i.id);
                              setDraft(draftOf(i));
                              setRejecting(null);
                              setConfirm(null);
                            }}
                            data-testid="correction-adjust"
                          >
                            {V.adjust}
                          </Button>
                        )}
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      disabled={!i.can_decide || busy === i.id}
                      disabledReason={notAllowed}
                      onClick={() => {
                        setRejecting(i.id);
                        setRejectNote("");
                        setEditing(null);
                        setConfirm(null);
                      }}
                      data-testid="correction-reject"
                    >
                      {V.reject}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <CorrectionStatusTag status={i.status} />
                    {i.decision_note && (
                      <span className="text-xs text-muted-foreground">{fill(T.quoted, { text: i.decision_note })}</span>
                    )}
                    {!resolved && i.can_decide && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto"
                        disabled={busy === i.id}
                        onClick={() => act(i.id, () => reopen.mutateAsync(i.id))}
                        data-testid="correction-undo"
                      >
                        {V.undo}
                      </Button>
                    )}
                  </div>
                )}
                {errors[i.id] && <p className="text-xs text-destructive">{errors[i.id]}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </Drawer>
  );
}

function AdjustForm({
  item,
  draft,
  onChange,
  courseTypes,
  studios,
  busy,
  onSubmit,
  onCancel,
}: {
  item: CorrectionItem;
  draft: Draft;
  onChange: (d: Draft) => void;
  courseTypes: ChoiceOption<string>[];
  studios: ChoiceOption<string>[];
  busy: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const studioEditable = item.kind === "missing_session" && !item.proposal.slot_id && studios.length > 1;
  const invalid = !draft.start_time || !draft.end_time || draft.end_time <= draft.start_time;
  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3" data-testid="correction-adjust-form">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground" htmlFor={`adj-start-${item.id}`}>
            {T.fields.start_time}
          </Label>
          <TimeInput id={`adj-start-${item.id}`} value={draft.start_time} onChange={(v) => onChange({ ...draft, start_time: v })} />
        </div>
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground" htmlFor={`adj-end-${item.id}`}>
            {T.fields.end_time}
          </Label>
          <TimeInput id={`adj-end-${item.id}`} value={draft.end_time} onChange={(v) => onChange({ ...draft, end_time: v })} />
        </div>
        <div>
          <span className="mb-1 block text-xs text-muted-foreground">{T.fields.course_type}</span>
          <SelectPill
            title={T.fields.course_type}
            placeholder={T.request.missing.courseTypePick}
            options={courseTypes}
            value={draft.course_type_id}
            onChange={(v) => onChange({ ...draft, course_type_id: v })}
          />
        </div>
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground" htmlFor={`adj-pc-${item.id}`}>
            {T.fields.participant_count}
          </Label>
          <Input
            id={`adj-pc-${item.id}`}
            type="number"
            inputMode="numeric"
            min={0}
            max={999}
            value={draft.participant_count}
            onChange={(e) => onChange({ ...draft, participant_count: e.target.value })}
          />
        </div>
        {studioEditable && (
          <div className="col-span-2">
            <span className="mb-1 block text-xs text-muted-foreground">{T.fields.studio}</span>
            {studios.length <= 3 ? (
              <ChoicePills
                label={T.fields.studio}
                options={studios}
                value={draft.studio_id}
                onChange={(v) => onChange({ ...draft, studio_id: v })}
              />
            ) : (
              <SelectPill
                title={T.fields.studio}
                placeholder={T.request.missing.studioPick}
                options={studios}
                value={draft.studio_id}
                onChange={(v) => onChange({ ...draft, studio_id: v })}
              />
            )}
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={busy || invalid}
          disabledReason={invalid ? T.errors.invalid_time_range : null}
          onClick={onSubmit}
          data-testid="correction-adjust-submit"
        >
          {V.acceptAdjusted}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {V.cancel}
        </Button>
      </div>
    </div>
  );
}
