"use client";

import { useMemo, useState } from "react";
import { Check, ChevronLeft, Send } from "lucide-react";
import { kindLabel } from "@/components/billing-status-badge";
import { ChoicePills, SelectPill, type ChoiceOption } from "@/components/choice-pills";
import {
  CORRECTION_KINDS,
  KindIcon,
  PointCard,
  courseText,
  dayLabel,
  employmentLabel,
  rateModelLabel,
  reasonText,
  sessionChanges,
} from "@/components/billing-corrections/correction-ui";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TimeInput } from "@/components/ui/time-input";
import { useBillingCorrectionOptions, useRequestBillingCorrection } from "@/hooks/useBillingCorrections";
import {
  correctionErrorCode,
  type CorrectionItemInput,
  type CorrectionKind,
  type CorrectionOptionLine,
  type CorrectionOptions,
  type EmploymentType,
  type ExtraReason,
} from "@/lib/billingCorrections";
import { formatEuro, formatMonth, shiftMonth } from "@/lib/billingExport";
import type { MyBillingDocument } from "@/lib/creditNotes";
import { addMinutesToTime, fillTemplate as fill, getIsoWeekday, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * „Korrektur anfordern“: Die Trainer:in wählt Fälle (Kurs fehlt, Kurs zu viel, …) und den
 * betroffenen Kurs. Daraus entstehen Punkte, die das Studio direkt übernehmen kann. Drawer auf dem
 * Desktop, auf dem Handy über die volle Breite. Vorlage: design/prototypes/korrektur-vorschlaege*.html.
 */

const T = t.corrections;
const R = T.request;

type Step = "menu" | CorrectionKind;

interface DraftPoint {
  input: CorrectionItemInput;
  text: string;
  note: string | null;
}

const fieldClass =
  "min-h-20 w-full resize-y rounded-lg border border-input bg-card px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

function SectionLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <Label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-semibold">
      {children}
    </Label>
  );
}

function Optional() {
  return <span className="font-normal text-muted-foreground"> {R.optional}</span>;
}

/** Auswahl-Kachel für Kurse und Plan-Termine. */
function PickRow({
  selected,
  onClick,
  title,
  meta,
  testId,
}: {
  selected: boolean;
  onClick: () => void;
  title: string;
  meta?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-lg border px-3 py-2 text-left text-[13px] transition-colors",
        selected ? "border-primary/50 bg-accent" : "border-border bg-card hover:border-muted-foreground",
      )}
    >
      <span className="truncate font-semibold">{title}</span>
      <span className="text-primary">{selected ? <Check className="size-4" /> : null}</span>
      {meta && <span className="col-span-2 truncate text-xs text-muted-foreground">{meta}</span>}
    </button>
  );
}

const lineValues = (l: CorrectionOptionLine) => ({
  date: l.date,
  start_time: l.start_time,
  end_time: l.end_time,
  course_type_id: l.course_type_id,
  course_type_name: l.course_type_name,
  studio_name: l.studio_name,
  participant_count: l.participant_count,
});

