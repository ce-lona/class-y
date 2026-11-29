"use client";

import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useEndViewAs, useStartViewAs, useViewSession } from "@/hooks/useViewAs";
import { fillTemplate } from "@/lib/format";
import { intlLocale, t } from "@/i18n";

/** Leiste „Ansicht als Company-Admin · nur lesend · Beenden“, solange die Ansicht aktiv ist. */
export function ViewAsBar() {
  const { hasPlatformRole, myCompanies } = useWorkspace();
  const { data: session } = useViewSession(hasPlatformRole);
  const end = useEndViewAs();
  if (!session) return null;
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
        <b>{fillTemplate(t.viewAs.active, { company: name })}</b> · {fillTemplate(t.viewAs.until, { time: until })}
      </span>
      <Button size="sm" variant="outline" data-ro-allow onClick={() => end.mutate()} disabled={end.isPending}>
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
