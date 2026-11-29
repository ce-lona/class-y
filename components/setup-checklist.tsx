"use client";

import { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { useStudios } from "@/hooks/useStudios";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useCompanyActiveSlots } from "@/hooks/useCoursePlans";
import { useCompanyContracts } from "@/hooks/useContracts";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n/de";

const hiddenKey = (companyId: string) => `class-y:setup-hidden:${companyId}`;

function readHidden(companyId: string): boolean {
  try {
    return window.localStorage.getItem(hiddenKey(companyId)) === "1";
  } catch {
    return false;
  }
}

/**
 * Einrichtungs-Checkliste für neue Companies (abgeleitet aus den Daten, nichts gespeichert außer
 * „Ausblenden“ in diesem Browser). Verschwindet, sobald alles erledigt ist.
 */
export function SetupChecklist({ company }: { company: ManagedCompany }) {
  const { data: studios, isLoading: l1 } = useStudios(company.id);
  const { data: courseTypes, isLoading: l2 } = useCourseTypes(company.id, { approvedOnly: true });
  const { data: slots, isLoading: l3 } = useCompanyActiveSlots(company.id, studios ?? []);
  const { data: contracts, isLoading: l4 } = useCompanyContracts(company.id);
  const [hidden, setHidden] = useState(() => readHidden(company.id));

  if (hidden || l1 || l2 || l3 || l4) return null;

  const steps = [
    {
      done: Boolean(company.street && company.postal_code && company.city),
      title: t.setup.address,
      hint: t.setup.addressHint,
      href: "/settings?section=company",
    },
    {
      done: (studios?.length ?? 0) > 0,
      title: t.setup.studios,
      hint: t.setup.studiosHint,
      href: "/settings?section=studios",
    },
    {
      done: (courseTypes?.length ?? 0) > 0,
      title: t.setup.courseTypes,
      hint: t.setup.courseTypesHint,
      href: "/settings?section=courseTypes",
    },
    { done: (slots?.length ?? 0) > 0, title: t.setup.plan, hint: t.setup.planHint, href: "/plans" },
    {
      done: (contracts ?? []).some((c) => c.status === "active" || c.status === "pending"),
      title: t.setup.trainers,
      hint: t.setup.trainersHint,
      href: "/team",
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  const nextIndex = steps.findIndex((s) => !s.done);

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="setup-checklist">
      <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
        <div>
          <h2 className="font-heading text-base font-bold">
            {fillTemplate(t.setup.title, { company: company.name })}
          </h2>
          <p className="text-[13px] text-muted-foreground">
            {fillTemplate(t.setup.progress, { done: doneCount, total: steps.length })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            try {
              window.localStorage.setItem(hiddenKey(company.id), "1");
            } catch {
              // ignore
            }
            setHidden(true);
          }}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          {t.setup.hide}
        </button>
      </div>
      <div className="px-4 pt-2 pb-1">
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <i
            className="block h-full rounded-full bg-primary"
            style={{ width: `${(doneCount / steps.length) * 100}%` }}
          />
        </div>
      </div>
      <ul>
        {steps.map((step, i) => (
          <li key={step.title} className="flex items-center gap-3 border-t border-border/60 px-4 py-2.5 first:border-t-0">
            <span
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full border-2",
                step.done ? "border-success bg-success text-white" : "border-border"
              )}
            >
              {step.done && <Check className="size-3.5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("font-bold", step.done && "text-muted-foreground line-through")}>{step.title}</p>
              <p className="text-[13px] text-muted-foreground">{step.hint}</p>
            </div>
            {!step.done && (
              <Link
                href={step.href}
                className={buttonVariants({ size: "sm", variant: i === nextIndex ? "default" : "outline" })}
              >
                {i === nextIndex ? t.setup.doNow : t.setup.open}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