export function CorrectionRequestDrawer({
  document,
  onClose,
}: {
  document: MyBillingDocument;
  onClose: () => void;
}) {
  const options = useBillingCorrectionOptions(document.id);
  const request = useRequestBillingCorrection();
  const [step, setStep] = useState<Step>("menu");
  const [draft, setDraft] = useState<DraftPoint[]>([]);
  const [message, setMessage] = useState("");

  const o = options.data;
  const docLine = `${kindLabel(document.kind)} ${document.number ?? fill(t.creditNotes.version, { version: document.version })} · ${[
    document.company_name,
    formatMonth(document.month.slice(0, 7)),
  ]
    .filter(Boolean)
    .join(" · ")}`;

  function add(points: DraftPoint[]) {
    setDraft((d) => [...d, ...points].slice(0, 30));
    setStep("menu");
  }

  async function onSend() {
    try {
      await request.mutateAsync({ documentId: document.id, body: message, items: draft.map((d) => d.input) });
      onClose();
    } catch {
      // Fehler unten.
    }
  }

  const errorText = request.isError ? T.errors[correctionErrorCode(request.error)] : null;
  const n = draft.length;
  const canSend = n > 0 || message.trim() !== "";

  if (step !== "menu" && o) {
    const back = () => setStep("menu");
    const props = { options: o, onBack: back, onAdd: add };
    switch (step) {
      case "missing_session":
        return <MissingStep {...props} onClose={onClose} />;
      case "extra_session":
        return <ExtraStep {...props} onClose={onClose} />;
      case "session_change":
        return <ChangeStep {...props} onClose={onClose} />;
      case "contract_type":
        return <ContractTypeStep {...props} onClose={onClose} />;
      case "contract_rate":
        return <ContractRateStep {...props} onClose={onClose} />;
      default:
        return <OtherStep {...props} onClose={onClose} />;
    }
  }

  const cases = CORRECTION_KINDS.filter(
    (k) => (k !== "contract_type" && k !== "contract_rate") || !!o?.contract,
  ).filter((k) => k !== "contract_rate" || o?.contract?.rate_model !== "fixed");

  return (
    <Drawer
      open
      onClose={onClose}
      title={R.title}
      description={R.description}
      className="md:max-w-lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button
            className="gap-1.5"
            disabled={!canSend || request.isPending}
            disabledReason={!canSend ? R.sendEmpty : null}
            onClick={onSend}
            data-testid="send-correction"
          >
            <Send className="size-4" />
            {n === 0 ? R.send : n === 1 ? R.sendOne : fill(R.sendMany, { count: n })}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-muted-foreground">{docLine}</p>
        <div>
          <SectionLabel>{R.whatsWrong}</SectionLabel>
          {options.isLoading ? (
            <p className="text-sm text-muted-foreground">{R.loading}</p>
          ) : options.isError ? (
            <p className="text-sm text-destructive">{T.errors.generic}</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {cases.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStep(k)}
                  data-testid={`correction-case-${k}`}
                  className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2.5 gap-y-0.5 rounded-lg border border-border bg-card px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-accent/40"
                >
                  <KindIcon kind={k} size="md" className="row-span-2" />
                  <span className="text-sm font-semibold">{T.kinds[k]}</span>
                  <span className="text-xs leading-snug text-muted-foreground">
                    {k === "contract_type"
                      ? fill(R.caseHints.contract_type, { type: employmentLabel(o?.contract?.employment_type) })
                      : R.caseHints[k]}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {n > 0 && (
          <div>
            <SectionLabel>{fill(R.yourPoints, { count: n })}</SectionLabel>
            <div className="flex flex-col gap-1.5" data-testid="correction-draft">
              {draft.map((d, i) => (
                <PointCard
                  key={i}
                  kind={d.input.kind}
                  text={d.text}
                  note={d.note}
                  onRemove={() => setDraft((all) => all.filter((_, j) => j !== i))}
                />
              ))}
            </div>
          </div>
        )}

        <div>
          <SectionLabel htmlFor="correction-message">
            {R.message}
            <Optional />
          </SectionLabel>
          <textarea
            id="correction-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={R.messagePlaceholder}
            rows={3}
            maxLength={2000}
            className={fieldClass}
          />
        </div>
        {errorText && <p className="text-sm text-destructive">{errorText}</p>}
      </div>
    </Drawer>
  );
}

// ─────────────────────────────────────────────────────────────────
// Unterschritte
// ─────────────────────────────────────────────────────────────────

interface StepProps {
  options: CorrectionOptions;
  onBack: () => void;
  onAdd: (points: DraftPoint[]) => void;
  onClose: () => void;
}

function StepDrawer({
  kind,
  description,
  onBack,
  onClose,
  addDisabledReason,
  onAdd,
  children,
}: {
  kind: CorrectionKind;
  description: string;
  onBack: () => void;
  onClose: () => void;
  addDisabledReason: string | null;
  onAdd: () => void;
  children: React.ReactNode;
}) {
  return (
    <Drawer
      open
      onClose={onClose}
      title={T.kinds[kind]}
      description={description}
      className="md:max-w-lg"
      footer={
        <div className="flex justify-end">
          <Button
            disabled={!!addDisabledReason}
            disabledReason={addDisabledReason}
            onClick={onAdd}
            data-testid="add-correction-point"
          >
            {R.add}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[13px] font-semibold text-primary hover:bg-accent"
        >
          <ChevronLeft className="size-4" />
          {R.back}
        </button>
        {children}
      </div>
    </Drawer>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-muted px-3 py-2 text-[13px] leading-snug text-foreground/85">{children}</p>;
}

function NoteInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <SectionLabel htmlFor="correction-note">
        {R.note}
        <Optional />
      </SectionLabel>
      <Input
        id="correction-note"
        value={value}
        maxLength={1000}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

const cleanNote = (v: string) => v.trim() || null;

// ── Kurs fehlt ────────────────────────────────────────────────────

function MissingStep({ options: o, onBack, onAdd, onClose }: StepProps) {
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | "other" | null>(null);
  const [studioId, setStudioId] = useState<string | null>(o.studios.length === 1 ? o.studios[0].id : null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");

  const monthStart = o.month.slice(0, 10);
  const monthEnd = shiftMonth(monthStart.slice(0, 7), 1);
  const today = todayISO();
  const days = useMemo(() => {
    const out: string[] = [];
    const d = new Date(Number(monthStart.slice(0, 4)), Number(monthStart.slice(5, 7)) - 1, 1);
    while (true) {
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (iso >= monthEnd) break;
      out.push(iso);
      d.setDate(d.getDate() + 1);
    }
    return out;
  }, [monthStart, monthEnd]);
  const slotDays = useMemo(() => new Set(o.slots.map((s) => s.date)), [o.slots]);
  const daySlots = o.slots.filter((s) => s.date === day);
  const lead = days.length ? getIsoWeekday(days[0]) - 1 : 0;
  const types = o.course_types.filter((ct) => !studioId || ct.studio_ids.length === 0 || ct.studio_ids.includes(studioId));
  const studio = o.studios.find((s) => s.id === studioId);
  const type = o.course_types.find((ct) => ct.id === typeId);

  const reason = !day
    ? R.missing.pickDay
    : slot == null
      ? R.missing.pickCourse
      : slot === "other" && (!studioId || !typeId || !start || !end || end <= start)
        ? R.missing.pickTypeAndTime
        : null;

  function onAddPoint() {
    if (!day || slot == null) return;
    if (slot === "other") {
      onAdd([
        {
          input: {
            kind: "missing_session",
            date: day,
            studio_id: studioId,
            course_type_id: typeId,
            start_time: start,
            end_time: end,
            note: cleanNote(note),
          },
          text: courseText({ date: day, start_time: start, end_time: end, course_type_name: type?.name, studio_name: studio?.name }),
          note: cleanNote(note),
        },
      ]);
      return;
    }
    const s = o.slots.find((x) => x.slot_id === slot && x.date === day);
    if (!s) return;
    onAdd([
      {
        input: { kind: "missing_session", date: day, slot_id: s.slot_id, note: cleanNote(note) },
        text: courseText({ date: day, start_time: s.start_time, end_time: s.end_time, course_type_name: s.course_type_name, studio_name: s.studio_name }),
        note: cleanNote(note),
      },
    ]);
  }

  const studioOptions: ChoiceOption<string>[] = o.studios.map((s) => ({ value: s.id, label: s.name }));
  const typeOptions: ChoiceOption<string>[] = types.map((ct) => ({ value: ct.id, label: ct.name }));

  return (
    <StepDrawer
      kind="missing_session"
      description={R.missing.description}
      onBack={onBack}
      onClose={onClose}
      addDisabledReason={reason}
      onAdd={onAddPoint}
    >
      <div>
        <SectionLabel>{fill(R.missing.whichDay, { month: formatMonth(monthStart.slice(0, 7)) })}</SectionLabel>
        <div className="grid grid-cols-7 gap-1 text-center" data-testid="correction-days">
          {([1, 2, 3, 4, 5, 6, 7] as const).map((wd) => (
            <span key={wd} className="pb-1 text-[11px] font-semibold text-muted-foreground">
              {t.plans.weekdaysShort[wd]}
            </span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={`lead-${i}`} />
          ))}
          {days.map((iso) => {
            const future = iso > today;
            const selected = day === iso;
            return (
              <button
                key={iso}
                type="button"
                disabled={future}
                aria-pressed={selected}
                aria-label={dayLabel(iso)}
                data-day={iso}
                onClick={() => {
                  setDay(iso);
                  setSlot(null);
                }}
                className={cn(
                  "relative h-9 rounded-md text-[13px] font-semibold tabular-nums transition-colors disabled:opacity-35",
                  selected ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {Number(iso.slice(8, 10))}
                {slotDays.has(iso) && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full",
                      selected ? "bg-primary-foreground" : "bg-primary",
                    )}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {day && (
        <div>
          <SectionLabel>{fill(R.missing.whichCourse, { day: dayLabel(day) })}</SectionLabel>
          <div className="flex flex-col gap-1.5" data-testid="correction-slots">
            {daySlots.length === 0 && <p className="text-[13px] text-muted-foreground">{R.missing.noSlots}</p>}
            {daySlots.map((s) => (
              <PickRow
                key={s.slot_id}
                selected={slot === s.slot_id}
                onClick={() => setSlot(s.slot_id)}
                title={[s.course_type_name, o.studios.length > 1 ? s.studio_name : null].filter(Boolean).join(" · ")}
                meta={[
                  `${s.start_time}–${s.end_time}`,
                  s.mine
                    ? R.missing.yourCourse
                    : s.scheduled_trainer_name
                      ? fill(R.missing.substituteFor, { name: s.scheduled_trainer_name })
                      : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))}
            <PickRow
              selected={slot === "other"}
              onClick={() => setSlot("other")}
              title={R.missing.otherCourse}
              meta={R.missing.otherCourseHint}
              testId="correction-slot-other"
            />
          </div>
        </div>
      )}

      {slot === "other" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {o.studios.length > 1 && (
            <div className="sm:col-span-2">
              <SectionLabel>{R.missing.studio}</SectionLabel>
              {o.studios.length <= 3 ? (
                <ChoicePills
                  label={R.missing.studio}
                  options={studioOptions}
                  value={studioId}
                  onChange={(v) => {
                    setStudioId(v);
                    setTypeId(null);
                  }}
                />
              ) : (
                <SelectPill
                  testId="correction-studio"
                  title={R.missing.studio}
                  placeholder={R.missing.studioPick}
                  options={studioOptions}
                  value={studioId}
                  onChange={(v) => {
                    setStudioId(v);
                    setTypeId(null);
                  }}
                />
              )}
            </div>
          )}
          <div className="sm:col-span-2">
            <SectionLabel>{R.missing.courseType}</SectionLabel>
            <SelectPill
              testId="correction-course-type"
              title={R.missing.courseType}
              placeholder={R.missing.courseTypePick}
              options={typeOptions}
              value={typeId}
              onChange={(v) => {
                setTypeId(v);
                const ct = o.course_types.find((x) => x.id === v);
                if (start && ct?.duration) setEnd(addMinutesToTime(start, ct.duration));
              }}
            />
          </div>
          <div>
            <SectionLabel htmlFor="correction-start">{T.fields.start_time}</SectionLabel>
            <TimeInput
              id="correction-start"
              value={start}
              onChange={(v) => {
                setStart(v);
                if (v && type?.duration && (!end || end <= v)) setEnd(addMinutesToTime(v, type.duration));
              }}
            />
          </div>
          <div>
            <SectionLabel htmlFor="correction-end">{T.fields.end_time}</SectionLabel>
            <TimeInput id="correction-end" value={end} onChange={setEnd} />
          </div>
        </div>
      )}

      {slot != null && <NoteInput value={note} onChange={setNote} placeholder={R.missing.notePlaceholder} />}
    </StepDrawer>
  );
}

// ── Kurs zu viel ──────────────────────────────────────────────────

function CourseLines({
  lines,
  selected,
  onToggle,
}: {
  lines: CorrectionOptionLine[];
  selected: (id: string) => boolean;
  onToggle: (id: string) => void;
}) {
  if (lines.length === 0) return <p className="text-[13px] text-muted-foreground">{R.noCourses}</p>;
  return (
    <div className="flex flex-col gap-1.5" data-testid="correction-lines">
      {lines.map((l) => (
        <PickRow
          key={l.session_id}
          selected={selected(l.session_id)}
          onClick={() => onToggle(l.session_id)}
          title={`${dayLabel(l.date)} · ${l.start_time}–${l.end_time}`}
          meta={[l.course_type_name, l.studio_name, l.fee != null ? formatEuro(l.fee) : null].filter(Boolean).join(" · ")}
        />
      ))}
    </div>
  );
}

const UNKNOWN = "__unknown__";

function ExtraStep({ options: o, onBack, onAdd, onClose }: StepProps) {
  const lines = o.lines.filter((l) => l.exists);
  const [sel, setSel] = useState<string[]>([]);
  const [reason, setReason] = useState<ExtraReason | null>(null);
  const [by, setBy] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const disabled =
    sel.length === 0 || !reason || (reason === "substituted" && !by) ? R.extra.pick : null;

  function onAddPoints() {
    if (!reason) return;
    const colleague = o.colleagues.find((c) => c.id === by);
    onAdd(
      lines
        .filter((l) => sel.includes(l.session_id))
        .map((l) => ({
          input: {
            kind: "extra_session" as const,
            session_id: l.session_id,
            reason,
            substituted_by: reason === "substituted" && colleague ? colleague.id : null,
            note: cleanNote(note),
          },
          text: [
            courseText(lineValues(l), false),
            reasonText({ reason, substituted_by_name: colleague?.name ?? null }),
          ].join(" · "),
          note: cleanNote(note),
        })),
    );
  }

  const reasonOptions: ChoiceOption<ExtraReason>[] = (["cancelled", "substituted", "duplicate"] as const).map((r) => ({
    value: r,
    label: T.reasons[r],
  }));
  const whoOptions: ChoiceOption<string>[] = [
    ...o.colleagues.map((c) => ({ value: c.id, label: c.name })),
    { value: UNKNOWN, label: R.extra.whoUnknown },
  ];

  return (
    <StepDrawer
      kind="extra_session"
      description={R.extra.description}
      onBack={onBack}
      onClose={onClose}
      addDisabledReason={disabled}
      onAdd={onAddPoints}
    >
      <div>
        <SectionLabel>{R.extra.whichCourses}</SectionLabel>
        <CourseLines
          lines={lines}
          selected={(id) => sel.includes(id)}
          onToggle={(id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))}
        />
      </div>
      {sel.length > 0 && (
        <>
          <div>
            <SectionLabel>{R.extra.why}</SectionLabel>
            <ChoicePills label={R.extra.why} options={reasonOptions} value={reason} onChange={setReason} />
          </div>
          {reason === "substituted" && (
            <div>
              <SectionLabel>{R.extra.who}</SectionLabel>
              <SelectPill
                testId="correction-substitute"
                title={R.extra.who}
                placeholder={R.extra.whoPick}
                options={whoOptions}
                value={by}
                onChange={setBy}
              />
            </div>
          )}
          <NoteInput value={note} onChange={setNote} />
        </>
      )}
    </StepDrawer>
  );
}

// ── Kurs falsch erfasst ───────────────────────────────────────────

function ChangeStep({ options: o, onBack, onAdd, onClose }: StepProps) {
  const lines = o.lines.filter((l) => l.exists);
  const [id, setId] = useState<string | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [typeId, setTypeId] = useState<string | null>(null);
  const [pc, setPc] = useState("");
  const [note, setNote] = useState("");
  const line = lines.find((l) => l.session_id === id) ?? null;
  const showPc = o.participants_mode !== "off";

  function pick(sessionId: string) {
    const l = lines.find((x) => x.session_id === sessionId);
    setId(sessionId);
    setStart(l?.start_time ?? "");
    setEnd(l?.end_time ?? "");
    setTypeId(l?.course_type_id ?? null);
    setPc(l?.participant_count != null ? String(l.participant_count) : "");
  }

  const input = useMemo(() => {
    if (!line) return null;
    const out: Extract<CorrectionItemInput, { kind: "session_change" }> = { kind: "session_change", session_id: line.session_id };
    if (start && start !== line.start_time) out.start_time = start;
    if (end && end !== line.end_time) out.end_time = end;
    if (typeId && typeId !== line.course_type_id) out.course_type_id = typeId;
    const pcNum = pc.trim() === "" ? null : Number(pc);
    if (showPc && pcNum !== line.participant_count && (pcNum == null || Number.isInteger(pcNum)))
      out.participant_count = pcNum;
    return out;
  }, [line, start, end, typeId, pc, showPc]);
  const changedCount = input ? Object.keys(input).length - 2 : 0;
  const invalidTime = !!start && !!end && end <= start;
  const disabled = !line || changedCount === 0 ? R.change.pick : invalidTime ? T.errors.invalid_time_range : null;

  const studioId = line?.studio_id ?? null;
  const typeOptions: ChoiceOption<string>[] = o.course_types
    .filter((ct) => !studioId || ct.studio_ids.length === 0 || ct.studio_ids.includes(studioId) || ct.id === line?.course_type_id)
    .map((ct) => ({ value: ct.id, label: ct.name }));

  function onAddPoint() {
    if (!line || !input) return;
    const typeName = o.course_types.find((ct) => ct.id === input.course_type_id)?.name;
    const before = lineValues(line);
    const changes = sessionChanges(before, {
      ...(input.start_time ? { start_time: input.start_time } : {}),
      ...(input.end_time ? { end_time: input.end_time } : {}),
      ...(input.course_type_id ? { course_type_id: input.course_type_id, course_type_name: typeName } : {}),
      ...("participant_count" in input ? { participant_count: input.participant_count } : {}),
    });
    onAdd([
      {
        input: { ...input, note: cleanNote(note) },
        text: [dayLabel(line.date), line.course_type_name, changes.map((c) => `${c.label} ${c.from} → ${c.to}`).join(", ")]
          .filter(Boolean)
          .join(" · "),
        note: cleanNote(note),
      },
    ]);
  }

  return (
    <StepDrawer
      kind="session_change"
      description={R.change.description}
      onBack={onBack}
      onClose={onClose}
      addDisabledReason={disabled}
      onAdd={onAddPoint}
    >
      <div>
        <SectionLabel>{R.change.whichCourse}</SectionLabel>
        <CourseLines lines={lines} selected={(x) => x === id} onToggle={pick} />
      </div>
      {line && (
        <>
          <div>
            <SectionLabel>{R.change.whatsRight}</SectionLabel>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="correction-start" className="mb-1 block text-xs text-muted-foreground">
                  {T.fields.start_time}
                </Label>
                <TimeInput id="correction-start" value={start} onChange={setStart} />
              </div>
              <div>
                <Label htmlFor="correction-end" className="mb-1 block text-xs text-muted-foreground">
                  {T.fields.end_time}
                </Label>
                <TimeInput id="correction-end" value={end} onChange={setEnd} />
              </div>
              <div className={cn(!showPc && "col-span-2")}>
                <span className="mb-1 block text-xs text-muted-foreground">{T.fields.course_type}</span>
                <SelectPill
                  title={T.fields.course_type}
                  placeholder={R.missing.courseTypePick}
                  options={typeOptions}
                  value={typeId}
                  onChange={setTypeId}
                />
              </div>
              {showPc && (
                <div>
                  <Label htmlFor="correction-pc" className="mb-1 block text-xs text-muted-foreground">
                    {T.fields.participant_count}
                  </Label>
                  <Input
                    id="correction-pc"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={999}
                    value={pc}
                    onChange={(e) => setPc(e.target.value)}
                  />
                </div>
              )}
            </div>
          </div>
          <NoteInput value={note} onChange={setNote} />
        </>
      )}
    </StepDrawer>
  );
}

// ── Vertragsart / Vergütung ───────────────────────────────────────

function useSinceOptions(o: CorrectionOptions) {
  const month = o.month.slice(0, 7);
  const next = shiftMonth(month, 1);
  const options: ChoiceOption<string>[] = [
    { value: "always", label: T.sinceAlways },
    { value: `${month}-01`, label: fill(T.sinceMonth, { month: formatMonth(month) }) },
    { value: next, label: fill(T.sinceMonth, { month: formatMonth(next.slice(0, 7)) }) },
  ];
  return options;
}

function ContractTypeStep({ options: o, onBack, onAdd, onClose }: StepProps) {
  const current = o.contract?.employment_type ?? null;
  const [to, setTo] = useState<EmploymentType | null>(null);
  const [since, setSince] = useState("always");
  const [note, setNote] = useState("");
  const sinceOptions = useSinceOptions(o);
  const typeOptions: ChoiceOption<EmploymentType>[] = (["freelancer", "minijob", "festangestellt"] as const)
    .filter((x) => x !== current)
    .map((x) => ({ value: x, label: T.employmentTypes[x] }));

  return (
    <StepDrawer
      kind="contract_type"
      description={R.contractType.description}
      onBack={onBack}
      onClose={onClose}
      addDisabledReason={to ? null : R.contractType.pick}
      onAdd={() => {
        if (!to) return;
        const validFrom = since === "always" ? null : since;
        onAdd([
          {
            input: { kind: "contract_type", employment_type: to, valid_from: validFrom, note: cleanNote(note) },
            text: `${employmentLabel(current)} → ${employmentLabel(to)} · ${sinceOptions.find((s) => s.value === since)?.label}`,
            note: cleanNote(note),
          },
        ]);
      }}
    >
      <Note>{fill(R.contractType.current, { type: employmentLabel(current) })}</Note>
      <div>
        <SectionLabel>{R.contractType.whatsRight}</SectionLabel>
        <ChoicePills label={R.contractType.whatsRight} options={typeOptions} value={to} onChange={setTo} />
      </div>
      {to && (
        <>
          <div>
            <SectionLabel>{R.contractType.since}</SectionLabel>
            <ChoicePills label={R.contractType.since} options={sinceOptions} value={since} onChange={setSince} />
          </div>
          <NoteInput value={note} onChange={setNote} placeholder={R.contractType.notePlaceholder} />
          <Note>{to === "freelancer" ? R.contractType.freelancerHint : R.contractType.employeeHint}</Note>
        </>
      )}
    </StepDrawer>
  );
}

function ContractRateStep({ options: o, onBack, onAdd, onClose }: StepProps) {
  const c = o.contract;
  const currentRate = c?.rate_amount ?? null;
  const [rate, setRate] = useState(currentRate != null ? String(currentRate) : "");
  const [since, setSince] = useState("always");
  const [note, setNote] = useState("");
  const sinceOptions = useSinceOptions(o);
  const value = rate.trim() === "" ? null : Number(rate.replace(",", "."));
  const valid = value != null && Number.isFinite(value) && value >= 0 && value <= 100000 && value !== currentRate;

  return (
    <StepDrawer
      kind="contract_rate"
      description={R.contractRate.description}
      onBack={onBack}
      onClose={onClose}
      addDisabledReason={valid ? null : R.contractRate.pick}
      onAdd={() => {
        if (!valid || value == null) return;
        const validFrom = since === "always" ? null : since;
        onAdd([
          {
            input: { kind: "contract_rate", rate_amount: value, valid_from: validFrom, note: cleanNote(note) },
            text: `${currentRate != null ? formatEuro(currentRate) : "–"} → ${formatEuro(value)} ${rateModelLabel(c?.rate_model)} · ${
              sinceOptions.find((s) => s.value === since)?.label
            }`,
            note: cleanNote(note),
          },
        ]);
      }}
    >
      <div>
        <SectionLabel>{R.contractRate.current}</SectionLabel>
        <div
          className={cn(
            "grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-3 rounded-lg border px-3 py-2",
            valid ? "border-primary/50 bg-accent/40" : "border-border",
          )}
        >
          <span className="text-[13px]">
            <span className="block font-semibold">{rateModelLabel(c?.rate_model)}</span>
            <span className="text-xs text-muted-foreground">
              {fill(R.contractRate.currentLine, {
                model: rateModelLabel(c?.rate_model),
                amount: currentRate != null ? formatEuro(currentRate) : "–",
              })}
            </span>
          </span>
          <Input
            type="number"
            inputMode="decimal"
            step="0.5"
            min={0}
            aria-label={R.contractRate.rightLabel}
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            data-testid="correction-rate"
          />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{R.contractRate.rightHint}</p>
      </div>
      <div>
        <SectionLabel>{R.contractRate.since}</SectionLabel>
        <ChoicePills label={R.contractRate.since} options={sinceOptions} value={since} onChange={setSince} />
      </div>
      <NoteInput value={note} onChange={setNote} placeholder={R.contractRate.notePlaceholder} />
    </StepDrawer>
  );
}

// ── Etwas anderes ─────────────────────────────────────────────────

function OtherStep({ onBack, onAdd, onClose }: StepProps) {
  const [text, setText] = useState("");
  return (
    <StepDrawer
      kind="other"
      description={R.other.description}
      onBack={onBack}
      onClose={onClose}
      addDisabledReason={text.trim() ? null : R.other.pick}
      onAdd={() =>
        onAdd([{ input: { kind: "other", note: text.trim() }, text: text.trim(), note: text.trim() }])
      }
    >
      <Note>{R.other.profileHint}</Note>
      <div>
        <SectionLabel htmlFor="correction-other">{R.other.label}</SectionLabel>
        <textarea
          id="correction-other"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={5}
          maxLength={1000}
          className={fieldClass}
        />
      </div>
    </StepDrawer>
  );
}
