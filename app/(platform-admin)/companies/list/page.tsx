"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Building2, ChevronRight, Pin, Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AddressFields } from "@/components/address-fields";
import { CompanyBadge } from "@/components/app-shell/company-badge";
import { matchesSearch } from "@/components/list-toolbar";
import {
  ColumnFilter,
  FilterBar,
  ListCell,
  ListEmptyRow,
  ListRow,
  ListTable,
  ListTh,
  ReviewCard,
  ReviewRow,
  reviewLinkClass,
  useListFilters,
} from "@/components/list-page";
import { HintBadge, StatusTag, type HintTone } from "@/components/status-tag";
import { PlatformPage } from "@/components/platform/platform-page";
import { previousMonthInput } from "@/components/platform-invoices/pending-card";
import { useCompanyStore } from "@/store/companyStore";
import { useIsPlatformAdmin } from "@/hooks/useRoles";
import { useCompanies, useCreateCompany } from "@/hooks/useCompanies";
import { usePlatformCompanyOverview } from "@/hooks/usePlatformOverview";
import { useCorrectionRequests, usePlatformInvoiceOverview } from "@/hooks/usePlatformInvoices";
import { createCompanySchema, type CreateCompanyInput } from "@/lib/validators";
import { formatMonth } from "@/lib/billingExport";
import { fillTemplate, formatDateDE } from "@/lib/format";
import type { FilterColumn, FilterPreset, TagColor } from "@/lib/listFilters";
import type { Company } from "@/lib/companies";
import { t } from "@/i18n";

const L = t.listSchema.companies;

type CompanyStatus = "open" | "deletion" | "active";
const STATUS_VALUES: CompanyStatus[] = ["open", "deletion", "active"];
const STATUS_COLOR: Record<CompanyStatus, TagColor> = { open: "sand", deletion: "coral", active: "sage" };
const statusLabel: Record<CompanyStatus, string> = {
  open: L.statusOpen,
  deletion: L.statusDeletion,
  active: L.statusActive,
};

interface ReviewItem {
  key: string;
  companyId: string | null;
  name: string;
  tag: string;
  tone: HintTone;
  text: string;
  action: { label: string; href: string };
}

/**
 * Firmenliste (Plattform, /companies/list) im Listen-Schema: Prüf-Card mit den Prüfpunkten je Firma (Rechnungen
 * des Vormonats, ohne Preis, Korrekturwünsche, neu ohne Studio, Löschung), darunter Status-Pills,
 * Spaltenfilter für Ort und Status und die Liste aller Firmen (Angepinnte zuerst).
 */
