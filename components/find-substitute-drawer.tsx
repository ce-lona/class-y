"use client";

import { useState } from "react";
import { Check, Copy, Repeat } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useOpenSubAudiencePreview,
  useOpenSubLink,
  useOpenSubstitution,
  useRequestSubstitution,
} from "@/hooks/useSubstitutions";
import { useNotificationDeliveryLive } from "@/hooks/useNotifications";
import {
  openSubAudienceRecipients,
  substitutionErrorCode,
  type OpenSubAudience,
} from "@/lib/substitutions";
import { fillTemplate, formatDateDE, formatShortDayMonth, formatTimeShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/** Termin aus dem Kursplan, für den die Studio-Verwaltung eine Vertretung sucht. */
export interface FindSubstituteTarget {
  slotId: string;
  date: string;
  startTime: string;
  endTime: string;
  courseName: string;
  studioName: string;
  /** Eingeteilte Person, die vertreten werden soll. */
  trainerId: string;
  trainerName: string;
}

const AUDIENCES: OpenSubAudience[] = ["filter", "selected", "studio", "none"];

/**
 * „Vertretung finden“ für Firmen-Admins und Kurskoordination (Plan
 * design/prototypes/benachrichtigungen-PLAN.md, Abschnitt 2; Prototyp benachrichtigungen.html, a3).
 * „An alle ausschreiben“ mit Empfänger-Auswahl (Zahlen je Option und Kanäle aus
 * preview_open_sub_audience) oder „Bestimmte Person fragen“. Danach „Link kopieren“ (Kurzlink /v/<code>).
 */
export function FindSubstituteDrawer({ target, onClose }: { target: FindSubstituteTarget | null; onClose: () => void }) {
  return (
    <Drawer
      open={!!target}
      onClose={onClose}
      title={t.notify.findSub.title}
      description={
        target
          ? `${target.courseName} · ${formatDateDE(target.date)}, ${formatTimeShort(target.startTime)} – ${formatTimeShort(target.endTime)} · ${target.studioName} · ${fillTemplate(t.notify.findSub.scheduled, { name: target.trainerName })}`
          : undefined
      }
    >
      {/* key: neuer Termin → frischer Zustand */}
      {target && <FindSubstituteForm key={`${target.slotId}-${target.date}-${target.trainerId}`} target={target} onClose={onClose} />}
    </Drawer>
  );
}

function FindSubstituteForm({ target, onClose }: { target: FindSubstituteTarget; onClose: () => void }) {
  const F = t.notify.findSub;
  const [mode, setMode] = useState<"open" | "person">("open");
  const [audience, setAudience] = useState<OpenSubAudience>("filter");
  const [selected, setSelected] = useState<string[]>([]);
  const [personId, setPersonId] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ kind: "open"; id: string } | { kind: "request" } | null>(null);

  const preview = useOpenSubAudiencePreview({
    slotId: target.slotId,
    date: target.date,
    originalTrainerId: target.trainerId,
  });
  const deliveryLive = useNotificationDeliveryLive();
  const openSub = useOpenSubstitution();
  const requestSub = useRequestSubstitution();

  const candidates = preview.data ?? [];
  const trainers = candidates.filter((c) => c.is_trainer);
  const recipients = openSubAudienceRecipients(candidates, audience, selected);
  const pushCount = recipients.filter((c) => c.push).length;
  const mailCount = recipients.filter((c) => c.mail).length;
  const label: Record<OpenSubAudience, { title: string; hint: string }> = {
    filter: { title: F.audienceFilter, hint: F.audienceFilterHint },
    selected: { title: F.audienceSelected, hint: F.audienceSelectedHint },
    studio: { title: F.audienceStudio, hint: F.audienceStudioHint },
    none: { title: F.audienceNone, hint: F.audienceNoneHint },
  };
  const effectivePerson = personId || trainers[0]?.user_id || "";
  const busy = openSub.isPending || requestSub.isPending;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (mode === "open") {
        const id = (await openSub.mutateAsync({
          slotId: target.slotId,
          date: target.date,
          notes,
          originalTrainerId: target.trainerId,
          audience,
          recipientIds: selected,
        })) as string;
        setDone({ kind: "open", id });
      } else {
        await requestSub.mutateAsync({
          slotId: target.slotId,
          date: target.date,
          substituteTrainerId: effectivePerson,
          notes,
          originalTrainerId: target.trainerId,
        });
        setDone({ kind: "request" });
      }
    } catch (err) {
      console.error(err);
      setError(substitutionErrorCode(err).includes("substitution_already_exists") ? F.errorExists : F.error);
    }
  }

  if (done) {
    return (
      <div className="space-y-5" data-testid="find-sub-done">
        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-accent/50 p-3">
          <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <p className="font-bold">{done.kind === "open" ? F.doneOpen : F.doneRequest}</p>
            {done.kind === "open" && <p className="text-[13px] text-muted-foreground">{F.doneOpenHint}</p>}
          </div>
        </div>
        {done.kind === "open" && <ShareOpenSub assignmentId={done.id} target={target} />}
        <Button type="button" variant="outline" onClick={onClose} className="w-full">
          {F.done}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5" data-testid="find-sub-form">
      <div role="radiogroup" aria-label={F.title} className="inline-flex rounded-lg border border-border p-0.5 text-sm font-semibold">
        {(["open", "person"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            className={cn(
              "rounded-md px-3 py-1.5",
              mode === m ? "bg-accent text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m === "open" ? F.modeOpen : F.modePerson}
          </button>
        ))}
      </div>

      {mode === "open" ? (
        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-muted-foreground">{F.audienceTitle}</h3>
          <div role="radiogroup" aria-label={F.audienceTitle} className="space-y-2" data-testid="find-sub-audience">
            {AUDIENCES.map((a) => {
              const count = a === "none" ? null : openSubAudienceRecipients(candidates, a, selected).length;
              const active = audience === a;
              return (
                <div
                  key={a}
                  className={cn(
                    "rounded-[10px] border",
                    active ? "border-primary bg-accent ring-1 ring-primary ring-inset" : "border-border bg-card",
                  )}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setAudience(a)}
                    className="flex w-full items-start gap-3 px-3 py-2.5 text-left"
                    data-testid={`find-sub-audience-${a}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{label[a].title}</span>
                      <span className="block text-[13px] text-muted-foreground">{label[a].hint}</span>
                    </span>
                    {count !== null && (
                      <span
                        className="rounded-md bg-link-500/12 px-2 text-[12.5px] font-bold text-link-600 tabular-nums dark:text-link-400"
                        data-testid={`find-sub-count-${a}`}
                      >
                        {preview.isLoading ? "…" : count}
                      </span>
                    )}
                  </button>
                  {a === "selected" && active && (
                    <div className="border-t border-border/60 px-3 py-2">
                      {trainers.length === 0 ? (
                        <p className="text-[13px] text-muted-foreground">{F.noTrainers}</p>
                      ) : (
                        <ul className="max-h-56 space-y-1 overflow-y-auto" data-testid="find-sub-people">
                          {trainers.map((c) => (
                            <li key={c.user_id}>
                              <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-muted/50">
                                <input
                                  type="checkbox"
                                  className="size-4 accent-primary"
                                  checked={selected.includes(c.user_id)}
                                  onChange={(e) =>
                                    setSelected((prev) =>
                                      e.target.checked ? [...prev, c.user_id] : prev.filter((id) => id !== c.user_id),
                                    )
                                  }
                                />
                                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                                {c.filter_match && (
                                  <span className="text-[12px] text-muted-foreground">{F.matchesFilter}</span>
                                )}
                              </label>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {audience !== "none" && (
            <p className="text-[13px]" data-testid="find-sub-channels">
              <span className="font-semibold">{fillTemplate(F.channels, { push: pushCount, mail: mailCount })}</span>
              <span className="text-muted-foreground"> · {F.channelsHint}</span>
            </p>
          )}
          {deliveryLive.data === false && audience !== "none" && (
            <p className="text-[13px] text-muted-foreground" data-testid="find-sub-delivery-off">
              {F.deliveryOff}
            </p>
          )}
        </section>
      ) : (
        <section className="space-y-1.5">
          <Label htmlFor="find-sub-person">{F.pickPerson}</Label>
          {trainers.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">{F.noTrainers}</p>
          ) : (
            <select
              id="find-sub-person"
              value={effectivePerson}
              onChange={(e) => setPersonId(e.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
            >
              {trainers.map((c) => (
                <option key={c.user_id} value={c.user_id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </section>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="find-sub-notes">{F.notes}</Label>
        <Input id="find-sub-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex items-center gap-2 border-t border-border pt-4">
        <Button
          type="submit"
          className="flex-1 gap-1.5"
          disabled={
            busy ||
            (mode === "open" && audience === "selected" && selected.length === 0) ||
            (mode === "person" && !effectivePerson)
          }
          disabledReason={
            mode === "open" && audience === "selected" && selected.length === 0
              ? F.pickAtLeastOne
              : mode === "person" && !effectivePerson
                ? F.noTrainers
                : null
          }
          data-testid="find-sub-submit"
        >
          <Repeat className="size-4" />
          {mode === "open" ? F.submit : F.sendRequest}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          {t.common.cancel}
        </Button>
      </div>
    </form>
  );
}

/** „Teilen“: Text mit Kurzlink kopieren (WhatsApp erst, wenn die Firma es verbunden hat). */
export function ShareOpenSub({
  assignmentId,
  target,
}: {
  assignmentId: string;
  target: { courseName: string; date: string; startTime: string; studioName: string };
}) {
  const F = t.notify.findSub;
  const link = useOpenSubLink();
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");

  async function copy() {
    setState("idle");
    try {
      const code = await link.mutateAsync(assignmentId);
      const url = `${window.location.origin}/v/${code}`;
      const text = fillTemplate(F.shareText, {
        course: target.courseName,
        when: `${formatShortDayMonth(target.date)}, ${formatTimeShort(target.startTime)}`,
        studio: target.studioName,
        url,
      });
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch (err) {
      console.error(err);
      setState("error");
    }
  }

  return (
    <section className="space-y-2" data-testid="find-sub-share">
      <h3 className="text-[13px] font-semibold text-muted-foreground">{F.shareTitle}</h3>
      <p className="text-[13px] text-muted-foreground">{F.shareHint}</p>
      <Button type="button" variant="outline" className="gap-1.5" onClick={copy} disabled={link.isPending} data-testid="find-sub-copy">
        {state === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
        {state === "copied" ? F.copied : F.copyLink}
      </Button>
      {state === "error" && <p className="text-sm text-destructive">{F.copyError}</p>}
    </section>
  );
}
