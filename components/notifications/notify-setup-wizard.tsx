"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BellRing, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Chip,
  FormatChips,
  SlotPicker,
  StudioChips,
  TimeRowsEditor,
  filterSummary,
  hasPreset,
  presetLabel,
  togglePreset,
  type PRESETS,
} from "@/components/notifications/open-sub-filter-parts";
import { noticesSkipped, rememberLater, remindedLater } from "@/components/referral/referral-notice";
import { REFERRAL_NOTICE_ACTIVE, REFERRAL_NOTICE_KEY } from "@/constants/referral";
import { useAuthStore } from "@/store/authStore";
import { useNotifySetupStore } from "@/store/notifySetupStore";
import { useTourStore } from "@/store/tourStore";
import { useMyProfile } from "@/hooks/useProfile";
import { useMarkNoticeSeen } from "@/hooks/useNotices";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useTrainerStudioSlots } from "@/hooks/useCourseSessions";
import {
  useMyNotificationSettings,
  useNotificationDeliveryLive,
  useOpenSubFilterOptions,
  useSaveMyNotificationSettings,
  useSaveMyOpenSubFilter,
} from "@/hooks/useNotifications";
import { EMPTY_FILTER, type OpenSubFilter, type TimeRow } from "@/lib/notifications";
import { getDeviceSubscription, isPushSupported, subscribeDevice } from "@/lib/push";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/** Schlüssel in profiles.notices_seen: je „Später einrichten“ einer, nach dem dritten nicht mehr fragen. */
export const NOTIFY_SETUP_LATER_KEYS = ["notify-setup-later-1", "notify-setup-later-2", "notify-setup-later-3"];
const SESSION_KEY = "notify-setup";
/** E2E: Assistent automatisch starten, obwohl der Versand noch aus ist (nur für Tests). */
export const NOTIFY_SETUP_FORCE_STORAGE_KEY = "class-y:e2e-notify-setup-live";

