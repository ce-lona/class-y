import Link from "next/link";
import { redirect } from "next/navigation";
import { KeyRound, MailCheck } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { getServerT } from "@/i18n/server";
import { AcceptForm } from "./accept-form";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * Zwischenseite für Links aus Einladungs- und Reset-Mails. Das bloße Öffnen verbraucht nichts;
 * erst der Button schickt die Daten per POST an /auth/confirm (gleicher Host -> Session-Cookie bleibt).
 */
export default async function AcceptLinkPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const t = await getServerT();
  const code = first(params.code);
  const tokenHash = first(params.token_hash);
  const type = first(params.type);
  const next = first(params.next);

  if (!code && !(tokenHash && type)) {
    redirect("/auth/error");
  }

  const copy =
    type === "invite"
      ? { title: t.auth.acceptInviteTitle, text: t.auth.acceptInviteText, button: t.auth.acceptInviteButton, Icon: MailCheck }
      : type === "email_change"
        ? { title: t.auth.acceptEmailChangeTitle, text: t.auth.acceptEmailChangeText, button: t.auth.acceptEmailChangeButton, Icon: MailCheck }
      : type === "recovery" || code
        ? { title: t.auth.acceptRecoveryTitle, text: t.auth.acceptRecoveryText, button: t.auth.acceptRecoveryButton, Icon: KeyRound }
        : { title: t.auth.acceptLinkTitle, text: t.auth.acceptLinkText, button: t.auth.acceptLinkButton, Icon: MailCheck };

  return (
    <div className="flex flex-1 flex-col bg-background">
      <header className="flex h-16 items-center px-5 sm:px-10">
        <Link href="/" className="text-xl">
          <Logo aria-hidden="true" />
          <span className="sr-only">{t.common.appName}</span>
        </Link>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <AcceptForm
          className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow-xs sm:p-8"
        >
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
            <copy.Icon className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight">{copy.title}</h1>
            <p className="text-sm text-muted-foreground">{copy.text}</p>
          </div>
          {code && <input type="hidden" name="code" value={code} />}
          {tokenHash && <input type="hidden" name="token_hash" value={tokenHash} />}
          {type && <input type="hidden" name="type" value={type} />}
          {next && <input type="hidden" name="next" value={next} />}
          <div className="pt-2">
            <Button type="submit" className="w-full">
              {copy.button}
            </Button>
          </div>
        </AcceptForm>
      </main>
    </div>
  );
}