export default function CompanyListPage() {
  const router = useRouter();
  const P = t.platformAdmin.home;
  const { data: isPlatformAdmin } = useIsPlatformAdmin();
  const enabled = !!isPlatformAdmin;
  const { data: companies, isLoading: companiesLoading } = useCompanies();
  const createCompany = useCreateCompany();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { data: stats } = usePlatformCompanyOverview(enabled);
  const invoiceMonth = previousMonthInput();
  const { data: invoiceRows } = usePlatformInvoiceOverview(enabled ? `${invoiceMonth}-01` : null);
  const { data: corrections } = useCorrectionRequests(undefined, enabled);
  const pins = useCompanyStore((s) => s.pinnedCompanyIds);
  const [search, setSearch] = useState("");
  const [monthAgo] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString());

  const all = companies ?? [];
  const openPoints = (id: string) => (stats?.[id]?.open_approvals ?? 0) + (stats?.[id]?.overdue_courses ?? 0);
  const statusOf = (c: Company): CompanyStatus =>
    c.deletion_scheduled_for ? "deletion" : openPoints(c.id) > 0 ? "open" : "active";

  const searched = all
    .filter((c) => matchesSearch(search, c.name, c.city))
    .sort(
      (a, b) =>
        Number(pins.includes(b.id)) - Number(pins.includes(a.id)) ||
        openPoints(b.id) - openPoints(a.id) ||
        a.name.localeCompare(b.name, "de"),
    );
  const columns: FilterColumn<Company>[] = [
    { key: "city", label: L.colCity, values: (c) => [c.city?.trim() || L.noCity] },
    {
      key: "status",
      label: L.colStatus,
      values: (c) => [statusOf(c)],
      options: STATUS_VALUES.map((v) => ({ value: v, label: statusLabel[v], color: STATUS_COLOR[v] })),
    },
  ];
  const presets: FilterPreset[] = STATUS_VALUES.map((v) => ({
    id: v,
    label: statusLabel[v],
    color: STATUS_COLOR[v],
    set: { status: [v] },
  }));
  const list = useListFilters({ rows: searched, columns, presets });

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateCompanyInput>({
    resolver: zodResolver(createCompanySchema),
    defaultValues: { country: "DE" },
  });

  async function onSubmit(values: CreateCompanyInput) {
    await createCompany.mutateAsync(values);
    reset({ country: "DE" });
    setDrawerOpen(false);
  }

  // Prüfpunkte (wie bisher in der Plattform-Übersicht), je Firma eine Zeile.
  const monthLabel = formatMonth(invoiceMonth);
  const nameOf = (id: string | null) => all.find((c) => c.id === id)?.name ?? "–";
  const pendingInvoices = (invoiceRows ?? []).filter((r) => !r.invoice_id);
  const items: ReviewItem[] = [
    ...pendingInvoices
      .filter((r) => !r.pricing_configured)
      .map((r) => ({
        key: `pricing-${r.company_id}`,
        companyId: r.company_id,
        name: r.company_name,
        tag: L.tagNoPricing,
        tone: "warn" as const,
        text: L.tagNoPricingText,
        action: { label: L.setPricing, href: `/companies/${r.company_id}` },
      })),
    ...(corrections ?? [])
      .filter((r) => r.status === "open")
      .map((r) => ({
        key: `correction-${r.id}`,
        companyId: r.company_id,
        name: nameOf(r.company_id),
        tag: L.tagCorrection,
        tone: "warn" as const,
        text: `„${r.message}“`,
        action: { label: L.toInvoices, href: "/platform-invoices" },
      })),
    ...pendingInvoices
      .filter((r) => r.pricing_configured)
      .map((r) => ({
        key: `invoice-${r.company_id}`,
        companyId: r.company_id,
        name: r.company_name,
        tag: L.tagInvoice,
        tone: "info" as const,
        text: fillTemplate(L.tagInvoiceText, { month: monthLabel }),
        action: { label: L.toInvoices, href: "/platform-invoices" },
      })),
    ...all
      .filter((c) => c.created_at >= monthAgo && stats && !stats[c.id]?.studio_count)
      .map((c) => ({
        key: `new-${c.id}`,
        companyId: c.id,
        name: c.name,
        tag: L.tagNoStudio,
        tone: "info" as const,
        text: L.tagNoStudioText,
        action: { label: L.open, href: `/companies/${c.id}` },
      })),
    ...all
      .filter((c) => c.deletion_scheduled_for)
      .map((c) => ({
        key: `deletion-${c.id}`,
        companyId: c.id,
        name: c.name,
        tag: fillTemplate(L.tagDeletion, { date: formatDateDE(c.deletion_scheduled_for!.slice(0, 10)) }),
        tone: "danger" as const,
        text: L.tagDeletionText,
        action: { label: L.open, href: `/companies/${c.id}` },
      })),
  ].filter((i) => matchesSearch(search, i.name));
  const reviewCompanies = new Set(items.map((i) => i.companyId ?? i.key)).size;

  return (
    <PlatformPage
      title={L.title}
      subtitle={L.subtitle}
      listWidth={1000}
      actions={
        <Button onClick={() => setDrawerOpen(true)} className="gap-1.5">
          <Plus className="size-4" />
          {t.companies.newTitle}
        </Button>
      }
    >
      <ReviewCard
        testId="companies-review"
        title={reviewCompanies === 1 ? L.reviewTitleOne : fillTemplate(L.reviewTitle, { count: reviewCompanies })}
        reason={L.reviewReason}
        expanded={search.trim() !== ""}
      >
        {items.map((i) => (
          <ReviewRow
            key={i.key}
            onOpen={() => router.push(i.action.href)}
            what={
              <span className="flex min-w-0 items-center gap-2.5">
                {i.companyId && (
                  <CompanyBadge id={i.companyId} name={i.name} className="size-6 rounded-md text-[10px]" />
                )}
                <span className="truncate font-semibold">{i.name}</span>
              </span>
            }
            who={<HintBadge tone={i.tone}>{i.tag}</HintBadge>}
            hint={<span className="truncate text-[13px] text-muted-foreground">{i.text}</span>}
            actions={
              <Link href={i.action.href} className={reviewLinkClass(true)}>
                {i.action.label}
              </Link>
            }
          />
        ))}
      </ReviewCard>

      <FilterBar
        list={list}
        search={search}
        onSearch={setSearch}
        searchPlaceholder={t.platformOverview.searchPlaceholder}
      />

      <ListTable minWidth={640} testId="companies-list">
        <colgroup>
          <col />
          <col className="w-[17%]" />
          <col className="w-[11%]" />
          <col className="w-[14%]" />
          <col className="w-[18%]" />
          <col className="w-[44px]" />
        </colgroup>
        <thead>
          <tr>
            <ListTh>{L.colCompany}</ListTh>
            <ListTh filter={<ColumnFilter list={list} column="city" />}>{L.colCity}</ListTh>
            <ListTh align="right">{L.colStudios}</ListTh>
            <ListTh align="right">{L.colTrainers}</ListTh>
            <ListTh filter={<ColumnFilter list={list} column="status" />}>{L.colStatus}</ListTh>
            <ListTh srOnly>{L.open}</ListTh>
          </tr>
        </thead>
        <tbody>
          {companiesLoading ? (
            <ListEmptyRow colSpan={6}>{t.common.loading}</ListEmptyRow>
          ) : all.length === 0 ? (
            <ListEmptyRow colSpan={6}>
              <Building2 className="mx-auto mb-2 size-8 text-muted-foreground/40" />
              {t.companies.empty}
            </ListEmptyRow>
          ) : list.filtered.length === 0 ? (
            <ListEmptyRow
              colSpan={6}
              onReset={() => {
                list.clear();
                setSearch("");
              }}
            />
          ) : (
            list.filtered.map((company) => {
              const s = stats?.[company.id];
              const status = statusOf(company);
              const n = openPoints(company.id);
              return (
                <ListRow key={company.id} onOpen={() => router.push(`/companies/${company.id}`)}>
                  <ListCell>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <CompanyBadge id={company.id} name={company.name} className="size-[30px] rounded-md text-[11px]" />
                      <Link
                        href={`/companies/${company.id}`}
                        className="truncate font-semibold text-foreground hover:text-primary"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {company.name}
                      </Link>
                      {pins.includes(company.id) && (
                        <Pin className="size-3.5 shrink-0 text-muted-foreground" aria-label={L.pinned} />
                      )}
                    </span>
                  </ListCell>
                  <ListCell className="text-muted-foreground">{company.city || "–"}</ListCell>
                  <ListCell align="right">{s?.studio_count ?? 0}</ListCell>
                  <ListCell align="right">{s?.trainer_count ?? 0}</ListCell>
                  <ListCell>
                    {status === "deletion" ? (
                      <HintBadge tone="danger">{L.statusDeletion}</HintBadge>
                    ) : status === "open" ? (
                      <HintBadge
                        tone="warn"
                        title={fillTemplate(P.openTitle, {
                          approvals: s?.open_approvals ?? 0,
                          overdue: s?.overdue_courses ?? 0,
                        })}
                      >
                        {fillTemplate(P.open, { count: n })}
                      </HintBadge>
                    ) : (
                      <StatusTag color={STATUS_COLOR.active}>{L.statusActive}</StatusTag>
                    )}
                  </ListCell>
                  <ListCell className="px-2 text-muted-foreground">
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </ListCell>
                </ListRow>
              );
            })
          )}
        </tbody>
      </ListTable>

      <Drawer
        open={drawerOpen}
        onClose={() => {
          reset({ country: "DE" });
          setDrawerOpen(false);
        }}
        title={t.companies.newTitle}
        description={t.companies.subtitle}
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">{t.companies.name}</Label>
            <Input id="name" {...register("name")} />
            {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
          </div>

          <AddressFields register={register} control={control} />

          {createCompany.isError && <p className="text-sm text-destructive">{t.companies.createError}</p>}

          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button type="submit" disabled={isSubmitting} className="flex-1 gap-1.5">
              <Plus className="size-4" />
              <span>{t.companies.create}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                reset({ country: "DE" });
                setDrawerOpen(false);
              }}
            >
              {t.common.cancel}
            </Button>
          </div>
        </form>
      </Drawer>
    </PlatformPage>
  );
}
