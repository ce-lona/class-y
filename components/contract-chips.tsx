import type { ReactNode } from "react";
import { Check } from "lucide-react";
import type { BillingCheck, CheckKey } from "@/lib/contractWorkflow";
import { employmentTypeLabel } from "@/lib/employmentType";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

const B = t.contractBoard;

export type ChipTone = "neutral" | "ok" | "warn" | "err" | "link" | "open" | "ghost";

const toneClass: Record<ChipTone, string> = {
  neutral: "bg-muted text-foreground",
  ok: "bg-success-bg text-success",
  warn: "bg-warning-bg text-warning",
  err: "bg-destructive-bg text-destructive",
  link: "bg-link-500/15 text-link-600 dark:text-link-400",
  open: "border-[1.5px] border-dashed border-warning bg-transparent text-warning",
  ghost: "border border-border bg-transparent text-muted-foreground",
};

/** Kleiner, runder Status-/Info-Chip im Stil der Vertragsübersicht. */
export function Chip({
  tone = "neutral",
  className,
  children,
  ...props
}: {
  tone?: ChipTone;
  className?: string;
  children: ReactNode;
} & Omit<React.HTMLAttributes<HTMLSpanElement>, "className" | "children">) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        toneClass[tone],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/** Beschäftigungsart als Chip; ungeklärt als gestrichelter Warn-Chip. */
export function EmploymentChip({ type }: { type: string | null }) {
  if (!type) {
    return (
      <Chip tone="open" title={t.employmentType.unresolvedHint} data-testid="employment-type-unresolved">
        {t.contracts.employmentTypeUnresolved}
      </Chip>
    );
  }
  return <Chip>{employmentTypeLabel(type)}</Chip>;
}

export function SmallBusinessChip() {
  return (
    <Chip tone="ghost" title={B.smallBusinessTitle}>
      {B.smallBusiness}
    </Chip>
  );
}

export function formatRateAmount(amount: number): string {
  return new Intl.NumberFormat(intlLocale(), { style: "currency", currency: "EUR" }).format(
    Number(amount)
  );
}

export function rateModelLabel(model: string): string {
  return t.contracts.rateModels[model as keyof typeof t.contracts.rateModels] ?? model;
}

/** Fehlender/hinweisender Prüfpunkt als kurzer Chip-Text, z. B. „IBAN fehlt“. */
export function checkChipLabel(check: BillingCheck): string {
  if (check.key === "confirmation") {
    return check.state === "hint" ? B.chips.reconfirm : B.chips.notConfirmed;
  }
  return B.chips[check.key as Exclude<CheckKey, "confirmation">];
}

/** Segment-Balken: ein Segment je Prüfpunkt (grün erfüllt, rot fehlt, gelb Hinweis). */
export function CheckMeter({ checks, className }: { checks: BillingCheck[]; className?: string }) {
  if (checks.length === 0) return null;
  return (
    <div className={cn("flex gap-[3px]", className)} aria-hidden="true">
      {checks.map((c) => (
        <i
          key={c.key}
          className={cn(
            "h-[5px] max-w-6 flex-1 rounded-[3px]",
            c.state === "ok" ? "bg-success" : c.state === "missing" ? "bg-destructive" : "bg-warning"
          )}
        />
      ))}
    </div>
  );
}

/** Abrechnungsstand: Balken plus die offenen Punkte direkt als Chips. */
export function BillingChecksSummary({ checks }: { checks: BillingCheck[] }) {
  const open = checks.filter((c) => c.state !== "ok");
  return (
    <div className="space-y-1.5">
      <CheckMeter checks={checks} />
      {open.length === 0 ? (
        <Chip tone="ok">
          <Check className="size-3" />
          {B.billingComplete}
        </Chip>
      ) : (
        <div className="flex flex-wrap gap-1">
          {open.map((c) => (
            <Chip
              key={c.key}
              tone={c.state === "missing" ? "err" : "warn"}
              data-testid={c.key === "supplier" ? "supplier-number-missing" : undefined}
            >
              {checkChipLabel(c)}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}
