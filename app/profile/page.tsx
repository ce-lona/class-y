"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, Check, ChevronRight, FileText, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ContractStatusBadge,
  formatContractTerms,
  formatContractValidity,
} from "@/components/contract-status-badge";
import { useAuthStore } from "@/store/authStore";
import { useViewedPerson } from "@/hooks/useViewAs";
import { useConfirmCreditNoteConsent, useMyContracts, useRespondToContract } from "@/hooks/useContracts";
import { ContractAcceptanceDrawer } from "@/components/contract-acceptance-drawer";
import { EmploymentTypeRequestSection } from "@/components/employment-type-request";
import { useMyEmploymentTypeRequests } from "@/hooks/useEmploymentType";
import { ProfileMasterDataCard } from "@/components/profile/profile-master-data-card";
import { ProfileNotificationsCard } from "@/components/profile/profile-notifications-card";
import { Row, SectionHeading, countContractsNeedingAction } from "@/components/profile/profile-parts";
import type { MyContract } from "@/lib/contracts";
import { gapChecks } from "@/lib/contractWorkflow";
import { employmentTypeLabel, type EmploymentTypeChangeRequest } from "@/lib/employmentType";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

const M = t.myContracts;

/** Profil › Verträge: eine Card je Vertrag bzw. Firma, offene Angebote oben, frühere eingeklappt. */
function MyContractsColumn({ contracts, isLoading, isError }: {
  contracts: MyContract[] | undefined;
  isLoading: boolean;
  isError: boolean;
}) {
  const respond = useRespondToContract();
  const [accepting, setAccepting] = useState<MyContract | null>(null);
  const { data: employmentRequests } = useMyEmploymentTypeRequests();

  const offers = (contracts ?? []).filter((c) => c.status === "pending");
  const active = (contracts ?? []).filter((c) => c.status === "active");
  const earlier = (contracts ?? []).filter((c) => c.status === "ended" || c.status === "declined");
  const open = countContractsNeedingAction(contracts);

  return (
    <section id="contracts" className="min-w-0 scroll-mt-6">
      <SectionHeading icon={FileText} title={t.profileCards.contractsTitle}>
        {open > 0 && (
          <span
            className="rounded-full bg-warning-bg px-1.5 text-[11px] leading-[17px] font-bold text-warning"
            title={fillTemplate(t.profileCards.openCount, { count: open })}
          >
            {open}
          </span>
        )}
      </SectionHeading>

      {isLoading ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{t.common.loading}</p>
      ) : isError ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-destructive">{t.common.error}</p>
      ) : contracts && contracts.length > 0 ? (
        <div className="space-y-2.5">
          {(offers.length > 0 || active.length > 0) && (
            <ul className="space-y-2.5">
              {[...offers, ...active].map((c) => (
                <MyContractCard
                  key={c.id}
                  contract={c}
                  requests={employmentRequests ?? []}
                  busy={respond.isPending}
                  onAccept={() => setAccepting(c)}
                  onDecline={() => respond.mutate({ id: c.id, accept: false })}
                  onComplete={() => setAccepting(c)}
                />
              ))}
            </ul>
          )}
          {earlier.length > 0 && (
            <details
              className="group rounded-xl border border-border bg-card"
              data-testid="my-contracts-earlier"
            >
              <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-semibold text-muted-foreground hover:bg-muted/60 [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
                <span>{fillTemplate(M.earlier, { count: earlier.length })}</span>
              </summary>
              <ul className="divide-y divide-border border-t border-border">
                {earlier.map((c) => (
                  <li key={c.id} className="space-y-1 px-4 py-2.5 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{c.company_name}</span>
                      <ContractStatusBadge status={c.status} />
                    </div>
                    <p className="text-muted-foreground">
                      {formatContractTerms(c)} · {formatContractValidity(c)}
                    </p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-border bg-card p-4 text-sm text-muted-foreground">
          <FileText className="size-4 shrink-0 opacity-50" />
          <p>{t.contracts.myEmpty}</p>
        </div>
      )}

      {respond.isError && <p className="mt-2 text-sm text-destructive">{t.contracts.respondError}</p>}
      <ContractAcceptanceDrawer contract={accepting} onClose={() => setAccepting(null)} />
    </section>
  );
}

/** Offenes Angebot (dezent hervorgehoben, mit Annehmen/Ablehnen) oder aktiver Vertrag mit Checkliste. */
function MyContractCard({
  contract: c,
  requests,
  busy,
  onAccept,
  onDecline,
  onComplete,
}: {
  contract: MyContract;
  requests: EmploymentTypeChangeRequest[];
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onComplete: () => void;
}) {
  const confirmConsent = useConfirmCreditNoteConsent();
  const isOffer = c.status === "pending";
  const gaps = gapChecks(c.master_data_gaps).map((key) => t.contractBoard.drawer.checkLabels[key]);
  const amount = new Intl.NumberFormat(intlLocale(), { style: "currency", currency: "EUR" }).format(
    Number(c.rate_amount)
  );
  const model =
    t.contracts.rateModels[c.rate_model as keyof typeof t.contracts.rateModels] ?? c.rate_model;
  const startsLater = c.valid_from > new Date().toISOString().slice(0, 10);

  const checks: { ok: boolean; label: string; detail?: string; testId?: string }[] = isOffer
    ? []
    : [
        {
          ok: c.employment_type != null,
          label: c.employment_type != null ? M.checkEmployment : M.checkEmploymentMissing,
        },
        {
          ok: gaps.length === 0,
          label: gaps.length === 0 ? M.checkMasterData : M.checkMasterDataMissing,
          detail: gaps.length > 0 ? gaps.join(", ") : undefined,
          testId: gaps.length > 0 ? "my-contract-gaps" : undefined,
        },
        {
          ok: !!c.confirmed_at,
          label: M.checkConfirmed,
          detail: c.confirmed_at
            ? fillTemplate(t.creditNotes.confirmedAt, {
                date: new Date(c.confirmed_at).toLocaleDateString(intlLocale()),
              })
            : t.creditNotes.waitingConfirmation,
        },
      ];

  return (
    <li
      className={cn(
        "rounded-xl border pb-3",
        isOffer
          ? "border-warning/35 bg-[color-mix(in_srgb,var(--warning-bg)_60%,var(--card))]"
          : "border-border bg-card"
      )}
    >
      <div className="flex min-h-9 items-center gap-2 px-4 pt-2.5 pb-1">
        <h3 className="min-w-0 truncate text-sm font-bold">{c.company_name}</h3>
        <ContractStatusBadge status={c.status} />
      </div>

      <Row label={M.termEmployment} compact>
        <span className="text-sm font-semibold">{employmentTypeLabel(c.employment_type)}</span>
      </Row>
      <Row label={M.termRate} compact>
        <span className="text-sm font-semibold">
          {amount} {model}
        </span>
      </Row>
      <Row label={isOffer || startsLater ? M.termFrom : M.termSince} compact>
        <span className="text-sm font-semibold">{formatDateDE(c.valid_from)}</span>
        {c.valid_to && (
          <span className="text-xs text-muted-foreground">
            {fillTemplate(M.termUntil, { date: formatDateDE(c.valid_to) })}
          </span>
        )}
      </Row>

      <div className="space-y-2 px-4 pt-1.5">
        {isOffer && <p className="text-xs text-foreground/75">{M.offerNote}</p>}

        {isOffer && gaps.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg bg-card/70 px-2.5 py-2 text-[13px]">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
            <p data-testid="my-contract-gaps">
              <b className="text-warning">{M.missingTitle}</b> {gaps.join(", ")}. {M.missingOfferHint}{" "}
              <Link
                href="/profile"
                className="font-semibold text-link-600 underline-offset-2 hover:underline dark:text-link-400"
              >
                {M.toMasterData}
              </Link>
            </p>
          </div>
        )}

        {checks.length > 0 && (
          <ul className="space-y-1">
            {checks.map((check) => (
              <li key={check.label} className="flex items-start gap-2 text-[13px]">
                {check.ok ? (
                  <Check className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  <span
                    className="mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full bg-destructive text-[9px] font-bold text-white"
                    aria-hidden="true"
                  >
                    !
                  </span>
                )}
                <span className="min-w-0">
                  {check.label}
                  {check.detail && (
                    <span className="text-muted-foreground" data-testid={check.testId}>
                      {" "}
                      · {check.detail}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}

        {!isOffer && gaps.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-bg px-2.5 py-2 text-[13px]">
            <span className="min-w-0 flex-1">{M.missingActiveHint}</span>
            <Button size="sm" className="gap-1.5" onClick={onComplete}>
              <Pencil className="size-3.5" />
              <span>{t.creditNotes.completeAction}</span>
            </Button>
          </div>
        )}

        <EmploymentTypeRequestSection contract={c} requests={requests} />

        {c.credit_note_consent_source === "legacy_import" && (
          <div
            className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-bg px-2.5 py-2 text-[13px]"
            data-testid="legacy-consent"
          >
            <span>{t.billingBlocks.consent.legacyNotice}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={confirmConsent.isPending}
              onClick={() => confirmConsent.mutate(c.id)}
            >
              {t.billingBlocks.consent.confirm}
            </Button>
            {confirmConsent.isError && (
              <span className="text-destructive">{t.billingBlocks.errors.generic}</span>
            )}
          </div>
        )}

        {isOffer && (
          <div className="flex justify-end gap-2 pt-0.5">
            <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={onDecline}>
              <X className="size-3.5" />
              <span>{t.contracts.decline}</span>
            </Button>
            <Button size="sm" className="gap-1.5" disabled={busy} onClick={onAccept}>
              <Check className="size-3.5" />
              <span>{t.contracts.accept}</span>
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

function ProfileContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, isLoading: sessionLoading } = useAuthStore();
  const { data: myContracts, isLoading: contractsLoading, isError: contractsError } = useMyContracts();
  const hasContracts = (myContracts?.length ?? 0) > 0;
  // „Als Person ansehen“: E-Mail der Person, Push gilt nur fürs eigene Gerät und entfällt.
  const viewed = useViewedPerson();
  const email = viewed ? (viewed.viewed_email ?? undefined) : session?.user.email;
  // Alte Links auf den früheren Tab „Verträge“ springen zur Verträge-Spalte.
  const wantsContracts = searchParams.get("tab") === "contracts";

  useEffect(() => {
    if (!sessionLoading && !session) {
      router.replace("/login");
    }
  }, [sessionLoading, session, router]);

  useEffect(() => {
    if (wantsContracts && !contractsLoading) {
      document.getElementById("contracts")?.scrollIntoView({ block: "start" });
    }
  }, [wantsContracts, contractsLoading]);

  if (sessionLoading || !session) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col gap-5 px-4 py-6 sm:px-8 sm:py-8">
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.profilePage.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t.profileCards.subtitle}</p>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <ProfileMasterDataCard userEmail={email} showBilling={hasContracts} />
        <MyContractsColumn contracts={myContracts} isLoading={contractsLoading} isError={contractsError} />
        <ProfileNotificationsCard userEmail={email} showPush={hasContracts && !viewed} />
      </div>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-8">
          <p className="text-muted-foreground">{t.common.loading}</p>
        </div>
      }
    >
      <ProfileContent />
    </Suspense>
  );
}
