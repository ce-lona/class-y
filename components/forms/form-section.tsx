import type { LucideIcon } from "lucide-react";
import { Check } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Gemeinsames Formular-Layout: eine Karte mit Abschnitten, durch Linien getrennt.
 * Ab md steht der Abschnittstitel links (220px), die Felder rechts in einem 12er-Raster
 * mit begrenzter Breite. Mobil steht alles untereinander, das Raster hat dann 2 Spalten.
 */
export function FormSections({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("divide-y divide-border rounded-xl border border-border bg-card", className)}>
      {children}
    </div>
  );
}

export type SectionStatus = "required" | "complete";

export function FormSectionStatus({ status }: { status: SectionStatus }) {
  return status === "complete" ? (
    <span className="inline-flex items-center gap-1 rounded-md bg-success-bg px-1.5 text-xs font-semibold text-success">
      <Check className="size-3" />
      {t.forms.complete}
    </span>
  ) : (
    <span className="inline-flex items-center rounded-md bg-warning-bg px-1.5 text-xs font-semibold text-warning">
      {t.forms.required}
    </span>
  );
}

export function FormSection({
  icon: Icon,
  title,
  description,
  status,
  children,
  id,
}: {
  icon: LucideIcon;
  title: string;
  description?: React.ReactNode;
  status?: SectionStatus;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      className="grid gap-4 px-5 py-5 sm:px-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-8 md:py-6"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <Icon className="size-4" />
        </div>
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-heading text-[15px] leading-tight font-bold">
            {title}
            {status && <FormSectionStatus status={status} />}
          </h3>
          {description && <p className="mt-1 text-sm leading-snug text-muted-foreground">{description}</p>}
        </div>
      </div>
      <FormGrid>{children}</FormGrid>
    </section>
  );
}

/** 12er-Raster für Felder; mobil 2 Spalten. */
export function FormGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid max-w-[600px] grid-cols-2 content-start gap-x-3.5 gap-y-4 sm:grid-cols-12", className)}>
      {children}
    </div>
  );
}

/** Breite im 12er-Raster ab sm. Mobil volle Breite, mit `half` halbe Breite. */
export type FieldSpan = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12;
const spanClass: Record<FieldSpan, string> = {
  3: "sm:col-span-3",
  4: "sm:col-span-4",
  5: "sm:col-span-5",
  6: "sm:col-span-6",
  7: "sm:col-span-7",
  8: "sm:col-span-8",
  9: "sm:col-span-9",
  12: "sm:col-span-12",
};

export function fieldSpan(span: FieldSpan = 12, half = false) {
  return cn(half ? "col-span-1" : "col-span-2", spanClass[span]);
}

export function FormField({
  id,
  label,
  optional,
  hint,
  error,
  span = 12,
  half,
  className,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean;
  hint?: React.ReactNode;
  error?: string;
  span?: FieldSpan;
  half?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", fieldSpan(span, half), className)}>
      <Label htmlFor={id} className="min-w-0 gap-1.5 truncate">
        {label}
        {optional && <span className="font-normal text-muted-foreground">{t.forms.optional}</span>}
      </Label>
      {children}
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/** Fußzeile der Abschnitts-Karte: Status links, Aktionen rechts. Bleibt bei Änderungen unten sichtbar. */
export function FormFooter({
  dirty,
  message,
  children,
}: {
  dirty?: boolean;
  message?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-end gap-3 rounded-b-xl bg-card px-5 py-3.5 sm:px-6",
        dirty && "sticky bottom-0 z-10 bg-card/95 backdrop-blur",
      )}
    >
      <div className="mr-auto min-w-0 text-sm">
        {message ?? (dirty ? <span className="text-muted-foreground">{t.forms.unsaved}</span> : null)}
      </div>
      {children}
    </div>
  );
}

/** Seitenkopf über einem Abschnitts-Formular (Icon, Titel, Hinweis). */
export function FormHeader({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3.5">
      <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="font-heading text-lg font-bold">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Formular links, Vorschau rechts (ab xl nebeneinander, die Vorschau bleibt beim Scrollen stehen). */
export function FormWithPreview({ children, preview }: { children: React.ReactNode; preview?: React.ReactNode }) {
  if (!preview) return <>{children}</>;
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">{children}</div>
      <aside className="max-w-[420px] xl:sticky xl:top-4">{preview}</aside>
    </div>
  );
}

/** Schalter als Auswahlkarte (z. B. § 19 UStG), volle Breite im Raster. */
export function FormToggleCard({
  id,
  label,
  description,
  checked,
  ...props
}: {
  id: string;
  label: string;
  description?: React.ReactNode;
  checked: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "checked">) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "relative col-span-2 flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 transition-colors sm:col-span-12",
        "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
        checked
          ? "border-primary bg-primary-50 dark:border-primary-700 dark:bg-primary-900/30"
          : "border-border hover:border-primary-300 dark:hover:border-primary-700",
      )}
    >
      {/* Unsichtbar über der ganzen Karte statt sr-only: Klicks (auch aus Tests) treffen so direkt das Feld. */}
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-lg opacity-0 disabled:cursor-not-allowed"
        checked={checked}
        {...props}
      />
      <span
        aria-hidden
        className={cn(
          "relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors",
          "after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform",
          checked ? "bg-primary after:translate-x-4" : "bg-neutral-300 dark:bg-neutral-600",
        )}
      />
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        {description && <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>}
      </span>
    </label>
  );
}
