"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, Play } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContactForm } from "@/components/help/contact-form";
import { Handbook } from "@/components/help/handbook";
import { TOURS } from "@/constants/help";
import { useAuthStore } from "@/store/authStore";
import { useTourStore } from "@/store/tourStore";
import { useWorkspace } from "@/hooks/useWorkspace";
import { cn } from "@/lib/utils";
import { useHasMobileHeader } from "@/components/app-shell/mobile-header-actions";
import { t } from "@/i18n";

export default function HelpPage() {
  const router = useRouter();
  const { session, isLoading: sessionLoading } = useAuthStore();
  const { helpRole, isLoading } = useWorkspace();
  const startTour = useTourStore((s) => s.start);
  const hasMobileHeader = useHasMobileHeader();
  const narrow = useMediaQuery("(max-width: 767px)");
  const mobile = hasMobileHeader && narrow;
  const [contactOpen, setContactOpen] = useState(false);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!sessionLoading && !session) router.replace("/login");
  }, [sessionLoading, session, router]);

  if (sessionLoading || !session || isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  // Ohne Rolle (z.B. Trainer:in vor Annahme des ersten Vertrags) gilt die Trainer-Hilfe.
  const role = helpRole ?? "trainer";
  const tour = TOURS[role];
  const email = session.user.email ?? "";

  function focusContact() {
    if (mobile) {
      setContactOpen(true);
      return;
    }
    const el = messageRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-4 pb-24 sm:px-8 sm:pt-10 sm:pb-10">
      <div className={cn("flex flex-wrap items-end justify-between gap-3", hasMobileHeader && "max-md:hidden")}>
        <div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.help.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t.help.subtitle}</p>
        </div>
        {role === "platform" && <Badge variant="secondary">{t.help.previewBadge}</Badge>}
      </div>

      {/* Handy: Kontakt und Rundgang als zwei Kacheln oben, Kontakt öffnet ein hohes Sheet */}
      {mobile && (
        <div className="-mt-2 grid grid-cols-2 gap-2.5" data-testid="help-tiles">
          <button
            type="button"
            onClick={() => setContactOpen(true)}
            className="flex flex-col items-start gap-1.5 rounded-xl border border-border bg-card p-3 text-left"
          >
            <span className="grid size-8 place-items-center rounded-lg bg-accent text-accent-foreground">
              <MessageSquare className="size-4" />
            </span>
            <span className="font-heading text-sm font-extrabold">{t.help.contact.title}</span>
            <span className="text-xs text-muted-foreground">{t.help.contactTileHint}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              window.scrollTo({ top: 0 });
              startTour(role);
            }}
            className="flex flex-col items-start gap-1.5 rounded-xl border border-border bg-card p-3 text-left"
          >
            <span className="grid size-8 place-items-center rounded-lg bg-accent text-accent-foreground">
              <Play className="size-4" />
            </span>
            <span className="font-heading text-sm font-extrabold">{t.help.tour.cardTitle}</span>
            <span className="text-xs text-muted-foreground">
              {t.help.tour.cardHint.replace("{count}", String(tour.length)).split(",")[0]}
            </span>
          </button>
        </div>
      )}
      {mobile && (
        <BottomSheet open={contactOpen} onClose={() => setContactOpen(false)} title={t.help.contact.title} tall testId="help-contact-sheet">
          <ContactForm ref={messageRef} role={role} email={email} inSheet />
        </BottomSheet>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className="rounded-2xl border border-border bg-card p-5 max-md:p-4 sm:p-6">
          <Handbook role={role} onContact={focusContact} />
        </section>

        <div className={cn("grid gap-5", mobile && "hidden")}>
          <section className="grid gap-3 rounded-2xl bg-primary p-5 text-primary-foreground sm:p-6 dark:border dark:border-primary/50 dark:border-l-4 dark:border-l-primary dark:bg-[color-mix(in_oklab,var(--primary)_10%,var(--card))] dark:text-foreground">
            <div>
              <h2 className="flex items-center gap-2 font-heading text-lg font-bold">
                <Play className="size-5 dark:text-primary" />
                {t.help.tour.cardTitle} {t.help.tour.roles[role]}
              </h2>
              <p className="mt-0.5 text-sm text-primary-foreground/80 dark:text-muted-foreground">
                {t.help.tour.cardHint.replace("{count}", String(tour.length))}
              </p>
            </div>
            <ul className="flex flex-wrap gap-1.5">
              {tour.map((s) => (
                <li key={s.target} className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs dark:bg-muted/70">
                  {s.title}
                </li>
              ))}
            </ul>
            <div>
              <Button
                type="button"
                className="bg-white/15 text-primary-foreground hover:bg-white/25 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"
                onClick={() => {
                  window.scrollTo({ top: 0 });
                  startTour(role);
                }}
              >
                <Play className="size-4" />
                {t.help.tour.start}
              </Button>
            </div>
          </section>

          {!mobile && (
            <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
              <ContactForm ref={messageRef} role={role} email={email} />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
