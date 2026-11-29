import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/hooks/useWorkspace";

// Warme Pastelltöne je Company (Tokens `--company-1…8-bg/-fg` in app/globals.css, hell + dunkel).
// Grundlage ist ein Hash der ID; innerhalb der eigenen Companies wird bei Kollision der nächste
// freie Ton genommen (stabil sortiert nach ID), damit nebeneinander stehende Firmen sich unterscheiden.
const COLOR_COUNT = 8;

function hashIndex(id: string): number {
  let hash = 7;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 2147483647;
  return hash % COLOR_COUNT;
}

export function companyColorIndex(id: string, peerIds: readonly string[] = []): number {
  const ids = [...new Set([...peerIds, id])].sort();
  const taken = new Set<number>();
  for (const peer of ids) {
    let n = hashIndex(peer);
    if (taken.size < COLOR_COUNT) while (taken.has(n)) n = (n + 1) % COLOR_COUNT;
    taken.add(n);
    if (peer === id) return n;
  }
  return hashIndex(id);
}

export function companyColor(id: string, peerIds?: readonly string[]): { background: string; color: string } {
  const n = companyColorIndex(id, peerIds) + 1;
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
  const { myCompanies } = useWorkspace();
  return (
    <span
      aria-hidden="true"
      style={companyColor(id, myCompanies.map((c) => c.id))}
      className={cn(
        "grid size-[30px] shrink-0 place-items-center rounded-lg font-heading text-xs font-bold",
        className,
      )}
    >
      {getInitials(name, name)}
    </span>
  );
}
