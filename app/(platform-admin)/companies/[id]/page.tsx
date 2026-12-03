"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Euro,
  FileText,
  FlaskConical,
  IdCard,
  MapPin,
  Pencil,
  Plus,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { AddressFields } from "@/components/address-fields";
import { CompanyBadge } from "@/components/app-shell/company-badge";
import { HeadingCount, KV, MiniCard, StatusPill, rowClass } from "@/components/platform/compact";
import { useAuthStore } from "@/store/authStore";
import { useCompanyStore } from "@/store/companyStore";
import { useIsPlatformAdmin } from "@/hooks/useRoles";
import { useCompany } from "@/hooks/useCompanies";
import { useStudios, useCreateStudio } from "@/hooks/useStudios";
import { useCompanyAdmins, useAddCompanyAdmin, useCreateTestAdmin } from "@/hooks/useCompanyAdmins";
import {
  useCompanyPlatformInvoices,
  useCompanyPlatformPricing,
  useCorrectionRequests,
} from "@/hooks/usePlatformInvoices";
import { useStartViewAs, useViewSession } from "@/hooks/useViewAs";
import {
  createStudioSchema,
  type CreateStudioInput,
  addCompanyAdminSchema,
  type AddCompanyAdminInput,
  createTestAdminSchema,
  type CreateTestAdminInput,
} from "@/lib/validators";
import { CompanyLogoCard } from "@/components/company-logo-card";
import { CompanyMasterDataCard } from "@/components/company-master-data-card";
import { CompanyPlatformPricingCard } from "@/components/platform-invoices/pricing-card";
import { CompanyOffboardingCard } from "@/components/privacy/company-offboarding-card";
import { CompanyPrivacyPanel } from "@/components/privacy/company-privacy-panel";
import { formatAddress } from "@/lib/address";
import { companyLegalName } from "@/lib/companies";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import { formatIban } from "@/lib/creditNotes";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { t } from "@/i18n";

const isDev = process.env.NODE_ENV === "development";
type Panel = "studio" | "master" | "privacy" | "pricing" | null;

/**
 * Plattform › Firma: alles auf einen Blick in drei Spalten (Team & Studios | Stammdaten &
 * Datenschutz | Preis & Rechnungen). Kompakte Karten; die großen Formulare öffnen erst bei Bedarf.
 */
