"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import { useMyProfile } from "@/hooks/useProfile";
import {
  getDeviceSubscription,
  isPushSupported,
  setPushCourseEnd,
  subscribeDevice,
  unsubscribeDevice,
} from "@/lib/push";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/** Profil: Schalter „Push nach Kursende“ (pro Gerät abonnieren, global an/aus). */
export function PushPreferenceSection() {
  const { data: profile } = useMyProfile();
  const queryClient = useQueryClient();
  const [supported] = useState(() => isPushSupported());
  const [deviceOn, setDeviceOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supported) return;
    getDeviceSubscription()
      .then((sub) => setDeviceOn(Boolean(sub)))
      .catch(() => setDeviceOn(false));
  }, [supported]);

  if (!profile) return null;
  const enabled = Boolean(deviceOn) && profile.push_course_end;

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      if (enabled) {
        await unsubscribeDevice();
        setDeviceOn(false);
      } else {
        await subscribeDevice();
        await setPushCourseEnd(true);
        setDeviceOn(true);
      }
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
    } catch (e) {
      console.error(e);
      setError(
        e instanceof Error && e.message === "push_permission_denied" ? t.push.denied : t.push.error
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="push-preferences" className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-start gap-3.5 border-b border-border px-5 py-4 sm:px-6">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
          <BellRing className="size-4" />
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold">{t.push.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{t.push.hint}</p>
        </div>
      </div>
      <div className="flex items-start justify-between gap-4 p-5 sm:p-6">
        <div>
          <p className="font-bold">{t.push.label}</p>
          <p className="text-sm text-muted-foreground">
            {supported ? t.push.deviceHint : t.push.unsupported}
          </p>
          {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={t.push.label}
          disabled={!supported || busy || deviceOn === null}
          title={!supported ? t.hints.pushUnsupported : undefined}
          onClick={toggle}
          className={cn(
            "relative h-[23px] w-10 shrink-0 rounded-full transition-colors disabled:opacity-50",
            enabled ? "bg-primary" : "bg-input"
          )}
        >
          <span
            className={cn(
              "absolute top-[3px] size-[17px] rounded-full bg-white transition-[left]",
              enabled ? "left-5" : "left-[3px]"
            )}
          />
        </button>
      </div>
    </section>
  );
}
