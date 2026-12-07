"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCircle2, Info, Sparkles } from "lucide-react";
import { SectionHeading, Switch } from "@/components/profile/profile-parts";
import { Modal } from "@/components/billing/billing-ui";
import { Button } from "@/components/ui/button";
import { OpenSubFilterDrawer } from "@/components/notifications/open-sub-filter-drawer";
import { filterSummary } from "@/components/notifications/open-sub-filter-parts";
import { useActingProfile, useUpdateMyMailPreferences } from "@/hooks/useProfile";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useTrainerStudioSlots } from "@/hooks/useCourseSessions";
import {
  useMyNotificationSettings,
  useMyOpenSubFilter,
  useNotificationDeliveryLive,
  useOpenSubFilterOptions,
  useSaveMyNotificationSettings,
} from "@/hooks/useNotifications";
import { useNotifySetupStore } from "@/store/notifySetupStore";
import type { MailPreferences } from "@/lib/profiles";
import type { NotificationSettings } from "@/lib/notifications";
import {
  getDeviceSubscription,
  isPushSupported,
  setPushCourseEnd,
  subscribeDevice,
  unsubscribeDevice,
} from "@/lib/push";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

type SettingKey = keyof Pick<
  NotificationSettings,
  "sub_direct_push" | "sub_direct_mail" | "sub_open_push" | "sub_open_mail" | "doc_ready_push" | "review_reminder_push"
>;

/** Ein Haken in der Matrix; „–“, wenn es den Kanal für den Anlass nicht gibt. */
type Cell =
  | { kind: "setting"; key: SettingKey }
  | { kind: "mail"; key: keyof MailPreferences }
  | { kind: "courseEnd" }
  | null;

interface MatrixRow {
  id: string;
  label: string;
  hint: React.ReactNode;
  push: Cell;
  mail: Cell;
}

function GroupRow({ label }: { label: string }) {
  return (
    <tr>
      <td colSpan={3} className="px-4 pt-3 pb-1 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
        {label}
      </td>
    </tr>
  );
}

/**
 * Profil › Benachrichtigungen: je Anlass eine Zeile, je Kanal ein Haken (sofort gespeichert).
 * In der App immer an. Ruhezeit hält nur Push zurück. Prototyp benachrichtigungen.html, Ansicht T1.
 * Abrechnungs-Mails bleiben in profiles.mail_*, alles Neue in notification_settings.
 */