function forcedLive(): boolean {
  try {
    return window.localStorage.getItem(NOTIFY_SETUP_FORCE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

type Mode = "can" | "cant" | "slots" | "all";
type Step = "start" | "channels" | "mode" | "details" | "where" | "done";

/** Schritte nach Modus: „Alles“ braucht keine Details, „Nur bestimmte Kurse“ keine Studios/Formate. */
function stepsFor(mode: Mode): Step[] {
  if (mode === "all") return ["channels", "mode", "where", "done"];
  if (mode === "slots") return ["channels", "mode", "details", "done"];
  return ["channels", "mode", "details", "where", "done"];
}

function Choice({
  on,
  type,
  title,
  hint,
  disabled,
  onClick,
  testId,
}: {
  on: boolean;
  type: "check" | "radio";
  title: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role={type === "radio" ? "radio" : "checkbox"}
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors",
        on ? "border-primary bg-accent/60" : "border-border bg-card hover:bg-muted/50",
        disabled && "cursor-not-allowed opacity-60"
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid size-[18px] flex-none place-items-center border",
          type === "radio" ? "rounded-full" : "rounded",
          on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card"
        )}
        aria-hidden="true"
      >
        {on && <Check className="size-3" strokeWidth={3} />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-bold">{title}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </button>
  );
}

/**
 * Einrichtungsassistent Benachrichtigungen (Trainer:innen). Startet einmal nach dem Login, nach
 * Willkommen, Rundgang und Empfehlungsbonus-Hinweis; „Später einrichten“ höchstens dreimal, danach
 * nur noch über Profil › „Einrichtung starten“. Prototyp benachrichtigungen.html, Ansicht T3.
 */
export function NotifySetupWizard({ quiet, onboardingPending }: { quiet: boolean; onboardingPending: boolean }) {
  const pathname = usePathname();
  const session = useAuthStore((s) => s.session);
  const tourRole = useTourStore((s) => s.role);
  const notify = useTourStore((s) => s.notify);
  const manualOpen = useNotifySetupStore((s) => s.open);
  const direct = useNotifySetupStore((s) => s.direct);
  const closeManual = useNotifySetupStore((s) => s.close);
  const { data: profile } = useMyProfile();
  const { showTrainerArea, showTrainerSection, viewingPerson, isLoading } = useWorkspace();
  const hasContract = showTrainerArea || showTrainerSection;
  const { data: settings } = useMyNotificationSettings(hasContract && !viewingPerson);
  // Solange Push/Mail aus sind, nicht von selbst fragen (sonst Push-Erlaubnis ohne Nutzen).
  const { data: deliveryLive } = useNotificationDeliveryLive(hasContract && !viewingPerson);
  const markSeen = useMarkNoticeSeen();
  const [laterThisSession, setLaterThisSession] = useState(false);
  const [autoDismissed, setAutoDismissed] = useState(false);

  const seen = profile?.notices_seen ?? [];
  const laterCount = NOTIFY_SETUP_LATER_KEYS.filter((k) => seen.includes(k)).length;
  const referralPending =
    REFERRAL_NOTICE_ACTIVE && showTrainerArea && !seen.includes(REFERRAL_NOTICE_KEY) && !remindedLater(REFERRAL_NOTICE_KEY);

  const autoOpen =
    !!session &&
    !quiet &&
    !onboardingPending &&
    !tourRole &&
    !isLoading &&
    hasContract &&
    !viewingPerson &&
    !!profile &&
    !!settings &&
    !settings.setup_done_at &&
    (deliveryLive === true || forcedLive()) &&
    laterCount < NOTIFY_SETUP_LATER_KEYS.length &&
    !referralPending &&
    !pathname?.startsWith("/empfehlungsbonus") &&
    !laterThisSession &&
    !autoDismissed &&
    !remindedLater(SESSION_KEY) &&
    !noticesSkipped();

  // Einmal automatisch geöffnet, bleibt der Assistent offen, bis er geschlossen wird (sonst
  // verschwände „Fertig“, sobald setup_done_at gespeichert ist).
  const [latched, setLatched] = useState(false);
  if (autoOpen && !latched) setLatched(true);

  const open = (manualOpen && !viewingPerson) || autoOpen || latched;
  if (!open) return null;

  function later() {
    setLatched(false);
    rememberLater(SESSION_KEY);
    setLaterThisSession(true);
    const key = NOTIFY_SETUP_LATER_KEYS[laterCount];
    if (key) markSeen.mutate(key);
    notify(laterCount + 1 >= NOTIFY_SETUP_LATER_KEYS.length ? t.notify.wizard.laterLastHint : t.notify.wizard.laterHint);
  }

  function close() {
    setLatched(false);
    if (manualOpen) closeManual();
    else {
      // ✕ oder Esc beim automatischen Start zählt wie „Später“, aber ohne Hinweis.
      rememberLater(SESSION_KEY);
      setAutoDismissed(true);
    }
  }

  function finished() {
    setLatched(false);
    closeManual();
    setAutoDismissed(true);
  }

  return <WizardDialog startAtSteps={manualOpen && direct} onLater={later} onClose={close} onFinished={finished} />;
}

function WizardDialog({
  startAtSteps,
  onLater,
  onClose,
  onFinished,
}: {
  startAtSteps: boolean;
  onLater: () => void;
  onClose: () => void;
  onFinished: () => void;
}) {
  const W = t.notify.wizard;
  const { companies } = useOpenSubFilterOptions(true);
  const { data: slots } = useTrainerStudioSlots();
  const { data: profile } = useMyProfile();
  const email = useAuthStore((s) => s.session?.user.email);
  const saveSettings = useSaveMyNotificationSettings();
  const saveFilter = useSaveMyOpenSubFilter();
  const [pushSupported] = useState(() => isPushSupported());

  const [step, setStep] = useState<Step>(startAtSteps ? "channels" : "start");
  const [push, setPush] = useState(pushSupported);
  const [mail, setMail] = useState(true);
  const [mode, setMode] = useState<Mode>("can");
  const [can, setCan] = useState<TimeRow[]>([]);
  const [cant, setCant] = useState<TimeRow[]>([]);
  const [skipConflicts, setSkipConflicts] = useState(true);
  const [slotIds, setSlotIds] = useState<string[]>([]);
  const [studioIds, setStudioIds] = useState<string[]>([]);
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [savedFilter, setSavedFilter] = useState<OpenSubFilter | null>(null);
  const [savedPush, setSavedPush] = useState(false);
  const [savedMail, setSavedMail] = useState(true);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const steps = stepsFor(mode);
  const index = steps.indexOf(step);

  /** Push für dieses Gerät erlauben; nur nach einem Tipp (sonst blockt iOS). */
  async function ensurePush(): Promise<boolean> {
    if (!pushSupported) return false;
    try {
      if (await getDeviceSubscription()) return true;
      await subscribeDevice();
      return true;
    } catch (e) {
      console.error(e);
      setPushNote(W.pushDenied);
      return false;
    }
  }

  function filterFromChoices(m: Mode): OpenSubFilter {
    const base: OpenSubFilter = {
      ...EMPTY_FILTER,
      studio_ids: m === "slots" ? [] : studioIds,
      course_type_ids: m === "slots" ? [] : typeIds,
      course_type_group_ids: m === "slots" ? [] : groupIds,
    };
    if (m === "can") return { ...base, availability: can.filter((r) => r.days.length > 0) };
    if (m === "cant") return { ...base, blockers: cant.filter((r) => r.days.length > 0), skip_conflicts: skipConflicts };
    if (m === "slots") return { ...base, slot_ids: slotIds, only_slots: slotIds.length > 0 };
    return base;
  }

  async function persist(opts: { push: boolean; mail: boolean; filter: OpenSubFilter }) {
    setBusy(true);
    setError(null);
    try {
      await saveFilter.mutateAsync(opts.filter);
      await saveSettings.mutateAsync({
        sub_direct_push: opts.push,
        sub_open_push: opts.push,
        review_reminder_push: opts.push,
        sub_direct_mail: opts.mail,
        setup_done: true,
      });
      setSavedFilter(opts.filter);
      setSavedPush(opts.push);
      setSavedMail(opts.mail);
      setStep("done");
      return true;
    } catch (e) {
      console.error(e);
      setError(W.error);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function recommended() {
    const pushOk = await ensurePush();
    await persist({ push: pushOk || !pushSupported, mail: true, filter: EMPTY_FILTER });
  }

  async function next() {
    setError(null);
    if (step === "channels" && push) {
      const ok = await ensurePush();
      if (!ok) setPush(false);
    }
    const nextStep = steps[index + 1];
    if (nextStep === "done") {
      await persist({ push, mail, filter: filterFromChoices(mode) });
      return;
    }
    setStep(nextStep);
  }

  function back() {
    if (index <= 0) {
      if (startAtSteps) onClose();
      else setStep("start");
      return;
    }
    setStep(steps[index - 1]);
  }

  const canNext =
    !busy &&
    !(step === "details" && mode === "slots" && slotIds.length === 0) &&
    !(step === "details" && mode === "can" && can.some((r) => r.days.length === 0)) &&
    !(step === "details" && mode === "cant" && cant.some((r) => r.days.length === 0));

  const channelsText = (p: boolean, m: boolean, withMail = true) =>
    [W.channelInApp, p ? t.notify.card.colPush : null, withMail && m ? t.notify.card.colMail : null].filter(Boolean).join(" · ");

  const titled = (title: string, text: string) => (
    <>
      <h2 id="notify-setup-title" className="font-heading text-xl font-extrabold">
        {title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
    </>
  );

  return (
    <div className="fixed inset-0 z-[70]" data-testid="notify-setup">
      <div className="fixed inset-0 bg-neutral-950/45" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notify-setup-title"
        className={
          "fixed inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-[22px] bg-card text-card-foreground shadow-2xl " +
          "motion-safe:animate-in motion-safe:slide-in-from-bottom-8 " +
          "md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:max-h-[86dvh] md:w-[calc(100%-2rem)] md:max-w-[560px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl"
        }
      >
        <div className="mx-auto mt-2 h-[5px] w-10 flex-none rounded-full bg-border md:hidden" aria-hidden="true" />
        <div className="flex flex-none items-center gap-3 px-5 pt-3 md:px-6 md:pt-5">
          <span className="text-sm font-bold text-muted-foreground">{W.title}</span>
          <span className="flex-1" />
          {step !== "start" && step !== "done" && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {fillTemplate(W.step, { n: index + 1, total: steps.length - 1 })}
            </span>
          )}
          <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label={W.close} className="text-muted-foreground">
            <X className="size-4" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-4 md:px-6">
          {step === "start" && (
            <div data-testid="notify-setup-start-screen">
              <span className="mb-3 grid size-12 place-items-center rounded-xl bg-accent text-primary" aria-hidden="true">
                <BellRing className="size-6" />
              </span>
              {titled(W.startTitle, W.startText)}
              <div className="mt-5 flex flex-col gap-2">
                <Button type="button" onClick={() => setStep("channels")} disabled={busy} data-testid="notify-setup-now">
                  {W.startNow}
                </Button>
                <Button type="button" variant="outline" onClick={() => void recommended()} disabled={busy} data-testid="notify-setup-recommended">
                  {W.startRecommended}
                </Button>
                <p className="px-1 text-xs text-muted-foreground">{W.recommendedHint}</p>
                <Button type="button" variant="ghost" onClick={onLater} disabled={busy} data-testid="notify-setup-later">
                  {W.startLater}
                </Button>
              </div>
            </div>
          )}

          {step === "channels" && (
            <div>
              {titled(W.channelsTitle, W.channelsText)}
              <div className="mt-4 flex flex-col gap-2">
                <Choice
                  type="check"
                  on={push}
                  disabled={!pushSupported}
                  title={W.channelPush}
                  hint={pushSupported ? W.channelPushHint : W.channelPushUnavailable}
                  onClick={() => setPush((v) => !v)}
                  testId="notify-setup-push"
                />
                <Choice
                  type="check"
                  on={mail}
                  title={W.channelMail}
                  hint={email}
                  onClick={() => setMail((v) => !v)}
                  testId="notify-setup-mail"
                />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">{W.channelsNote}</p>
            </div>
          )}

          {step === "mode" && (
            <div>
              {titled(W.modeTitle, W.modeText)}
              <div className="mt-4 flex flex-col gap-2" role="radiogroup">
                {(
                  [
                    ["can", W.modeCan, W.modeCanHint],
                    ["cant", W.modeCant, W.modeCantHint],
                    ["slots", W.modeSlots, W.modeSlotsHint],
                    ["all", W.modeAll, W.modeAllHint],
                  ] as const
                ).map(([m, title, hint]) => (
                  <Choice key={m} type="radio" on={mode === m} title={title} hint={hint} onClick={() => setMode(m)} testId={`notify-setup-mode-${m}`} />
                ))}
              </div>
            </div>
          )}

          {step === "details" && mode === "can" && (
            <div>
              {titled(W.canTitle, W.canText)}
              <div className="mt-4 flex flex-col gap-2">
                {(["evening", "morning", "weekend", "monThu"] as (keyof typeof PRESETS)[]).map((p) => (
                  <Chip key={p} on={hasPreset(can, p)} onClick={() => setCan(togglePreset(can, p))} testId={`preset-${p}`}>
                    <span className="w-full py-1 text-center">{presetLabel(p)}</span>
                  </Chip>
                ))}
              </div>
              <p className="mt-4 mb-2 text-xs font-semibold text-muted-foreground">{W.customRow}</p>
              <TimeRowsEditor rows={can} onChange={setCan} addLabel={t.notify.filter.addCan} />
            </div>
          )}

          {step === "details" && mode === "cant" && (
            <div>
              {titled(W.cantTitle, W.cantText)}
              <div className="mt-4">
                <TimeRowsEditor rows={cant} onChange={setCant} addLabel={t.notify.filter.addCant} testId="notify-setup-cant" />
              </div>
              <label className="mt-4 flex items-center gap-2.5 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={skipConflicts} onChange={(e) => setSkipConflicts(e.target.checked)} />
                {t.notify.filter.skipConflicts}
              </label>
            </div>
          )}

          {step === "details" && mode === "slots" && (
            <div>
              {titled(W.slotsTitle, W.slotsText)}
              <div className="mt-4">
                <SlotPicker slots={slots} value={slotIds} onChange={setSlotIds} />
              </div>
            </div>
          )}

          {step === "where" && (
            <div>
              {titled(W.whereTitle, W.whereText)}
              <p className="mt-4 mb-2 text-xs font-semibold text-muted-foreground">{t.notify.filter.studios}</p>
              <StudioChips companies={companies} value={studioIds} onChange={setStudioIds} />
              <p className="mt-4 mb-2 text-xs font-semibold text-muted-foreground">{t.notify.filter.formats}</p>
              <FormatChips
                companies={companies}
                typeIds={typeIds}
                groupIds={groupIds}
                onChange={(v) => {
                  setTypeIds(v.typeIds);
                  setGroupIds(v.groupIds);
                }}
              />
            </div>
          )}

          {step === "done" && savedFilter && (
            <div data-testid="notify-setup-done">
              <span className="mb-3 grid size-12 place-items-center rounded-full bg-success/15 text-success" aria-hidden="true">
                <Check className="size-6" />
              </span>
              {titled(W.doneTitle, W.doneText)}
              <div className="mt-4 flex flex-col gap-2 text-sm">
                <div className="rounded-lg border border-border px-3 py-2">
                  <b>{W.doneSubDirect}</b>
                  <span className="block text-xs text-muted-foreground">{channelsText(savedPush, savedMail)}</span>
                </div>
                <div className="rounded-lg border border-border px-3 py-2">
                  <b>{W.doneSubOpen}</b> <span className="text-muted-foreground">({filterSummary(savedFilter, companies, slots)})</span>
                  <span className="block text-xs text-muted-foreground">{channelsText(savedPush, savedMail, false)}</span>
                </div>
                <div className="rounded-lg border border-border px-3 py-2">
                  <b>{W.doneBilling}</b>
                  <span className="block text-xs text-muted-foreground">
                    {channelsText(savedPush, profile?.mail_document_ready ?? true)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {pushNote && <p className="mt-3 text-xs text-muted-foreground">{pushNote}</p>}
          {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        </div>

        {step !== "start" && (
          <div className="flex flex-none items-center justify-end gap-2 border-t border-border px-5 py-3 md:px-6">
            {step === "done" ? (
              <Button type="button" onClick={onFinished} data-testid="notify-setup-finish">
                {W.finish}
              </Button>
            ) : (
              <>
                <Button type="button" variant="ghost" onClick={back} disabled={busy}>
                  {W.back}
                </Button>
                <Button type="button" onClick={() => void next()} disabled={!canNext} data-testid="notify-setup-next">
                  {steps[index + 1] === "done" ? W.finish : W.next}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
