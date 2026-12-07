"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, Check, ChevronRight, FileText, Landmark, Pencil, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ContractStatusBadge,
  formatContractTerms,
  formatContractValidity,
} from "@/components/contract-status-badge";
import { useAuthStore } from "@/store/authStore";
import { useViewedPerson } from "@/hooks/useViewAs";
import { useMyContracts, useRespondToContract } from "@/hooks/useContracts";
import { useContractFormats, useCourseTypeGroups } from "@/hooks/useCourseTypeGroups";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { formatsSummary } from "@/components/contract-formats";
import { ContractAcceptanceDrawer } from "@/components/contract-acceptance-drawer";
import { EmploymentTypeRequestSection } from "@/components/employment-type-request";
import { useMyEmploymentTypeRequests } from "@/hooks/useEmploymentType";
import { ProfileMasterDataCard } from "@/components/profile/profile-master-data-card";
import { ProfileNotificationsCard } from "@/components/profile/profile-notifications-card";
import { Row, SectionHeading, countContractsNeedingAction } from "@/components/profile/profile-parts";
import { needsCreditNoteReconsent, type MyContract } from "@/lib/contracts";
import { CREDIT_NOTE_CONSENT_VERSION } from "@/constants/billing";
import { gapChecks } from "@/lib/contractWorkflow";
import { employmentTypeLabel, type EmploymentTypeChangeRequest } from "@/lib/employmentType";
import { fillTemplate, formatDateDE, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useActingProfile } from "@/hooks/useProfile";
import { useMyBillingDetails } from "@/hooks/useCreditNotes";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { ProfileAppCard } from "@/components/profile/profile-app-card";
import { useHasMobileHeader } from "@/components/app-shell/mobile-header-actions";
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
  // „Neu zustimmen“ (Gutschriftverfahren Fassung 2) öffnet denselben Drawer im Zustimmungs-Modus.
  const [reconsent, setReconsent] = useState(false);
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
                  onAccept={() => {
                    setReconsent(false);
                    setAccepting(c);
                  }}
                  onDecline={() => respond.mutate({ id: c.id, accept: false })}
                  onComplete={() => {
                    setReconsent(false);
                    setAccepting(c);
                  }}
                  onReconsent={() => {
                    setReconsent(true);
                    setAccepting(c);
                  }}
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
      <ContractAcceptanceDrawer contract={accepting} reconsent={reconsent} onClose={() => setAccepting(null)} />
    </section>
  );
}

/** Offenes Angebot (dezent hervorgehoben, mit Annehmen/Ablehnen) oder aktiver Vertrag mit Checkliste. */
/** Formate aus der Vereinbarung (nur wenn eingeschränkt; leer = alle Formate, dann keine Zeile). */
function MyContractFormatsRow({ contract: c }: { contract: MyContract }) {
  const { data: formats } = useContractFormats([c.id]);
  const { data: groups } = useCourseTypeGroups(c.company_id);
  const { data: types } = useCourseTypes(c.company_id, { approvedOnly: true });
  const f = formats?.find((x) => x.contract_id === c.id);
  if (!f || (f.course_type_ids.length === 0 && f.group_ids.length === 0) || !types) return null;
  return (
    <Row label={t.formats.agreement.field} compact>
      <span className="text-sm font-semibold" data-testid="my-contract-formats">
        {formatsSummary({ courseTypeIds: f.course_type_ids, groupIds: f.group_ids }, types, groups ?? [])}
      </span>
    </Row>
  );
}