export function ProfileNotificationsCard({
  userEmail,
  hasContracts,
  viewed,
}: {
  userEmail: string | undefined;
  hasContracts: boolean;
  /** „Als Person ansehen“: nur lesen, kein Gerät. */
  viewed: boolean;
}) {
  const P = t.notify.card;
  const { data: profile } = useActingProfile();
  const { hasAdminRole } = useWorkspace();
  const updateMail = useUpdateMyMailPreferences();
  const { data: settings } = useMyNotificationSettings(hasContracts);
  const { data: deliveryLive } = useNotificationDeliveryLive(hasContracts);
  const saveSettings = useSaveMyNotificationSettings();
  const { data: filter } = useMyOpenSubFilter(hasContracts);
  const { companies } = useOpenSubFilterOptions(hasContracts);
  const { data: slots } = useTrainerStudioSlots();
  const startSetup = useNotifySetupStore((s) => s.start);
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const [pendingMail, setPendingMail] = useState<MailPreferences | null>(null);
  const [confirmReadyOff, setConfirmReadyOff] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const [pushSupported] = useState(() => isPushSupported());
  const [deviceOn, setDeviceOn] = useState<boolean | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [quietDraft, setQuietDraft] = useState<{ from: string; to: string } | null>(null);

  useEffect(() => {
    if (!hasContracts || viewed || !pushSupported) return;
    getDeviceSubscription()
      .then((sub) => setDeviceOn(Boolean(sub)))
      .catch(() => setDeviceOn(false));
  }, [hasContracts, viewed, pushSupported]);

  if (!profile) return null;

  const mail: MailPreferences = pendingMail ?? {
    mail_document_ready: profile.mail_document_ready,
    mail_review_reminder: profile.mail_review_reminder,
    mail_correction_request: profile.mail_correction_request,
  };

  function toggleMail(key: keyof MailPreferences, value: boolean) {
    if (key === "mail_document_ready" && !value && !confirmReadyOff) {
      setConfirmReadyOff(true);
      return;
    }
    setConfirmReadyOff(false);
    const next = { ...mail, [key]: value };
    setSaved(false);
    setPendingMail(next);
    updateMail.mutate(next, {
      onSuccess: () => setSaved(true),
      onSettled: () => setPendingMail(null),
    });
  }

  function toggleSetting(key: SettingKey | "quiet_enabled", value: boolean) {
    setSaved(false);
    saveSettings.mutate({ [key]: value }, { onSuccess: () => setSaved(true) });
  }

  async function toggleCourseEnd(value: boolean) {
    setPushBusy(true);
    setPushError(null);
    try {
      await setPushCourseEnd(value);
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      setSaved(true);
    } catch (e) {
      console.error(e);
      setPushError(P.error);
    } finally {
      setPushBusy(false);
    }
  }

  async function toggleDevice() {
    setPushBusy(true);
    setPushError(null);
    try {
      if (deviceOn) {
        await unsubscribeDevice();
        setDeviceOn(false);
      } else {
        await subscribeDevice();
        setDeviceOn(true);
      }
      setSaved(true);
    } catch (e) {
      console.error(e);
      setPushError(e instanceof Error && e.message === "push_permission_denied" ? t.push.denied : t.push.error);
    } finally {
      setPushBusy(false);
    }
  }

  function saveQuiet(next: { from: string; to: string }) {
    setQuietDraft(next);
    if (!next.from || !next.to || next.from === next.to) return;
    setSaved(false);
    saveSettings.mutate(
      { quiet_from: next.from, quiet_to: next.to },
      { onSuccess: () => setSaved(true), onSettled: () => setQuietDraft(null) }
    );
  }

  const readOnly = viewed;
  const busy = updateMail.isPending || saveSettings.isPending || pushBusy;
  const summary = filter ? filterSummary(filter, companies, slots) : "";

  const rows: (MatrixRow | { group: string })[] = [];
  if (hasContracts && settings) {
    rows.push({ group: P.groupSubs });
    rows.push({
      id: "sub-direct",
      label: P.subDirect,
      hint: P.subDirectHint,
      push: { kind: "setting", key: "sub_direct_push" },
      mail: { kind: "setting", key: "sub_direct_mail" },
    });
    rows.push({
      id: "sub-open",
      label: P.subOpen,
      hint: (
        <>
          <span className="block" data-testid="filter-summary">{summary}</span>
          {!readOnly && (
            <button
              type="button"
              onClick={() => setFilterOpen(true)}
              className="mt-0.5 font-semibold text-primary hover:underline"
              data-testid="open-filter"
            >
              {P.changeFilter}
            </button>
          )}
        </>
      ),
      push: { kind: "setting", key: "sub_open_push" },
      mail: { kind: "setting", key: "sub_open_mail" },
    });
    rows.push({ group: P.groupCourses });
    rows.push({ id: "course-end", label: P.courseEnd, hint: P.courseEndHint, push: { kind: "courseEnd" }, mail: null });
  }
  rows.push({ group: P.groupBilling });
  rows.push({
    id: "doc-ready",
    label: P.docReady,
    hint: P.docReadyHint,
    push: hasContracts && settings ? { kind: "setting", key: "doc_ready_push" } : null,
    mail: { kind: "mail", key: "mail_document_ready" },
  });
  rows.push({
    id: "review-reminder",
    label: P.reviewReminder,
    hint: P.reviewReminderHint,
    push: hasContracts && settings ? { kind: "setting", key: "review_reminder_push" } : null,
    mail: { kind: "mail", key: "mail_review_reminder" },
  });
  if (hasAdminRole) {
    rows.push({ group: P.groupAdmin });
    rows.push({
      id: "correction",
      label: P.correction,
      hint: P.correctionHint,
      push: null,
      mail: { kind: "mail", key: "mail_correction_request" },
    });
  }

  function cell(c: Cell, row: MatrixRow, channel: string) {
    if (!c) {
      return (
        <span className="text-muted-foreground" title={P.notAvailable}>
          –
        </span>
      );
    }
    const checked =
      c.kind === "setting" ? Boolean(settings?.[c.key]) : c.kind === "mail" ? mail[c.key] : profile!.push_course_end;
    const onChange = (v: boolean) =>
      c.kind === "setting" ? toggleSetting(c.key, v) : c.kind === "mail" ? toggleMail(c.key, v) : void toggleCourseEnd(v);
    return (
      <input
        type="checkbox"
        className="size-[18px] cursor-pointer accent-primary disabled:cursor-not-allowed"
        checked={checked}
        disabled={readOnly || busy}
        aria-label={`${channel}: ${row.label}`}
        data-testid={`notify-${row.id}-${channel === P.colPush ? "push" : "mail"}`}
        onChange={(e) => onChange(e.target.checked)}
      />
    );
  }

  const quietFrom = quietDraft?.from ?? settings?.quiet_from ?? "22:00";
  const quietTo = quietDraft?.to ?? settings?.quiet_to ?? "07:00";

  return (
    // id „mail-preferences“: Anker in älteren Mails; „notifications“ für neue Links.
    <section id="mail-preferences" className="min-w-0 scroll-mt-20" data-testid="notification-settings">
      <span id="notifications" className="block scroll-mt-20" />
      <SectionHeading icon={Bell} title={P.title}>
        <span className="flex-1" />
        {saved && !busy && (
          <span className="flex items-center gap-1 text-xs font-medium text-success">
            <CheckCircle2 className="size-3.5" />
            {P.saved}
          </span>
        )}
        {hasContracts && !readOnly && (
          <button
            type="button"
            onClick={() => startSetup(true)}
            className="flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            data-testid="notify-setup-start"
          >
            <Sparkles className="size-3.5" />
            {P.setup}
          </button>
        )}
      </SectionHeading>
      <div className="rounded-xl border border-border bg-card">
        {hasContracts && (
          <p className="flex gap-2 border-b border-border px-4 py-2.5 text-xs text-muted-foreground">
            <Bell className="mt-0.5 size-3.5 flex-none text-primary" />
            <span>
              <b className="text-foreground">{P.inApp}</b> {P.inAppText}
            </span>
          </p>
        )}
        {hasContracts && deliveryLive === false && (
          <p
            className="flex gap-2 border-b border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground"
            data-testid="notify-delivery-off"
          >
            <Info className="mt-0.5 size-3.5 flex-none text-primary" />
            <span>{P.deliveryOff}</span>
          </p>
        )}
        {userEmail && (
          <p className="truncate border-b border-border px-4 py-2 text-xs text-muted-foreground">
            {fillTemplate(P.mailsTo, { email: userEmail })}
          </p>
        )}
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="px-4 pt-2.5 text-left font-semibold">{P.colWhen}</th>
              <th className="w-14 pt-2.5 text-center font-semibold">{P.colPush}</th>
              <th className="w-14 pt-2.5 pr-2 text-center font-semibold">{P.colMail}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) =>
              "group" in r ? (
                <GroupRow key={r.group} label={r.group} />
              ) : (
                <tr key={r.id} className="align-top" data-testid={`notify-row-${r.id}`}>
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-1 font-semibold">
                      {r.label}
                      {r.id === "sub-open" && (
                        <button
                          type="button"
                          onClick={() => setShowInfo((v) => !v)}
                          aria-label={P.subOpenInfo}
                          aria-expanded={showInfo}
                          title={P.subOpenInfo}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          <Info className="size-3.5" />
                        </button>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{r.hint}</span>
                    {r.id === "sub-open" && showInfo && (
                      <span className="mt-1.5 block rounded-md bg-accent/60 px-2 py-1.5 text-xs">{P.subOpenInfo}</span>
                    )}
                  </td>
                  <td className="py-2 text-center">{cell(r.push, r, P.colPush)}</td>
                  <td className="py-2 pr-2 text-center">{cell(r.mail, r, P.colMail)}</td>
                </tr>
              )
            )}
          </tbody>
        </table>

        {hasContracts && settings && (
          <div className="border-t border-border px-4 py-3" data-testid="notify-quiet">
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1 text-sm font-semibold">{P.quiet}</span>
              <Switch
                checked={settings.quiet_enabled}
                label={P.quiet}
                disabled={readOnly || busy}
                onChange={(v) => toggleSetting("quiet_enabled", v)}
              />
            </div>
            {settings.quiet_enabled ? (
              <>
                <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="time"
                    value={quietFrom}
                    aria-label={P.quietFrom}
                    disabled={readOnly}
                    onChange={(e) => saveQuiet({ from: e.target.value, to: quietTo })}
                    className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground"
                    data-testid="quiet-from"
                  />
                  –
                  <input
                    type="time"
                    value={quietTo}
                    aria-label={P.quietTo}
                    disabled={readOnly}
                    onChange={(e) => saveQuiet({ from: quietFrom, to: e.target.value })}
                    className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground"
                    data-testid="quiet-to"
                  />
                </div>
                <p className={cn("mt-1 text-xs", quietFrom === quietTo ? "text-destructive" : "text-muted-foreground")}>
                  {quietFrom === quietTo ? P.quietInvalid : fillTemplate(P.quietHint, { from: quietFrom, to: quietTo })}
                </p>
              </>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">{P.quietOffHint}</p>
            )}
          </div>
        )}

        {hasContracts && !readOnly && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1">
              {!pushSupported ? P.deviceUnavailable : deviceOn ? P.devicesOn : P.devicesOff}
            </span>
            {pushSupported && deviceOn !== null && (
              <button
                type="button"
                onClick={() => void toggleDevice()}
                disabled={pushBusy}
                className="font-semibold text-primary hover:underline disabled:opacity-50"
                data-testid="notify-device"
              >
                {deviceOn ? P.deviceRemove : P.deviceAdd}
              </button>
            )}
          </div>
        )}
      </div>
      {(updateMail.isError || saveSettings.isError) && <p className="mt-2 text-sm text-destructive">{P.error}</p>}
      {pushError && <p className="mt-2 text-sm text-destructive">{pushError}</p>}
      {confirmReadyOff && (
        <Modal title={t.profileCards.mailDocumentReadyOffTitle} onClose={() => setConfirmReadyOff(false)}>
          <p className="mb-4 text-sm text-muted-foreground">{t.profileCards.mailDocumentReadyOffText}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmReadyOff(false)}>
              {t.profileCards.mailDocumentReadyOffCancel}
            </Button>
            <Button onClick={() => toggleMail("mail_document_ready", false)}>
              {t.profileCards.mailDocumentReadyOffConfirm}
            </Button>
          </div>
        </Modal>
      )}
      <OpenSubFilterDrawer open={filterOpen} onClose={() => setFilterOpen(false)} />
    </section>
  );
}
