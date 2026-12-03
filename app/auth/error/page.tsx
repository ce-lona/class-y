import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, RotateCcw } from "lucide-react";
import { Logo } from "@/components/logo";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { getServerT } from "@/i18n/server";

export default async function AuthErrorPage() {
  const t = await getServerT();
  let isSignedIn = false;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    isSignedIn = Boolean(user);
  } catch {
    isSignedIn = false;
  }

  return (
    <div className="flex flex-1 flex-col bg-background">
      <header className="flex h-16 items-center px-5 sm:px-10">
        <Link href="/" className="text-xl">
          <Logo aria-hidden="true" />
          <span className="sr-only">{t.common.appName}</span>
        </Link>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow-xs sm:p-8">
          {isSignedIn ? (
            <>
              <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-success-bg text-success">
                <CheckCircle2 className="size-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-heading text-2xl font-extrabold tracking-tight">
                  {t.auth.alreadySignedInTitle}
                </h1>
                <p className="text-sm text-muted-foreground">{t.auth.alreadySignedInText}</p>
              </div>
              <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-center">
                <Link href="/reset-password" className={buttonVariants()}>
                  <KeyRound className="size-4" />
                  <span>{t.auth.setPasswordNow}</span>
                </Link>
                <Link href="/" className={buttonVariants({ variant: "outline" })}>
                  <ArrowLeft className="size-4" />
                  <span>{t.auth.backToHome}</span>
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive-bg text-destructive">
                <AlertCircle className="size-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-heading text-2xl font-extrabold tracking-tight">
                  {t.auth.linkInvalidTitle}
                </h1>
                <p className="text-sm text-muted-foreground">{t.auth.linkInvalidText}</p>
              </div>
              <p className="text-sm text-muted-foreground">{t.auth.linkInvalidHint}</p>
              <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-center">
                <Link href="/forgot-password" className={buttonVariants()}>
                  <RotateCcw className="size-4" />
                  <span>{t.auth.requestNewLink}</span>
                </Link>
                <Link href="/login" className={buttonVariants({ variant: "outline" })}>
                  <ArrowLeft className="size-4" />
                  <span>{t.auth.backToLogin}</span>
                </Link>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
