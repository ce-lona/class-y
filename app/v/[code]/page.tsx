import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleX } from "lucide-react";
import { Logo } from "@/components/logo";
import { buttonVariants } from "@/components/ui/button";
import { resolveOpenSubLink } from "@/lib/openSubLinks";
import { cn } from "@/lib/utils";
import { getServerT } from "@/i18n/server";

/**
 * Kurzlink zu einer ausgeschriebenen Vertretung (class-y.de/v/<code>, „Link kopieren“ im Dialog
 * „Vertretung finden“). Ohne Login erst zur Anmeldung, danach zur Ausschreibung in „Meine Kurse“
 * (Studio-Verwaltung: Übersicht). Vergeben oder nicht freigegeben: kurzer Hinweis.
 */
export default async function OpenSubLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const result = await resolveOpenSubLink(code);
  if (!result.loggedIn) redirect(`/login?next=${encodeURIComponent(`/v/${code}`)}`);
  if (result.target === "take" && result.assignmentId) redirect(`/courses?open=${result.assignmentId}`);
  if (result.target === "manage") redirect("/overview");

  const t = await getServerT();
  const L = t.notify.shareLink;
  const closed = result.target === "closed";
  return (
    <div className="flex flex-1 flex-col bg-background">
      <header className="flex h-16 items-center px-5 sm:px-10">
        <Link href="/" className="text-xl">
          <Logo aria-hidden="true" />
          <span className="sr-only">{t.common.appName}</span>
        </Link>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div
          className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow-xs sm:p-8"
          data-testid="open-sub-link"
          data-target={result.target}
        >
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <CircleX className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight">{closed ? L.closedTitle : L.noneTitle}</h1>
            <p className="text-sm text-muted-foreground">{closed ? L.closedText : L.noneText}</p>
          </div>
          <Link href="/courses" className={cn(buttonVariants(), "w-full")}>
            {L.toCourses}
          </Link>
        </div>
      </main>
    </div>
  );
}
