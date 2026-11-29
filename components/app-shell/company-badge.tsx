import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";

// Warme Pastelltöne je Company (Tokens `--company-1…8-bg/-fg` in app/globals.css, hell + dunkel),
// gewählt über einen Hash der ID.
const COLOR_COUNT = 8;

export function companyColor(id: string): { background: string; color: string } {
  let hash = 7;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 2147483647;
  const n = (hash % COLOR_COUNT) + 1;
  return { background: `var(--company-${n}-bg)`, color: `var(--company-${n}-fg)` };
}

/** Quadrat mit Initialen der Company (Company-Wechsler, Plattform-Übersicht). */
export function CompanyBadge({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      style={companyColor(id)}
      className={cn(
        "grid size-[30px] shrink-0 place-items-center rounded-lg font-heading text-xs font-bold",
        className,
      )}
    >
      {getInitials(name, name)}
    </span>
  );
}
