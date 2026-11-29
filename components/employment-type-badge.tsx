import { AlertTriangle, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { employmentTypeLabel } from "@/lib/employmentType";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n/de";

const E = t.employmentType;

/** Deutlicher Hinweis „Beschäftigungsart ungeklärt“ (keine Gutschrift, bis geklärt). */
export function EmploymentTypeUnresolvedBadge({ className }: { className?: string }) {
  return (
    <Badge
      className={cn("gap-1 bg-warning-bg font-semibold text-warning", className)}
      title={E.unresolvedHint}
      data-testid="employment-type-unresolved"
    >
      <AlertTriangle className="size-3" />
      <span>{E.unresolvedBadge}</span>
    </Badge>
  );
}

/** Offener Antrag der Trainer:in auf eine andere Beschäftigungsart. */
export function EmploymentTypeRequestedBadge({
  requestedType,
  className,
}: {
  requestedType: string;
  className?: string;
}) {
  return (
    <Badge
      className={cn("gap-1 bg-link-500/15 font-semibold text-link-600 dark:text-link-400", className)}
      title={fillTemplate(E.requestedBadgeTitle, { type: employmentTypeLabel(requestedType) })}
      data-testid="employment-type-requested"
    >
      <Clock className="size-3" />
      <span>{E.requestedBadge}</span>
    </Badge>
  );
}
