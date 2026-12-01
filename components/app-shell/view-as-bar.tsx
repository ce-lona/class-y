"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useEndViewAs, useStartViewAs, useStartViewAsPerson, useViewSession } from "@/hooks/useViewAs";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

/**
 * Leiste „Ansicht als Firmen-Admin bzw. als Person · nur lesend · Beenden“, solange die Ansicht
 * aktiv ist. Nach dem Ende einer Personen-Ansicht geht es zur Startseite (leitet je Rolle weiter).
 */
export function ViewAsBar() {
  const router = useRouter();
  const { hasPlatformRole, myCompanies } = useWorkspace();
  const { data: session } = useViewSession(hasPlatformRole);
  const end = useEndViewAs();
  if (!session) return null;
  const person = session.viewed_user_id ? (session.viewed_name ?? "") : null;
  const name = myCompanies.find((c) => c.id === session.company_id)?.name ?? "";
  const until = new Date(session.expires_at).toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit" });
  return (
    <div
      role="status"
      data-testid="view-as-bar"
      className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-warning-bg px-5 py-2 text-sm sm:px-8"
    >
      <Eye className="size-4 text-warning" />
      <span className="flex-1">
        <b>
          {person !== null
            ? fillTemplate(t.viewAs.activePerson, { name: person })
            : fillTemplate(t.viewAs.active, { company: name })}
        </b>{" "}
        · {fillTemplate(t.viewAs.until, { time: until })}
      </span>
      <Button
        size="sm"
        variant="outline"
        data-ro-allow
        data-testid="view-as-end"
        onClick={() => end.mutate(undefined, { onSuccess: () => person !== null && router.push("/") })}
        disabled={end.isPending}
      >
        {t.viewAs.end}
      </Button>
    </div>
  );
}

/** Knopf für Plattform-Admins: gewählte Company nur lesend als Company-Admin ansehen. */
export function ViewAsButton() {
  const { hasPlatformRole, myCompany } = useWorkspace();
  const { data: session } = useViewSession(hasPlatformRole);
  const start = useStartViewAs();
  if (!hasPlatformRole || !myCompany || session) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => start.mutate(myCompany.id)}
      disabled={start.isPending}
      className="gap-1.5"
      title={t.viewAs.hint}
    >
      <Eye className="size-3.5" />
      {t.viewAs.start}
    </Button>
  );
}

/**
 * Knopf für Plattform-Admins an einer Person (Personal): deren Sicht nur lesend ansehen, je nach
 * Rolle Admin-Bereich, Buchhaltung oder Trainer-Seiten. Startet die Ansicht in der Firma und
 * öffnet die Startseite der Rolle (`target`); eine laufende Firmen-Ansicht wird ersetzt.
 */
export function ViewAsPersonButton({
  userId,
  companyId,
  target,
  className,
}: {
  userId: string;
  companyId: string;
  target: string;
  className?: string;
}) {
  const router = useRouter();
  const { hasPlatformRole, selectCompany } = useWorkspace();
  const start = useStartViewAsPerson();
  const [failed, setFailed] = useState(false);
  if (!hasPlatformRole) return null;
  return (
    <span className={cn("flex flex-col items-start gap-1", className)}>
      <Button
        size="sm"
        variant="outline"
        data-ro-allow
        data-testid="view-as-person"
        onClick={() => {
          setFailed(false);
          start.mutate(
            { userId, companyId },
            {
              onSuccess: () => {
                selectCompany(companyId);
                router.push(target);
              },
              onError: (e) => {
                console.error(e);
                setFailed(true);
              },
            },
          );
        }}
        disabled={start.isPending}
        className="gap-1.5"
        title={t.viewAs.hintPerson}
      >
        <Eye className="size-3.5" />
        {t.viewAs.startPerson}
      </Button>
      {failed && <span className="text-[13px] text-destructive">{t.viewAs.startPersonError}</span>}
    </span>
  );
}
