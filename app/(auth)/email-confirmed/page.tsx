"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, MailCheck } from "lucide-react";
import { AuthCardPage } from "@/components/auth/auth-card-page";
import { buttonVariants } from "@/components/ui/button";
import { refreshAuthUser } from "@/lib/auth";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/authStore";
import { t } from "@/i18n";

type State = { kind: "loading" } | { kind: "signedOut" } | { kind: "pending"; email: string } | { kind: "done"; email: string };

/**
 * Ziel der Bestätigungslinks aus der „E-Mail ändern“-Mail. Bei „Secure email change“ braucht es
 * beide Links (alte und neue Adresse); nach dem ersten steht die neue Adresse noch in new_email.
 */
export default function EmailConfirmedPage() {
  const { session, isLoading: sessionLoading } = useAuthStore();
  const [fetched, setFetched] = useState<State | null>(null);
  const signedIn = !!session;

  useEffect(() => {
    if (sessionLoading || !signedIn) return;
    let cancelled = false;
    refreshAuthUser()
      .then((user) => {
        if (cancelled) return;
        if (user.new_email) setFetched({ kind: "pending", email: user.new_email });
        else setFetched({ kind: "done", email: user.email ?? "" });
      })
      .catch(() => !cancelled && setFetched({ kind: "signedOut" }));
    return () => {
      cancelled = true;
    };
  }, [sessionLoading, signedIn]);

  const state: State = sessionLoading
    ? { kind: "loading" }
    : !signedIn
      ? { kind: "signedOut" }
      : (fetched ?? { kind: "loading" });

  const done = state.kind === "done";
  const Icon = done ? CheckCircle2 : MailCheck;

  return (
    <AuthCardPage>
      {state.kind === "loading" ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t.common.loading}</p>
      ) : (
        <div className="space-y-4 text-center" data-testid={`email-confirmed-${state.kind}`}>
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
            <Icon className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight">
              {done ? t.auth.emailConfirmedDoneTitle : t.auth.emailConfirmedTitle}
            </h1>
            <p className="text-sm text-muted-foreground">
              {state.kind === "done"
                ? fillTemplate(t.auth.emailConfirmedDoneText, { email: state.email })
                : state.kind === "pending"
                  ? fillTemplate(t.auth.emailConfirmedPendingText, { email: state.email })
                  : t.auth.emailConfirmedSignedOutText}
            </p>
          </div>
          <Link
            href={state.kind === "signedOut" ? "/login" : "/profile"}
            className={cn(buttonVariants({ size: "lg" }), "w-full gap-2")}
          >
            <span>{state.kind === "signedOut" ? t.auth.login : t.auth.backToProfile}</span>
            <ArrowRight className="size-4" />
          </Link>
        </div>
      )}
    </AuthCardPage>
  );
}