export default function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const D = t.platformAdmin.company;
  const { session, isLoading: sessionLoading } = useAuthStore();
  const { data: isPlatformAdmin, isLoading: roleLoading, isError: roleError } = useIsPlatformAdmin();
  const { data: company, isLoading: companyLoading } = useCompany(id);
  const { data: studios, isLoading: studiosLoading } = useStudios(id);
  const createStudio = useCreateStudio(id);
  const { data: companyAdmins, isLoading: companyAdminsLoading } = useCompanyAdmins(id);
  const addCompanyAdmin = useAddCompanyAdmin(id);
  const createTestAdmin = useCreateTestAdmin(id);
  const { data: pricing, isLoading: pricingLoading } = useCompanyPlatformPricing(id);
  const { data: invoices } = useCompanyPlatformInvoices(id);
  const { data: corrections } = useCorrectionRequests(id);
  const { data: viewSession } = useViewSession(!!isPlatformAdmin);
  const startViewAs = useStartViewAs();
  const selectCompany = useCompanyStore((s) => s.selectCompany);
  const [panel, setPanel] = useState<Panel>(null);
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [adminSuccess, setAdminSuccess] = useState<string | null>(null);
  const [testAdminSuccess, setTestAdminSuccess] = useState<string | null>(null);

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

  const {
    register: registerAdmin,
    handleSubmit: handleSubmitAdmin,
    reset: resetAdmin,
    setError: setAdminError,
    formState: { errors: adminErrors, isSubmitting: isSubmittingAdmin },
  } = useForm<AddCompanyAdminInput>({ resolver: zodResolver(addCompanyAdminSchema) });

  const {
    register: registerTestAdmin,
    handleSubmit: handleSubmitTestAdmin,
    reset: resetTestAdmin,
    setError: setTestAdminError,
    formState: { errors: testAdminErrors, isSubmitting: isSubmittingTestAdmin },
  } = useForm<CreateTestAdminInput>({ resolver: zodResolver(createTestAdminSchema) });

  useEffect(() => {
    if (!sessionLoading && !session) router.replace("/login");
  }, [sessionLoading, session, router]);

  async function onSubmit(values: CreateStudioInput) {
    await createStudio.mutateAsync({ company_id: id, ...values });
    reset({ country: "DE" });
    setPanel(null);
  }

  async function onSubmitAdmin(values: AddCompanyAdminInput) {
    setAdminSuccess(null);
    try {
      const result = await addCompanyAdmin.mutateAsync(values.email);
      setAdminSuccess(result.invited ? t.companyAdmins.invited : t.companyAdmins.added);
      resetAdmin();
      setAddingAdmin(false);
    } catch (error) {
      console.error(error);
      const detail = error instanceof Error ? error.message : undefined;
      setAdminError("email", {
        message: detail ? `${t.companyAdmins.addError} (${detail})` : t.companyAdmins.addError,
      });
    }
  }

  async function onSubmitTestAdmin(values: CreateTestAdminInput) {
    setTestAdminSuccess(null);
    try {
      await createTestAdmin.mutateAsync(values);
      setTestAdminSuccess(t.companyAdmins.testAdminCreated);
      resetTestAdmin();
    } catch (error) {
      console.error(error);
      const detail = error instanceof Error ? error.message : undefined;
      setTestAdminError("email", {
        message: detail ? `${t.companyAdmins.testAdminError} (${detail})` : t.companyAdmins.testAdminError,
      });
    }
  }

  if (sessionLoading || roleLoading || companyLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  if (roleError) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center">
        <p className="text-destructive">{t.common.error}</p>
      </div>
    );
  }

  if (!isPlatformAdmin) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center">
        <p className="text-muted-foreground">{t.companies.unauthorized}</p>
      </div>
    );
  }

  const L = t.platformInvoices;
  const companyAddress = company ? formatAddress(company) : null;
  const studioCount = studios?.length ?? 0;
  const subtitle = [
    companyAddress,
    company ? fillTemplate(D.since, { date: formatDateDE(company.created_at.slice(0, 10)) }) : null,
    fillTemplate(studioCount === 1 ? D.studiosOne : D.studiosMany, { count: studioCount }),
  ]
    .filter(Boolean)
    .join(" · ");
  const dash = <span className="text-muted-foreground">–</span>;
  const openCorrections = new Set((corrections ?? []).filter((r) => r.status === "open").map((r) => r.invoice_id));
  const invoiceList = (invoices ?? []).filter((i) => i.kind === "invoice").slice(0, 6);
  const deletion = company?.deletion_scheduled_for;

  function openCompany() {
    selectCompany(id);
    router.push("/overview");
  }

  function viewAsAdmin() {
    selectCompany(id);
    startViewAs.mutate(id, { onSuccess: () => router.push("/overview") });
  }

  return (
    <div className="flex w-full max-w-[1480px] flex-1 flex-col gap-4 px-4 py-6 sm:px-8">
      <div>
        <Link
          href="/companies"
          className="mb-2 inline-flex items-center gap-1 text-[13.5px] font-semibold text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          <span>{D.back}</span>
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {company && <CompanyBadge id={company.id} name={company.name} className="size-10 rounded-[10px] text-[15px]" />}
            <div className="min-w-0">
              <h1 className="truncate font-heading text-2xl font-extrabold tracking-tight">{company?.name}</h1>
              <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!viewSession && (
              <Button variant="outline" onClick={viewAsAdmin} disabled={startViewAs.isPending} title={t.viewAs.hint}>
                {t.viewAs.start}
              </Button>
            )}
            <Button onClick={openCompany}>
              {D.open}
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {/* Team & Studios */}
        <div className="flex min-w-0 flex-col gap-3">
          <MiniCard
            icon={Users}
            title={t.companyAdmins.title}
            meta={companyAdmins?.length ? <HeadingCount value={companyAdmins.length} /> : undefined}
            action={
              !addingAdmin && (
                <Button size="sm" variant="ghost" className="text-primary" onClick={() => setAddingAdmin(true)}>
                  <UserPlus />
                  {D.invite}
                </Button>
              )
            }
          >
            {adminSuccess && <p className="mb-1 rounded-md bg-success-bg px-2.5 py-1.5 text-[12.5px] text-success">{adminSuccess}</p>}
            {companyAdminsLoading ? (
              <p className="py-2 text-muted-foreground">{t.common.loading}</p>
            ) : companyAdmins && companyAdmins.length > 0 ? (
              <ul>
                {companyAdmins.map((admin) => (
                  <li key={admin.user_id} className={rowClass}>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{admin.full_name || admin.email}</span>
                      {admin.full_name && (
                        <span className="block truncate text-[12.5px] text-muted-foreground">{admin.email}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-2 text-muted-foreground">{t.companyAdmins.empty}</p>
            )}

            {addingAdmin && (
              <form
                onSubmit={handleSubmitAdmin(onSubmitAdmin)}
                noValidate
                className="mt-2 flex flex-col gap-2 border-t border-border/60 pt-3"
              >
                <Label htmlFor="admin-email">{t.companyAdmins.email}</Label>
                <Input id="admin-email" type="email" autoFocus {...registerAdmin("email")} />
                {adminErrors.email && <p className="text-sm text-destructive">{adminErrors.email.message}</p>}
                <div className="flex gap-2">
                  <Button type="submit" size="sm" disabled={isSubmittingAdmin}>
                    {t.companyAdmins.add}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAddingAdmin(false)}>
                    {t.common.cancel}
                  </Button>
                </div>
              </form>
            )}

            {isDev && addingAdmin && (
              <div className="mt-3 rounded-lg border border-dashed border-border bg-background/60 p-3">
                <div className="mb-1 flex items-center gap-1.5">
                  <FlaskConical className="size-3.5 text-muted-foreground" />
                  <h3 className="text-sm font-semibold">{t.companyAdmins.testAdminTitle}</h3>
                </div>
                <p className="mb-2 text-xs text-muted-foreground">{t.companyAdmins.testAdminHint}</p>
                <form onSubmit={handleSubmitTestAdmin(onSubmitTestAdmin)} noValidate className="flex flex-col gap-2">
                  <Label htmlFor="test-admin-email" className="sr-only">
                    {t.companyAdmins.email}
                  </Label>
                  <Input
                    id="test-admin-email"
                    type="email"
                    placeholder={t.companyAdmins.email}
                    {...registerTestAdmin("email")}
                  />
                  {testAdminErrors.email && <p className="text-sm text-destructive">{testAdminErrors.email.message}</p>}
                  <Label htmlFor="test-admin-password" className="sr-only">
                    {t.auth.password}
                  </Label>
                  <PasswordInput
                    id="test-admin-password"
                    autoComplete="new-password"
                    placeholder={t.auth.password}
                    {...registerTestAdmin("password")}
                  />
                  {testAdminErrors.password && (
                    <p className="text-sm text-destructive">{testAdminErrors.password.message}</p>
                  )}
                  <Button type="submit" size="sm" variant="outline" disabled={isSubmittingTestAdmin}>
                    {t.companyAdmins.testAdminCreate}
                  </Button>
                </form>
                {testAdminSuccess && <p className="mt-2 text-sm text-success">{testAdminSuccess}</p>}
              </div>
            )}
          </MiniCard>

          <MiniCard
            icon={MapPin}
            title={t.studios.title}
            meta={studioCount ? <HeadingCount value={studioCount} /> : undefined}
            action={
              <Button size="sm" variant="ghost" className="text-primary" onClick={() => setPanel("studio")}>
                <Plus />
                {D.addStudio}
              </Button>
            }
          >
            {studiosLoading ? (
              <p className="py-2 text-muted-foreground">{t.common.loading}</p>
            ) : studios && studios.length > 0 ? (
              <ul>
                {studios.map((studio) => {
                  const addr = formatAddress(studio);
                  return (
                    <li key={studio.id} className={rowClass}>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{studio.name}</span>
                        {addr && <span className="block truncate text-[12.5px] text-muted-foreground">{addr}</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-2 text-muted-foreground">{t.studios.empty}</p>
            )}
          </MiniCard>
        </div>

        {/* Stammdaten & Datenschutz */}
        <div className="flex min-w-0 flex-col gap-3">
          <MiniCard
            icon={IdCard}
            title={D.masterData}
            action={
              <Button size="sm" variant="ghost" onClick={() => setPanel("master")} data-testid="company-master-edit">
                <Pencil />
                {D.edit}
              </Button>
            }
          >
            {company && (
              <div className="flex items-center gap-2.5 pt-0.5 pb-2">
                <CompanyBadge id={company.id} name={company.name} className="size-9 rounded-[9px] text-sm" />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {companyLegalName(company)}
                  </span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">{companyAddress || "–"}</span>
                </span>
              </div>
            )}
            <div className="border-t border-border/60">
              <KV label={D.invoiceEmail}>
                {company?.invoice_email ? (
                  <span className="rounded bg-muted px-1.5 py-px font-mono text-[12.5px]">{company.invoice_email}</span>
                ) : (
                  dash
                )}
              </KV>
              <KV label={D.tax}>{company?.vat_id || company?.tax_number || dash}</KV>
              <KV label={D.iban}>
                {company?.iban ? <span className="tabular-nums">{formatIban(company.iban)}</span> : dash}
              </KV>
              <KV label={D.studioCode}>
                {company?.studio_code ? <span className="font-mono">{company.studio_code}</span> : dash}
              </KV>
            </div>
          </MiniCard>

          <MiniCard
            icon={ShieldCheck}
            title={D.privacy}
            meta={deletion ? <StatusPill tone="bad">{t.privacy.offboarding.badge}</StatusPill> : undefined}
            action={
              <Button size="sm" variant="ghost" onClick={() => setPanel("privacy")}>
                {D.manage}
              </Button>
            }
          >
            <KV label={D.offboarding}>
              {deletion ? (
                <StatusPill tone="bad">{fillTemplate(D.deletionOn, { date: formatDateDE(deletion.slice(0, 10)) })}</StatusPill>
              ) : (
                <span className="text-muted-foreground">{D.noDeletion}</span>
              )}
            </KV>
            <p className="pt-1 text-[12.5px] text-muted-foreground">{deletion ? D.deletionHint : D.privacyHint}</p>
          </MiniCard>
        </div>

        {/* Preis & Rechnungen */}
        <div className="flex min-w-0 flex-col gap-3">
          <MiniCard
            icon={Euro}
            title={D.price}
            meta={!pricingLoading && !pricing ? <StatusPill tone="warn">{D.noPrice}</StatusPill> : undefined}
            action={
              <Button size="sm" variant="ghost" onClick={() => setPanel("pricing")}>
                <Pencil />
                {D.change}
              </Button>
            }
          >
            {pricingLoading ? (
              <p className="py-2 text-muted-foreground">{t.common.loading}</p>
            ) : pricing ? (
              <div>
                <KV label={D.baseFee}>
                  <b>{formatEuro(pricing.base_fee)}</b>
                </KV>
                <KV label={D.extraStudio}>{formatEuro(pricing.extra_studio_fee)}</KV>
                <KV label={D.freeStudiosFrom}>
                  {pricing.free_studios_from == null
                    ? D.noCap
                    : fillTemplate(D.freeStudiosFromValue, { n: pricing.free_studios_from })}
                </KV>
                <KV label={D.perFreelancer}>{formatEuro(pricing.freelancer_fee)}</KV>
                <KV label={D.perEmployee}>{formatEuro(pricing.employee_fee)}</KV>
                <KV label={D.billingStart}>{formatMonth(pricing.billing_start.slice(0, 7))}</KV>
                {pricing.discount_percent > 0 && (
                  <KV label={pricing.discount_label}>
                    {fillTemplate(pricing.discount_until ? D.discountUntil : D.discount, {
                      percent: pricing.discount_percent,
                      month: pricing.discount_until ? formatMonth(pricing.discount_until.slice(0, 7)) : "",
                    })}
                  </KV>
                )}
              </div>
            ) : (
              <p className="py-2 text-[12.5px] text-muted-foreground">{L.pricingNotConfigured}</p>
            )}
          </MiniCard>

          <MiniCard
            icon={FileText}
            title={D.invoices}
            action={
              <Link
                href="/platform-invoices"
                className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
              >
                {D.allInvoices}
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Link>
            }
          >
            {invoiceList.length === 0 ? (
              <p className="py-2 text-muted-foreground">{D.noInvoices}</p>
            ) : (
              <ul>
                {invoiceList.map((inv) => (
                  <li key={inv.id} className={rowClass}>
                    <span className="min-w-0 truncate">
                      <b className="tabular-nums">{inv.number}</b>{" "}
                      <span className="text-[12.5px] text-muted-foreground">{formatMonth(inv.period_month.slice(0, 7))}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="tabular-nums">{formatEuro(inv.total)}</span>
                      {openCorrections.has(inv.id) ? (
                        <StatusPill tone="warn">{D.correction}</StatusPill>
                      ) : inv.status === "paid" ? (
                        <StatusPill tone="ok">{L.statusPaid}</StatusPill>
                      ) : inv.status === "cancelled" ? (
                        <StatusPill tone="muted">{L.statusCancelled}</StatusPill>
                      ) : (
                        <StatusPill tone="muted">{L.statusIssued}</StatusPill>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </MiniCard>
        </div>
      </div>

      <Drawer
        open={panel === "studio"}
        onClose={() => {
          reset({ country: "DE" });
          setPanel(null);
        }}
        title={t.studios.create}
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">{t.studios.name}</Label>
            <Input id="name" {...register("name")} />
            {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
          </div>
          <AddressFields register={register} control={control} />
          {createStudio.isError && <p className="text-sm text-destructive">{t.studios.createError}</p>}
          <Button type="submit" disabled={isSubmitting} className="gap-1.5">
            <Plus className="size-4" />
            <span>{t.studios.create}</span>
          </Button>
        </form>
      </Drawer>

      <Drawer open={panel === "master"} onClose={() => setPanel(null)} title={D.masterData} className="max-w-3xl">
        {company && (
          <div className="flex flex-col gap-6">
            <CompanyMasterDataCard companyId={company.id} canEdit variant="platform" />
            <CompanyLogoCard companyId={company.id} canEdit variant="platform" />
          </div>
        )}
      </Drawer>

      <Drawer open={panel === "privacy"} onClose={() => setPanel(null)} title={D.privacy} className="max-w-3xl">
        {company && (
          <div className="flex flex-col gap-4">
            <CompanyPrivacyPanel companyId={company.id} companyName={company.name} />
            <CompanyOffboardingCard company={company} />
          </div>
        )}
      </Drawer>

      <Drawer open={panel === "pricing"} onClose={() => setPanel(null)} title={D.price} className="max-w-3xl">
        {company && <CompanyPlatformPricingCard companyId={company.id} />}
      </Drawer>
    </div>
  );
}