function MyContractCard({
  contract: c,
  requests,
  busy,
  onAccept,
  onDecline,
  onComplete,
  onReconsent,
}: {
  contract: MyContract;
  requests: EmploymentTypeChangeRequest[];
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onComplete: () => void;
  onReconsent: () => void;
}) {
  const isOffer = c.status === "pending";
  const [showConsentText, setShowConsentText] = useState(false);
  const reconsentNeeded = needsCreditNoteReconsent(c);
  const consentCurrent =
    c.employment_type === "freelancer" &&
    !!c.credit_note_consent_at &&
    (c.credit_note_consent_version ?? 1) >= CREDIT_NOTE_CONSENT_VERSION;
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
        ...(consentCurrent
          ? [
              {
                ok: true,
                label: fillTemplate(t.creditNotes.consentVersionCurrent, {
                  version: c.credit_note_consent_version ?? CREDIT_NOTE_CONSENT_VERSION,
                  date: new Date(c.credit_note_consent_at!).toLocaleDateString(intlLocale()),
                }),
                testId: "my-contract-consent",
              },
            ]
          : reconsentNeeded
            ? [{ ok: false, label: t.creditNotes.consentVersionOld, testId: "my-contract-consent" }]
            : []),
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

      {c.status === "active" && <MyContractFormatsRow contract={c} />}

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
                <span className="min-w-0" data-testid={check.detail ? undefined : check.testId}>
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

        {consentCurrent && c.credit_note_consent_text && (
          <div className="text-[13px]">
            <button
              type="button"
              className="font-semibold text-link-600 underline-offset-2 hover:underline dark:text-link-400"
              aria-expanded={showConsentText}
              onClick={() => setShowConsentText((v) => !v)}
            >
              {showConsentText ? t.creditNotes.consentHideText : t.creditNotes.consentShowText}
            </button>
            {showConsentText && (
              <p
                className="mt-1 rounded-lg bg-muted/50 px-2.5 py-2 text-xs whitespace-pre-line text-muted-foreground"
                data-testid="my-contract-consent-text"
              >
                {c.credit_note_consent_text}
              </p>
            )}
          </div>
        )}

        {reconsentNeeded && gaps.length === 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-bg px-2.5 py-2 text-[13px]">
            <span className="min-w-0 flex-1">{t.creditNotes.reconsentTitle}</span>
            <Button size="sm" className="gap-1.5" onClick={onReconsent} data-testid="my-contract-reconsent">
              <Pencil className="size-3.5" />
              <span>{t.creditNotes.reconsentAction}</span>
            </Button>
          </div>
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
  const hasMobileHeader = useHasMobileHeader();
  const narrow = useMediaQuery("(max-width: 767px)");
  const mobileList = hasMobileHeader && narrow;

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
    <div className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col gap-5 px-4 pt-4 pb-24 sm:px-8 sm:pt-8 md:pb-8">
      <div className={cn(hasMobileHeader && "max-md:hidden")}>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.profilePage.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t.profileCards.subtitle}</p>
      </div>

      {/* Handy: offenes Angebot oben, Stammdaten, Abrechnung und Vereinbarungen als Zeilen mit Sheet */}
      {mobileList && (
        <MobileProfileOverview
          email={email}
          hasContracts={hasContracts}
          contracts={myContracts}
          contractsLoading={contractsLoading}
          contractsError={contractsError}
        />
      )}

      <div className="grid items-start gap-5 lg:grid-cols-3">
        {!mobileList && <ProfileMasterDataCard userEmail={email} showBilling={hasContracts} />}
        {!mobileList && (
          <MyContractsColumn contracts={myContracts} isLoading={contractsLoading} isError={contractsError} />
        )}
        <ProfileNotificationsCard userEmail={email} hasContracts={hasContracts} viewed={!!viewed} />
        <ProfileAppCard />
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

type ProfileSheet = "master" | "billing" | "contracts" | null;

/**
 * Handy: Kopf mit Name, offene Angebote zuerst (der Zähler am Profil-Tab meint sie), darunter
 * „Meine Daten“ als Zeilen mit Kurzfassung; jede öffnet ein Sheet zum Ansehen und Bearbeiten.
 */
function MobileProfileOverview({
  email,
  hasContracts,
  contracts,
  contractsLoading,
  contractsError,
}: {
  email: string | undefined;
  hasContracts: boolean;
  contracts: MyContract[] | undefined;
  contractsLoading: boolean;
  contractsError: boolean;
}) {
  const P = t.profileCards;
  const [sheet, setSheet] = useState<ProfileSheet>(null);
  const { data: profile } = useActingProfile();
  const { data: details } = useMyBillingDetails();
  const offers = (contracts ?? []).filter((c) => c.status === "pending");
  const active = (contracts ?? []).filter((c) => c.status === "active");
  const gaps = active.some((c) => (c.master_data_gaps?.length ?? 0) > 0);
  const address = [
    [profile?.street, profile?.house_number].filter(Boolean).join(" "),
    profile?.city,
  ]
    .filter(Boolean)
    .join(", ");
  const rows: { key: Exclude<ProfileSheet, null>; icon: typeof User; title: string; summary: string; warn?: boolean }[] = [
    {
      key: "master",
      icon: User,
      title: P.masterTitle,
      summary: [profile?.phone, address].filter(Boolean).join(" · ") || "–",
    },
    {
      key: "billing",
      icon: Landmark,
      title: hasContracts ? P.billingGroup : t.profile.taxGroup,
      summary: [
        details?.iban ? `IBAN •••• ${details.iban.replace(/\s/g, "").slice(-4)}` : null,
        profile?.kleinunternehmer ? P.kleinunternehmer : P.regularTax,
      ]
        .filter(Boolean)
        .join(" · "),
      warn: gaps,
    },
    ...(contracts && contracts.length > 0
      ? [
          {
            key: "contracts" as const,
            icon: FileText,
            title: P.contractsTitle,
            summary: [
              active.map((c) => c.company_name).join(", "),
              offers.length > 0 ? fillTemplate(P.offersCount, { count: offers.length }) : null,
            ]
              .filter(Boolean)
              .join(" · "),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4" data-testid="profile-mobile">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary font-heading text-sm font-extrabold text-primary-foreground">
          {getInitials(profile?.full_name, email)}
        </span>
        <div className="min-w-0">
          <p className="truncate font-heading text-base font-extrabold">{profile?.full_name || email}</p>
          <p className="truncate text-sm text-muted-foreground">{email}</p>
        </div>
      </div>

      {offers.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => setSheet("contracts")}
          className="block w-full rounded-xl border border-warning/35 bg-[color-mix(in_srgb,var(--warning-bg)_60%,var(--card))] p-3.5 text-left"
          data-testid="profile-offer"
        >
          <span className="flex items-center justify-between gap-2">
            <span className="font-heading text-sm font-extrabold">{P.newOffer}</span>
            <ContractStatusBadge status={c.status} />
          </span>
          <span className="mt-1 block text-sm">
            {c.company_name} · {formatContractTerms(c)} · {formatContractValidity(c)}
          </span>
        </button>
      ))}

      <section>
        <h2 className="mb-1.5 px-0.5 text-xs font-bold tracking-wide text-muted-foreground uppercase">{P.myData}</h2>
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {rows.map(({ key, icon: Icon, title, summary, warn }) => (
            <li key={key}>
              <button
                type="button"
                onClick={() => setSheet(key)}
                className="flex w-full items-center gap-3 px-3.5 py-3 text-left"
                data-testid={`profile-row-${key}`}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-heading text-sm font-bold">{title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{summary}</span>
                </span>
                {warn && <span className="size-2 rounded-full bg-warning" aria-label={P.checkMissing} />}
                <ChevronRight className="size-4 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <BottomSheet open={sheet === "master"} onClose={() => setSheet(null)} title={P.masterTitle}>
        <ProfileMasterDataCard userEmail={email} showBilling={hasContracts} part="contact" bare />
      </BottomSheet>
      <BottomSheet
        open={sheet === "billing"}
        onClose={() => setSheet(null)}
        title={hasContracts ? P.billingGroup : t.profile.taxGroup}
      >
        <ProfileMasterDataCard userEmail={email} showBilling={hasContracts} part="billing" bare />
      </BottomSheet>
      <BottomSheet open={sheet === "contracts"} onClose={() => setSheet(null)} title={P.contractsTitle}>
        <MyContractsColumn contracts={contracts} isLoading={contractsLoading} isError={contractsError} />
      </BottomSheet>
    </div>
  );
}
