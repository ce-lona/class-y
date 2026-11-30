"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck, CalendarRange, Plus, Receipt, User } from "lucide-react";
import { isActive, type NavItem } from "@/components/app-shell/sidebar";
import { countContractsNeedingAction } from "@/components/profile/profile-parts";
import { useMyContracts } from "@/hooks/useContracts";
import { useMyBillingDocuments } from "@/hooks/useCreditNotes";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useLogCourseStore } from "@/store/logCourseStore";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const left: NavItem[] = [
  { href: "/courses", label: t.shell.bottomCourses, icon: CalendarCheck, exact: true },
  { href: "/courses/schedule", label: t.shell.bottomPlan, icon: CalendarRange },
];
const right: NavItem[] = [
  { href: "/courses/billing", label: t.shell.bottomBilling, icon: Receipt },
  { href: "/profile", label: t.shell.bottomProfile, icon: User },
];

/**
 * Mobile Bottom-Bar der Trainer:innen: Kurse, Plan, Plus (Kurs eintragen), Abrechnung, Profil.
 * Aktive Seite als türkise Pill hinter dem Icon; Zähler an Abrechnung (offene Belege) und Profil
 * (offene Vereinbarungen). Prototyp: design/prototypes/trainer-mobil.html.
 */
export function TrainerBottomBar() {
  const pathname = usePathname() ?? "";
  const openLogCourse = useLogCourseStore((s) => s.setOpen);
  const { data: myContracts } = useMyContracts();
  const openContracts = countContractsNeedingAction(myContracts);
  const { data: myDocuments } = useMyBillingDocuments();
  const openDocuments = (myDocuments ?? []).filter(
    (d) => (d.kind === "credit_note" || d.kind === "statement") && d.status === "open",
  ).length;
  const counts: Record<string, number> = { "/courses/billing": openDocuments, "/profile": openContracts };
  // „Als Person ansehen“ ist nur lesend: kein Kurs eintragen.
  const { viewingPerson } = useWorkspace();

  const link = (item: NavItem) => {
    const active = isActive(pathname, item);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex flex-col items-center gap-0.5 py-0.5 text-[11px] font-semibold",
          active ? "text-accent-foreground" : "text-muted-foreground",
        )}
      >
        <span
          className={cn(
            "relative grid h-7 w-12 place-items-center rounded-full transition-colors",
            active && "bg-accent",
          )}
        >
          <Icon className="size-5" strokeWidth={active ? 2.25 : 1.75} />
          {(counts[item.href] ?? 0) > 0 && (
            <span
              data-testid={`bottom-count-${item.href.split("/").pop()}`}
              className="absolute -top-1 right-0.5 rounded-full bg-warning-bg px-1 text-[10px] leading-[14px] font-bold text-warning"
            >
              {counts[item.href]}
            </span>
          )}
        </span>
        <span>{item.label}</span>
      </Link>
    );
  };

  return (
    <nav
      aria-label={t.shell.mainNav}
      data-testid="trainer-bottom-bar"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t border-border bg-card px-1.5 pt-1.5 pb-[max(env(safe-area-inset-bottom),10px)] md:hidden"
    >
      {left.map(link)}
      {/* Sitzt in der Leiste statt darüber; gesperrt deckend grau statt durchscheinend. */}
      <button
        type="button"
        onClick={() => openLogCourse(true)}
        aria-label={t.shell.trainerLogCourse}
        disabled={viewingPerson}
        title={viewingPerson ? t.viewAs.blockedPerson : undefined}
        className="mx-auto grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none"
      >
        <Plus className="size-6" />
      </button>
      {right.map(link)}
    </nav>
  );
}
