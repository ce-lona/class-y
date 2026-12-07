"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Gift, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { REFERRAL_NOTICE_ACTIVE, REFERRAL_NOTICE_KEY, REFERRAL_PATH } from "@/constants/referral";
import { useAuthStore } from "@/store/authStore";
import { useTourStore } from "@/store/tourStore";
import { useMyProfile } from "@/hooks/useProfile";
import { useMarkNoticeSeen } from "@/hooks/useNotices";
import { useWorkspace } from "@/hooks/useWorkspace";
import { fillTemplate } from "@/lib/format";
import { formatReferralAmount } from "@/lib/referral";
import { t } from "@/i18n";

/** E2E-Tests setzen dieses Flag, damit der Hinweis bestehende Abläufe nicht überdeckt. */
export const SKIP_NOTICES_STORAGE_KEY = "class-y:e2e-skip-notices";

export function noticesSkipped(): boolean {
  try {
    return window.localStorage.getItem(SKIP_NOTICES_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** „Später erinnern“ gilt bis zum Schließen des Browsers bzw. der App, also bis zum nächsten Login. */
const LATER_STORAGE_PREFIX = "class-y:notice-later:";

export function remindedLater(key: string): boolean {
  try {
    return window.sessionStorage.getItem(LATER_STORAGE_PREFIX + key) === "1";
  } catch {
    return false;
  }
}

export function rememberLater(key: string) {
  try {
    window.sessionStorage.setItem(LATER_STORAGE_PREFIX + key, "1");
  } catch {
    // Ohne Speicher erscheint der Hinweis beim nächsten Seitenaufruf wieder; kein Fehler.
  }
}

/**
 * Einmaliger Hinweis „class-y Empfehlungsbonus“ nach dem Login, nur für Personen, die
 * ausschließlich Trainer:in sind (Trainer-Bereich mit unterer Leiste, nicht bei „Als Person
 * ansehen“). Erscheint erst, wenn Willkommens-Dialog und Rundgang erledigt sind.
 * Zeig mir mehr / Überspringen: nie wieder (profiles.notices_seen). Später erinnern, ✕, Esc oder
 * Klick daneben: beim nächsten Login wieder.
 */
export function ReferralNotice({ quiet, onboardingPending }: { quiet: boolean; onboardingPending: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const session = useAuthStore((s) => s.session);
  const tourRole = useTourStore((s) => s.role);
  const { data: profile } = useMyProfile();
  const { showTrainerArea, viewingPerson, isLoading } = useWorkspace();
  const markSeen = useMarkNoticeSeen();
  const [later, setLater] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);

  const open =
    REFERRAL_NOTICE_ACTIVE &&
    !!session &&
    !quiet &&
    !onboardingPending &&
    !tourRole &&
    !isLoading &&
    showTrainerArea &&
    !viewingPerson &&
    !!profile &&
    !(profile.notices_seen ?? []).includes(REFERRAL_NOTICE_KEY) &&
    pathname !== REFERRAL_PATH &&
    !later &&
    !remindedLater(REFERRAL_NOTICE_KEY) &&
    !noticesSkipped();

  useEffect(() => {
    if (!open) return;
    moreRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      rememberLater(REFERRAL_NOTICE_KEY);
      setLater(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  const n = t.referral.notice;
  const values = { amount: formatReferralAmount() };

  function remindLater() {
    rememberLater(REFERRAL_NOTICE_KEY);
    setLater(true);
  }

  function skip() {
    markSeen.mutate(REFERRAL_NOTICE_KEY);
  }

  function more() {
    markSeen.mutate(REFERRAL_NOTICE_KEY);
    router.push(REFERRAL_PATH);
  }

  return (
    <div className="fixed inset-0 z-[70]" data-testid="referral-notice">
      <div className="fixed inset-0 bg-neutral-950/45" aria-hidden="true" onClick={remindLater} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="referral-notice-title"
        className={
          "fixed inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto rounded-t-[22px] bg-card text-card-foreground shadow-2xl " +
          "motion-safe:animate-in motion-safe:slide-in-from-bottom-8 " +
          "md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-[calc(100%-2rem)] md:max-w-[520px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl"
        }
      >
        <div className="mx-auto mt-2 h-[5px] w-10 rounded-full bg-border md:hidden" aria-hidden="true" />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={remindLater}
          aria-label={t.common.close}
          className="absolute top-3 right-3 hidden text-muted-foreground md:inline-flex"
        >
          <X className="size-4" />
        </Button>

        <div className="flex items-center gap-4 px-5 pt-4 md:px-6 md:pt-6 md:pr-14">
          <span
            aria-hidden="true"
            className="grid size-12 flex-none place-items-center rounded-xl bg-accent text-primary md:size-14 md:rounded-[14px]"
          >
            <Gift className="size-6 md:size-7" strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-accent-foreground">{n.eyebrow}</p>
            <h2 id="referral-notice-title" className="mt-0.5 font-heading text-xl leading-tight font-bold md:text-[22px]">
              {fillTemplate(n.title, values)}
            </h2>
          </div>
        </div>

        <div className="px-5 pt-3 md:px-6 md:pt-4">
          <p>{fillTemplate(n.text, values)}</p>
          <ol className="mt-3 grid gap-2.5 md:mt-4">
            {n.steps.map((step, index) => (
              <li key={step.title} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-px grid size-6 flex-none place-items-center rounded-full bg-count-bg font-heading text-[13px] font-bold text-count"
                >
                  {index + 1}
                </span>
                <div>
                  <p className="font-semibold">{fillTemplate(step.title, values)}</p>
                  <p className="hidden text-muted-foreground md:block">{fillTemplate(step.text, values)}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm text-muted-foreground md:mt-4">{n.fine}</p>
        </div>

        <div className="mt-4 grid gap-2 px-5 pt-1 pb-[max(env(safe-area-inset-bottom),16px)] md:mt-5 md:flex md:items-center md:border-t md:border-border md:px-6 md:pt-4 md:pb-5">
          <Button ref={moreRef} type="button" size="lg" onClick={more} className="md:order-3">
            {n.more}
          </Button>
          <Button type="button" variant="outline" size="lg" onClick={remindLater} className="md:order-2">
            {n.later}
          </Button>
          <Button type="button" variant="ghost" size="lg" onClick={skip} className="text-muted-foreground md:order-1 md:mr-auto">
            {n.skip}
          </Button>
        </div>
      </div>
    </div>
  );
}
