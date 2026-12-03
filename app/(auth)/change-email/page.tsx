"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, AtSign, MailCheck } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AuthCardPage } from "@/components/auth/auth-card-page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmailChangeFailure, requestEmailChange } from "@/lib/auth";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { changeEmailSchema, type ChangeEmailInput } from "@/lib/validators";
import { useAuthStore } from "@/store/authStore";
import { t } from "@/i18n";

/**
 * Profil › „E-Mail ändern“: neue Login-Adresse anfordern. Supabase schickt Bestätigungslinks an alte
 * und neue Adresse; die Links führen über /auth/confirm (type email_change) auf /email-confirmed.
 */
export default function ChangeEmailPage() {
  const { session, isLoading: sessionLoading } = useAuthStore();
  const [sent, setSent] = useState<{ old: string; new: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangeEmailInput>({ resolver: zodResolver(changeEmailSchema) });

  const currentEmail = session?.user.email;

  async function onSubmit(values: ChangeEmailInput) {
    setFormError(null);
    try {
      await requestEmailChange(values.email, currentEmail);
      setSent({ old: currentEmail ?? "", new: values.email.trim() });
    } catch (e) {
      const reason = e instanceof EmailChangeFailure ? e.reason : "unknown";
      if (reason === "same_email") setError("email", { message: t.auth.changeEmailSame });
      else if (reason === "email_taken") setError("email", { message: t.auth.changeEmailTaken });
      else if (reason === "rate_limited") setFormError(t.auth.changeEmailRateLimited);
      else {
        console.error(e);
        setFormError(t.common.error);
      }
    }
  }

  return (
    <AuthCardPage>
      {sessionLoading ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t.common.loading}</p>
      ) : !session ? (
        <div className="space-y-4 text-center" data-testid="change-email-not-signed-in">
          <div className="space-y-1.5">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.auth.resetNotSignedInTitle}</h1>
            <p className="text-sm text-muted-foreground">{t.auth.changeEmailNotSignedInText}</p>
          </div>
          <Link href="/login?next=/change-email" className={cn(buttonVariants({ size: "lg" }), "w-full gap-2")}>
            <span>{t.auth.login}</span>
            <ArrowRight className="size-4" />
          </Link>
        </div>
      ) : sent ? (
        <div className="space-y-4 text-center" data-testid="change-email-sent">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
            <MailCheck className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.auth.changeEmailSentTitle}</h1>
            <p className="text-sm text-muted-foreground">
              {fillTemplate(t.auth.changeEmailSentText, { old: sent.old, new: sent.new })}
            </p>
          </div>
          <Link href="/profile" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full gap-2")}>
            <ArrowLeft className="size-4" />
            <span>{t.auth.backToProfile}</span>
          </Link>
        </div>
      ) : (
        <>
          <div className="mb-6 space-y-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary-50 text-primary dark:bg-primary-900/40">
              <AtSign className="size-5" />
            </div>
            <div>
              <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.auth.changeEmailTitle}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{t.auth.changeEmailSubtitle}</p>
              {currentEmail && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {fillTemplate(t.auth.changeEmailCurrent, { email: currentEmail })}
                </p>
              )}
            </div>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-email">{t.auth.newEmail}</Label>
              <Input
                id="new-email"
                type="email"
                autoComplete="email"
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? "new-email-error" : undefined}
                {...register("email")}
              />
              {errors.email && (
                <p id="new-email-error" role="alert" className="text-sm text-destructive">
                  {errors.email.message}
                </p>
              )}
            </div>

            {formError && (
              <div className="flex items-start gap-2 rounded-lg bg-destructive-bg px-3 py-2.5 text-sm text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <Button type="submit" disabled={isSubmitting} size="lg" className="w-full">
              {t.auth.changeEmailSubmit}
            </Button>
            <Link
              href="/profile"
              className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "w-full gap-2")}
            >
              <ArrowLeft className="size-4" />
              <span>{t.auth.backToProfile}</span>
            </Link>
          </form>
        </>
      )}
    </AuthCardPage>
  );
}
