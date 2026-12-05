"use client";

import { OpenSubstitutionStudiosRow } from "@/components/profile/open-substitution-studios";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCircle2 } from "lucide-react";
import { SectionHeading, Switch } from "@/components/profile/profile-parts";
import { Modal } from "@/components/billing/billing-ui";
import { Button } from "@/components/ui/button";
import { useActingProfile, useUpdateMyMailPreferences } from "@/hooks/useProfile";
import { useWorkspace } from "@/hooks/useWorkspace";
import type { MailPreferences } from "@/lib/profiles";
import {
  getDeviceSubscription,
  isPushSupported,
  setPushCourseEnd,
  subscribeDevice,
  unsubscribeDevice,
} from "@/lib/push";
import { fillTemplate } from "@/lib/format";
import { t } from "@/i18n";

function OptionRow({
  label,
  hint,
  checked,
  disabled,
  title,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  title?: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="px-4 py-2.5">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 text-sm font-semibold">{label}</span>
        <Switch checked={checked} label={label} disabled={disabled} title={title} onChange={onChange} />
      </div>
      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground" title={hint}>
        {hint}
      </p>
    </div>
  );
}

/**
 * Profil › Benachrichtigungen: Abrechnungs-Mails persönlich an/aus (sofort gespeichert) und,
 * mit Vertrag, „Push nach Kursende“ für dieses Gerät.
 */
export function ProfileNotificationsCard({ userEmail, showPush }: { userEmail: string | undefined; showPush: boolean }) {
  const P = t.profileCards;
  const { data: profile } = useActingProfile();
  const { hasAdminRole } = useWorkspace();
  const update = useUpdateMyMailPreferences();
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  // Sofort anzeigen, was angeklickt wurde; bei einem Fehler zurück auf den gespeicherten Stand.
  const [pending, setPending] = useState<MailPreferences | null>(null);
  // Beleg-Mails ausschalten fragt nach: die Prüffrist läuft auch ohne Mail.
  const [confirmReadyOff, setConfirmReadyOff] = useState(false);

  const [pushSupported] = useState(() => isPushSupported());
  const [deviceOn, setDeviceOn] = useState<boolean | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    if (!showPush || !pushSupported) return;
    getDeviceSubscription()
      .then((sub) => setDeviceOn(Boolean(sub)))
      .catch(() => setDeviceOn(false));
  }, [showPush, pushSupported]);

  if (!profile) return null;

  const current: MailPreferences = pending ?? {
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
    const next = { ...current, [key]: value };
    setSaved(false);
    setPending(next);
    update.mutate(next, {
      onSuccess: () => setSaved(true),
      onSettled: () => setPending(null),
    });
  }

  const pushEnabled = Boolean(deviceOn) && profile.push_course_end;

  async function togglePush() {
    setPushBusy(true);
    setPushError(null);
    try {
      if (pushEnabled) {
        await unsubscribeDevice();
        setDeviceOn(false);
      } else {
        await subscribeDevice();
        await setPushCourseEnd(true);
        setDeviceOn(true);
      }
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      setSaved(true);
    } catch (e) {
      console.error(e);
      setPushError(e instanceof Error && e.message === "push_permission_denied" ? t.push.denied : t.push.error);
    } finally {
      setPushBusy(false);
    }
  }

  const mails: { key: keyof MailPreferences; label: string; hint: string }[] = [
    { key: "mail_document_ready", label: P.mailDocumentReady, hint: P.mailDocumentReadyHint },
    { key: "mail_review_reminder", label: P.mailReviewReminder, hint: P.mailReviewReminderHint },
    ...(hasAdminRole
      ? [{ key: "mail_correction_request" as const, label: P.mailCorrection, hint: P.mailCorrectionHint }]
      : []),
  ];

  return (
    <section id="mail-preferences" className="min-w-0">
      <SectionHeading icon={Bell} title={P.notifyTitle}>
        <span className="flex-1" />
        {saved && !update.isPending && !pushBusy && (
          <span className="flex items-center gap-1 text-xs font-medium text-success">
            <CheckCircle2 className="size-3.5" />
            {P.saved}
          </span>
        )}
      </SectionHeading>
      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {userEmail && (
          <p className="truncate px-4 py-2.5 text-xs text-muted-foreground">
            {fillTemplate(P.mailsTo, { email: userEmail })}
          </p>
        )}
        {mails.map((m) => (
          <OptionRow
            key={m.key}
            label={m.label}
            hint={m.key === "mail_document_ready" && !current[m.key] ? P.mailDocumentReadyOffHint : m.hint}
            checked={current[m.key]}
            disabled={update.isPending}
            onChange={(next) => toggleMail(m.key, next)}
          />
        ))}
        {showPush && <OpenSubstitutionStudiosRow />}
        {showPush && (
          <OptionRow
            label={P.push}
            hint={pushSupported ? P.pushHint : P.pushUnavailable}
            checked={pushEnabled}
            disabled={!pushSupported || pushBusy || deviceOn === null}
            title={!pushSupported ? t.push.unsupported : undefined}
            onChange={() => void togglePush()}
          />
        )}
      </div>
      {update.isError && <p className="mt-2 text-sm text-destructive">{t.common.error}</p>}
      {pushError && <p className="mt-2 text-sm text-destructive">{pushError}</p>}
      {confirmReadyOff && (
        <Modal title={P.mailDocumentReadyOffTitle} onClose={() => setConfirmReadyOff(false)}>
          <p className="mb-4 text-sm text-muted-foreground">{P.mailDocumentReadyOffText}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmReadyOff(false)}>
              {P.mailDocumentReadyOffCancel}
            </Button>
            <Button onClick={() => toggleMail("mail_document_ready", false)}>{P.mailDocumentReadyOffConfirm}</Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
