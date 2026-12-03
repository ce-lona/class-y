"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ChevronRight, Info, MapPin, Plus, X } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AddressFields } from "@/components/address-fields";
import { NoSearchResults, SearchInput, matchesSearch } from "@/components/list-toolbar";
import { useMyCompany } from "@/hooks/useCompanyAdmins";
import { useEffectiveCompanyPrices } from "@/hooks/usePlatformInvoices";
import { useStudios, useCreateStudio } from "@/hooks/useStudios";
import { useActiveCoursePlan, usePlanSlots } from "@/hooks/useCoursePlans";
import { createStudioSchema, type CreateStudioInput } from "@/lib/validators";
import { formatAddress } from "@/lib/address";
import { fillTemplate } from "@/lib/format";
import type { Studio } from "@/lib/studios";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

function PlanStatusBadge({ studioId }: { studioId: string }) {
  const { data: plan, isLoading } = useActiveCoursePlan(studioId);

  if (isLoading) return null;

  if (!plan) {
    return (
      <Badge className="gap-1.5 bg-warning-bg text-warning">
        <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
        <span>{t.studioAdmin.noActivePlan}</span>
      </Badge>
    );
  }

  const since = new Date(plan.valid_from).toLocaleDateString(intlLocale(), {
    day: "numeric",
    month: "short",
  });

  return (
    <Badge className="gap-1.5 bg-success-bg text-success">
      <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
      <span>
        {t.studioAdmin.activePlanSince} {since}
      </span>
    </Badge>
  );
}

function StudioTrainerCount({ studioId }: { studioId: string }) {
  const { data: plan } = useActiveCoursePlan(studioId);
  const { data: slots } = usePlanSlots(plan?.id);

  if (!plan || !slots || slots.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }

  const uniqueCount = new Set(slots.map((s) => s.trainer_id)).size;
  return <span className="font-medium text-foreground">{uniqueCount}</span>;
}

function StudioRow({ studio }: { studio: Studio }) {
  const router = useRouter();
  const addr = formatAddress(studio);
  const href = `/studios/${studio.id}`;
  return (
    <TableRow
      className="group cursor-pointer"
      onClick={(e) => {
        if (e.target instanceof Element && e.target.closest("a")) return;
        router.push(href);
      }}
    >
      <TableCell>
        <Link
          href={href}
          className="inline-flex items-center gap-2.5 font-semibold hover:text-primary"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
            <Building2 className="size-4" />
          </span>
          <span>{studio.name}</span>
        </Link>
      </TableCell>
      <TableCell className="text-muted-foreground">
        {addr ? (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0 text-muted-foreground/70" />
            <span>{addr}</span>
          </span>
        ) : (
          "—"
        )}
      </TableCell>
      <TableCell>
        <PlanStatusBadge studioId={studio.id} />
      </TableCell>
      <TableCell>
        <StudioTrainerCount studioId={studio.id} />
      </TableCell>
      <TableCell className="w-8 text-right">
        <Link
          href={href}
          tabIndex={-1}
          aria-hidden="true"
          className="inline-flex items-center justify-center rounded-md p-1 text-muted-foreground transition-colors group-hover:text-foreground"
        >
          <ChevronRight
            aria-hidden="true"
            className="size-4 transition-transform group-hover:translate-x-0.5"
          />
        </Link>
      </TableCell>
    </TableRow>
  );
}

/** Schmale Zeile für die rechte Spalte in Einstellungen › Firma (statt Tabelle). */
function StudioCompactRow({ studio }: { studio: Studio }) {
  const addr = formatAddress(studio);
  return (
    <Link
      href={`/studios/${studio.id}`}
      className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
        <Building2 className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate font-semibold group-hover:text-primary">{studio.name}</span>
        {addr && <span className="truncate text-sm text-muted-foreground">{addr}</span>}
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
          <PlanStatusBadge studioId={studio.id} />
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <StudioTrainerCount studioId={studio.id} />
            <span>{t.studioAdmin.trainerCount}</span>
          </span>
        </span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="mt-2 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
      />
    </Link>
  );
}

/**
 * Einstellungen › Studios (bisher eigene Seite /studios). `compact`: schmale Liste statt Tabelle
 * für die rechte Spalte in Einstellungen › Firma.
 */
export function StudiosSection({ compact = false }: { compact?: boolean } = {}) {
  const { data: company } = useMyCompany();
  const { data: studios, isLoading } = useStudios(company?.id ?? "");
  const isCompanyAdmin = company?.role === "company_admin";
  const prices = useEffectiveCompanyPrices(company?.id, isCompanyAdmin);
  const createStudio = useCreateStudio(company?.id ?? "");
  const [formOpen, setFormOpen] = useState(false);
  const [confirmValues, setConfirmValues] = useState<CreateStudioInput | null>(null);
  const [search, setSearch] = useState("");

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateStudioInput>({
    resolver: zodResolver(createStudioSchema),
    defaultValues: { country: "DE" },
  });

  // Nummer des neuen Studios; ab prices.freeStudiosFrom kostet es nichts mehr (Deckel).
  const newStudioNumber = (studios?.length ?? 0) + 1;
  const isFreeByCap = prices.freeStudiosFrom != null && newStudioNumber >= prices.freeStudiosFrom;
  const extraStudioPriced = isCompanyAdmin && newStudioNumber >= 2 && prices.extraStudioAmount > 0;
  const hasExtraStudioCost = extraStudioPriced && !isFreeByCap;
  const extraPriceNote = prices.note(prices.extraStudioList);

  useEffect(() => {
    if (!confirmValues) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setConfirmValues(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [confirmValues]);

  async function doCreate(values: CreateStudioInput) {
    if (!company) return;
    await createStudio.mutateAsync({ company_id: company.id, ...values });
    setConfirmValues(null);
    reset({ country: "DE" });
    setFormOpen(false);
  }

  async function onSubmit(values: CreateStudioInput) {
    if (!company) return;
    if (hasExtraStudioCost) {
      setConfirmValues(values);
      return;
    }
    await doCreate(values);
  }

  const visibleStudios =
    studios?.filter((studio) =>
      matchesSearch(search, studio.name, studio.city, studio.street, studio.postal_code)
    ) ?? [];

  return (
    <div>
      <div className={cn("flex flex-wrap items-start justify-between gap-4", compact ? "mb-3" : "mb-5")}>
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="font-heading text-lg font-bold tracking-tight">{t.studios.title}</h2>
            {studios && (
              <Badge variant="secondary" className="font-semibold">
                {studios.length}
              </Badge>
            )}
          </div>
          {!compact && <p className="mt-1 text-sm text-muted-foreground">{t.studios.subtitle}</p>}
        </div>

        {company?.role !== "coordinator" && (
          <Button
            onClick={() => setFormOpen(true)}
            variant={compact ? "outline" : "default"}
            size={compact ? "sm" : "default"}
            data-ro-block
            className="gap-1.5"
          >
            <Plus className="size-4" />
            <span>{t.studios.new}</span>
          </Button>
        )}
      </div>

      <Drawer
        open={formOpen}
        onClose={() => {
          setConfirmValues(null);
          reset({ country: "DE" });
          setFormOpen(false);
        }}
        title={t.studios.new}
        description={t.studios.subtitle}
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">{t.studios.name}</Label>
            <Input id="name" {...register("name")} />
            {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
          </div>

          <AddressFields register={register} control={control} />

          {hasExtraStudioCost && (
            <div
              data-testid="studio-extra-price-hint"
              className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            >
              <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
              <span>
                {fillTemplate(t.studios.extraStudioHint, { price: prices.extraStudio })}
                {extraPriceNote && ` ${extraPriceNote}`}
                {prices.freeStudiosFrom != null &&
                  ` ${fillTemplate(t.studios.extraStudioCapHint, { n: prices.freeStudiosFrom })}`}
              </span>
            </div>
          )}

          {extraStudioPriced && isFreeByCap && prices.freeStudiosFrom != null && (
            <div
              data-testid="studio-free-hint"
              className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            >
              <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
              <span>{fillTemplate(t.studios.extraStudioFreeHint, { n: prices.freeStudiosFrom })}</span>
            </div>
          )}

          {createStudio.isError && (
            <p className="text-sm text-destructive">{t.studios.createError}</p>
          )}

          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button type="submit" disabled={isSubmitting || createStudio.isPending} className="flex-1">
              {t.studios.create}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirmValues(null);
                reset({ country: "DE" });
                setFormOpen(false);
              }}
            >
              {t.common.cancel}
            </Button>
          </div>
        </form>
      </Drawer>

      {confirmValues && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !createStudio.isPending) setConfirmValues(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.studios.priceConfirmTitle}
            data-testid="studio-price-confirm"
            className="w-full max-w-[400px] rounded-2xl border border-border bg-card p-5 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="text-[15px] font-bold">{t.studios.priceConfirmTitle}</h3>
              <button
                type="button"
                aria-label={t.common.cancel}
                onClick={() => setConfirmValues(null)}
                disabled={createStudio.isPending}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                <X className="size-4" />
              </button>
            </div>
            <p className="mb-4 text-sm text-muted-foreground">
              {fillTemplate(t.studios.priceConfirmText, {
                name: confirmValues.name.trim(),
                price: prices.extraStudio,
              })}
              {extraPriceNote && ` ${extraPriceNote}`}
            </p>
            {createStudio.isError && (
              <p className="mb-3 text-sm text-destructive">{t.studios.createError}</p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={createStudio.isPending}
                onClick={() => setConfirmValues(null)}
              >
                {t.common.cancel}
              </Button>
              <Button
                type="button"
                disabled={createStudio.isPending}
                data-testid="studio-price-confirm-submit"
                onClick={() => void doCreate(confirmValues)}
              >
                {t.studios.priceConfirmSubmit}
              </Button>
            </div>
          </div>
        </div>
      )}

      {studios && studios.length > 1 && (
        <div className={cn("mb-4 flex", compact ? "[&>*]:w-full" : "justify-end")}>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t.studios.searchPlaceholder}
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {isLoading ? (
          <p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>
        ) : studios && studios.length > 0 && visibleStudios.length === 0 ? (
          <NoSearchResults onReset={() => setSearch("")} />
        ) : studios && studios.length > 0 && compact ? (
          <div className="divide-y divide-border">
            {visibleStudios.map((studio) => (
              <StudioCompactRow key={studio.id} studio={studio} />
            ))}
          </div>
        ) : studios && studios.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.studios.name}</TableHead>
                <TableHead>{t.studioAdmin.address}</TableHead>
                <TableHead>{t.studioAdmin.currentPlan}</TableHead>
                <TableHead>{t.studioAdmin.trainerCount}</TableHead>
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleStudios.map((studio) => (
                <StudioRow key={studio.id} studio={studio} />
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="flex flex-col items-center gap-2.5 p-10 text-center">
            <div className="flex size-11 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
              <Building2 className="size-5" />
            </div>
            <p className="font-medium">{t.studios.empty}</p>
            <p className="max-w-sm text-sm text-muted-foreground">{t.studios.emptyHint}</p>
          </div>
        )}
      </div>
    </div>
  );
}
