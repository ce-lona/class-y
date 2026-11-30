"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Check, CheckCircle2, Download, Info, MessageSquare, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePdfPreview, type PdfPreviewItem } from "@/components/pdf-viewer";
import { InvoicedMonthNotice } from "@/components/platform-invoices/invoiced-month-notice";
import { IconAction, Modal, PdfIcon } from "@/components/billing/billing-ui";
import {
  ColumnFilter,
  FilterBar,
  ListCell,
  ListEmptyRow,
  ListRow,
  ListTable,
  ListTh,
  ReviewButton,
  ReviewCard,
  ReviewMeta,
  ReviewRow,
  reviewLinkClass,
  useListFilters,
} from "@/components/list-page";
import { matchesSearch } from "@/components/list-toolbar";
import { HintBadge, StatusTag } from "@/components/status-tag";
import {
  buildBillingDocumentPdfFile,
  buildBillingDraftPdfFile,
  downloadBillingDocumentCsv,
  downloadBillingDocumentPdf,
} from "@/components/billing/billing-pdf";
import { useContractBillingOptions } from "@/hooks/useBillingRules";
import {
  useBillingComments,
  useBillingDocuments,
  useBillingPreview,
  useBillingSettings,
  useIssueBillingDocuments,
  useResolveBillingComment,
} from "@/hooks/useCreditNotes";
import { useCompanyPlatformInvoices } from "@/hooks/usePlatformInvoices";
import { useStudioAdminPermissions } from "@/hooks/useStudioAdminPermissions";
import { canReadCompanyBilling, isBillingReadOnly } from "@/lib/billingAccess";
import { formatEuro, formatMonth, isMonthOpen, shiftMonth } from "@/lib/billingExport";
import type { ManagedCompany } from "@/lib/companyAdmins";
import {
  creditNoteErrorCode,
  type BillingComment,
  type BillingDocumentListItem,
  type BillingPreviewRow,
  type IssueResult,
} from "@/lib/creditNotes";
import { fillTemplate as fill, formatDateDE } from "@/lib/format";
import type { TagColor } from "@/lib/listFilters";
import { activeInvoiceForMonth } from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const B = t.billingPage;
const C = t.creditNotes;
const S = t.hints.billingSkip;
const LS = t.listSchema.billing;

type DocKind = "credit_note" | "statement";
type AdminReason = keyof typeof S.admin;
const ADMIN_REASONS = Object.keys(S.admin) as AdminReason[];
const isAdminReason = (reason: string): reason is AdminReason => (ADMIN_REASONS as string[]).includes(reason);
const skipLabel = (reason: string) => C.skipReasons[reason as keyof typeof C.skipReasons] ?? reason;

/** Teile wie „2 neu, 1 Korrektur“. */
function issueParts(fresh: number, changed: number): string {
  return [
    fresh > 0 ? fill(B.partNew, { count: fresh }) : null,
    changed > 0
      ? fill(changed === 1 ? B.partCorrection : B.partCorrections, {
          count: changed,
        })
      : null,
  ]
    .filter(Boolean)
    .join(", ");
}

type DocStatus = "open" | "correction_requested" | "approved" | "paid" | "cancelled";
const DOC_STATUSES: DocStatus[] = ["open", "correction_requested", "approved", "paid", "cancelled"];
/** Abrechnung: Offen=grau, Korrekturwunsch=sand, Freigegeben=salbei, Bezahlt=petrol; Storno ohne Farbe. */
const DOC_STATUS_COLOR: Record<DocStatus, TagColor | undefined> = {
  open: "gray",
  correction_requested: "sand",
  approved: "sage",
  paid: "petrol",
  cancelled: undefined,
};
const docStatusLabel: Record<DocStatus, string> = {
  open: B.status.open,
  correction_requested: B.status.correction_requested,
  approved: B.status.approved,
  paid: B.status.paid,
  cancelled: LS.tagCancelled,
};

/** Status-Tag eines erstellten Belegs (Punkt auf grauem Tag, Text wie bisher). */
export function DocumentTag({ doc, color }: { doc: BillingDocumentListItem; color?: TagColor }) {
  const tag = (label: string, title?: string) => (
    <StatusTag color={color} title={title}>
      {label}
    </StatusTag>
  );
  if (doc.kind === "cancellation") return tag(B.status.cancellation);
  if (doc.paid_at) return tag(B.status.paid);
  switch (doc.status) {
    case "open":
      return tag(B.status.open);
    case "correction_requested":
      return tag(B.status.correction_requested);
    case "approved":
      return tag(B.status.approved);
    case "auto_approved":
      return tag(B.status.auto_approved, B.status.autoApprovedHint);
    case "issued":
      return tag(B.status.issued);
    case "cancelled":
      return tag(B.status.cancelled);
    case "superseded":
      return tag(B.status.superseded);
  }
}

/**
 * Abrechnung › Freelancer bzw. › Angestellte (mit Tätigkeitsnachweisen) im Listen-Schema: eine Zeile
 * zum Stand des Monats, die gelbe Prüf-Card (Korrekturen, neu zu erstellen, bekommt noch nichts) mit
 * der Sammelaktion „Gutschriften erstellen“, darunter Filter und die Liste der erstellten Belege, und
 * `aside` (Überweisung bzw. Lohnliste) als eigene Card unter der Liste.
 *
 * Erstellen dürfen Company-Admins und Koordinator:innen mit dem Recht „Abrechnungen ausstellen“;
 * die Buchhaltung sieht Belege mit Beträgen und lädt PDFs, ohne Aktionen.
 */
export function BillingDocumentsBoard({
  company,
  month,
  kind,
  aside,
}: {
  company: ManagedCompany;
  month: string;
  kind: DocKind;
  aside: ReactNode;
}) {
  const isCredit = kind === "credit_note";
  const readOnly = isBillingReadOnly(company.role);
  const isAdmin = company.role === "company_admin";
  const { data: settings } = useBillingSettings(readOnly ? undefined : company.id);
  const { data: permissions } = useStudioAdminPermissions(isAdmin || readOnly ? undefined : company.id);
  const canIssue = !readOnly && (isAdmin || permissions?.billing === "allowed");
  const monthOpen = isMonthOpen(month);

  const preview = useBillingPreview({
    companyId: company.id,
    month,
    enabled: !!settings && canIssue,
  });
  const documents = useBillingDocuments(company.id, month);
  const comments = useBillingComments(company.id, month, !readOnly);
  const issue = useIssueBillingDocuments(company.id);
  const resolve = useResolveBillingComment(company.id);
  const { data: billingOptions } = useContractBillingOptions(company.id, isAdmin && isCredit);
  const { data: platformInvoices } = useCompanyPlatformInvoices(
    canReadCompanyBilling(company.role) ? company.id : undefined,
  );
  const invoicedBy = activeInvoiceForMonth(platformInvoices, month);
  const pdfPreview = usePdfPreview();
  const [confirming, setConfirming] = useState(false);
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<IssueResult | null>(null);
  const [actionError, setActionError] = useState(false);

  const rows = useMemo(() => (preview.data ?? []).filter((r) => r.kind === kind), [preview.data, kind]);
  const skipped = rows.filter((r) => r.skip_reasons.length > 0);
  const ok = rows.filter((r) => r.skip_reasons.length === 0);
  const changed = ok.filter((r) => r.change === "changed");
  const fresh = ok.filter((r) => r.change === "new");

  const docs = useMemo(
    () =>
      (documents.data ?? []).filter((d) =>
        isCredit ? d.kind === "credit_note" || d.kind === "cancellation" : d.kind === "statement",
      ),
    [documents.data, isCredit],
  );
  const openComments = useMemo(() => {
    const byDoc = new Map<string, BillingComment[]>();
    for (const c of comments.data ?? []) {
      if (c.resolved_at) continue;
      byDoc.set(c.document_id, [...(byDoc.get(c.document_id) ?? []), c]);
    }
    return byDoc;
  }, [comments.data]);

  const withoutSupplier = isCredit
    ? Array.from(
        new Set(
          ok
            .filter(
              (r) =>
                Number(r.gross) > 0 &&
                (billingOptions ?? []).some((o) => o.trainer_id === r.trainer_id) &&
                !(billingOptions ?? []).some((o) => o.trainer_id === r.trainer_id && !!o.supplier_number?.trim()),
            )
            .map((r) => r.trainer_name),
        ),
      )
    : [];

  const lastIssue = docs.reduce<string | null>(
    (max, d) => (max == null || d.issue_date > max ? d.issue_date : max),
    null,
  );
  const runDate = settings ? `${shiftMonth(month, 1).slice(0, 8)}${String(settings.run_day).padStart(2, "0")}` : null;
  const statusLine = [
    lastIssue
      ? fill(isCredit ? B.createdAt : B.statementsCreatedAt, {
          date: formatDateDE(lastIssue),
        })
      : isCredit
        ? B.notBilled
        : B.noStatements,
    settings
      ? settings.mode === "scheduled"
        ? lastIssue
          ? B.modeScheduledDone
          : fill(B.modeScheduled, { date: formatDateDE(runDate!) })
        : B.modeManual
      : null,
    settings
      ? settings.review_days === 1
        ? B.reviewDaysOne
        : fill(B.reviewDays, { days: settings.review_days })
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Eine Sammelaktion erstellt neue Belege und Korrekturen zusammen (wie der Lauf am Stichtag).
  const parts = issueParts(fresh.length, changed.length);
  const onlyCorrections = fresh.length === 0 && changed.length > 0;

  async function onIssue() {
    setConfirming(false);
    setResult(null);
    try {
      setResult(await issue.mutateAsync({ month, kind }));
    } catch {
      // Fehler unten
    }
  }

  async function run(action: () => Promise<unknown>) {
    setActionError(false);
    try {
      await action();
    } catch {
      setActionError(true);
    }
  }

  const docItems = useMemo<PdfPreviewItem[]>(
    () =>
      docs
        .filter((d) => d.can_view_amounts)
        .map((d) => ({
          id: `billing-document:${d.id}`,
          title: `${C.kind[d.kind]} ${d.number ?? fill(C.version, { version: d.version })}`,
          subtitle: [d.trainer_name, formatMonth(month)].filter(Boolean).join(" · "),
          load: () => buildBillingDocumentPdfFile(d.id, d.trainer_name),
        })),
    [docs, month],
  );
  const draftItems: PdfPreviewItem[] = [...changed, ...fresh].map((r) => ({
    id: `billing-draft:${r.trainer_id}:${r.kind}:${r.purpose}:${month}:${r.gross}`,
    title: fill(B.draftTitle, { kind: C.kind[r.kind], name: r.trainer_name }),
    subtitle: formatMonth(month),
    load: () =>
      buildBillingDraftPdfFile({
        companyId: company.id,
        logoPath: company.logo_path,
        month,
        trainerId: r.trainer_id,
        trainerName: r.trainer_name,
        kind: r.kind,
        purpose: r.purpose,
      }),
  }));
  const draftKey = (r: BillingPreviewRow) => `billing-draft:${r.trainer_id}:${r.kind}:${r.purpose}:${month}:${r.gross}`;
  const draftButton = (r: BillingPreviewRow) => (
    <IconAction
      label={B.draftPreview}
      onClick={() =>
        pdfPreview.open(
          draftItems,
          draftItems.findIndex((i) => i.id === draftKey(r)),
        )
      }
      testId="draft-preview"
    >
      <PdfIcon />
    </IconAction>
  );

  // Firmen-Admins öffnen die Person direkt im Personen-Panel (dort auch Stammdaten ergänzen);
  // die Kurskoordination landet in der Vertragsübersicht, fehlende Stammdaten ergänzt die Person selbst.
  const fixLink = (r: BillingPreviewRow, reason: AdminReason | undefined) => {
    if (isAdmin) return `/team?person=${encodeURIComponent(r.trainer_id)}`;
    if (!reason || company.role !== "coordinator") return null;
    const todo = reason !== "course_without_contract" && reason !== "no_active_contract";
    return todo ? "/trainers?group=todo" : "/trainers";
  };

  const kuMark = (r: BillingPreviewRow) =>
    r.kind === "credit_note" && r.kleinunternehmer ? (
      <small className="ml-1 font-normal text-muted-foreground">§ 19</small>
    ) : null;

  const contentLine = (r: BillingPreviewRow) =>
    [
      r.purpose === "coordination"
        ? B.coordination
        : r.course_count === 1
          ? B.coursesOne
          : fill(B.courses, { count: r.course_count }),
      r.extras?.provision ? B.provision : null,
      r.purpose !== "coordination" && r.extras?.coordination?.length ? B.coordination : null,
    ]
      .filter(Boolean)
      .join(" · ");

  const issueButton =
    fresh.length + changed.length > 0 ? (
      <ReviewButton
        primary
        disabled={monthOpen || issue.isPending || !settings?.billing_address_complete}
        disabledReason={
          issue.isPending ? null : monthOpen ? B.monthOpen : !settings?.billing_address_complete ? t.hints.issueNoAddress : null
        }
        onClick={() => setConfirming(true)}
        data-testid="issue-billing-documents"
      >
        <Send />
        <span>
          {issue.isPending ? C.issuing : fill(isCredit ? LS.issueAllCredit : LS.issueAllStatements, { parts })}
        </span>
      </ReviewButton>
    ) : null;

  const nameWithMark = (r: BillingPreviewRow) => (
    <span className="font-semibold">
      {r.trainer_name}
      {kuMark(r)}
    </span>
  );

  // Prüf-Card: Korrekturen, neu zu erstellen, bekommt noch nichts (blockiert). Die Suche filtert mit,
  // die Sammelaktion erstellt trotzdem alles.
  const found = (r: BillingPreviewRow) => matchesSearch(search, r.trainer_name);
  const reviewRows = [
    ...changed.filter(found).map((r) => (
      <ReviewRow
        key={`changed-${r.trainer_id}-${r.purpose}`}
        testId="billing-preview-row"
        what={
          <>
            {nameWithMark(r)}
            {r.changed_lines > 0 && (
              <ReviewMeta>
                {r.changed_lines === 1 ? B.changedLinesOne : fill(B.changedLines, { count: r.changed_lines })}
              </ReviewMeta>
            )}
          </>
        }
        who={<HintBadge tone="warn">{LS.tagCorrection}</HintBadge>}
        hint={
          <span className="truncate text-[13px] text-muted-foreground tabular-nums">
            {r.current_gross != null && <>{formatEuro(Number(r.current_gross))} → </>}
            <span className="font-semibold text-foreground">{formatEuro(Number(r.gross))}</span>
            {r.current_number && (
              <> · {fill(isCredit ? B.replacesStorno : B.replaces, { number: r.current_number })}</>
            )}
          </span>
        }
        actions={draftButton(r)}
      />
    )),
    ...fresh.filter(found).map((r) => (
      <ReviewRow
        key={`fresh-${r.trainer_id}-${r.purpose}`}
        testId="billing-preview-row"
        what={
          <>
            {nameWithMark(r)}
            <ReviewMeta>{contentLine(r)}</ReviewMeta>
          </>
        }
        who={<HintBadge tone="info">{LS.tagFresh}</HintBadge>}
        hint={
          <span className="truncate text-[13px] font-semibold tabular-nums">{formatEuro(Number(r.gross))}</span>
        }
        actions={draftButton(r)}
      />
    )),
    ...skipped.filter(found).map((r) => {
      const href = fixLink(r, r.skip_reasons.find(isAdminReason));
      return (
        <ReviewRow
          key={`skipped-${r.trainer_id}-${r.purpose}`}
          testId="billing-preview-row"
          what={<span className="font-semibold">{r.trainer_name}</span>}
          who={<HintBadge tone="warn">{skipLabel(r.skip_reasons[0])}</HintBadge>}
          hint={
            r.skip_reasons.length > 1 ? (
              <span className="truncate text-[13px] text-muted-foreground">
                {r.skip_reasons.slice(1).map(skipLabel).join(", ")}
              </span>
            ) : null
          }
          actions={
            href ? (
              <Link href={href} className={reviewLinkClass(true)}>
                {B.fix} ›
              </Link>
            ) : (
              <span className="px-2 text-xs text-muted-foreground">{B.fixProfile}</span>
            )
          }
        />
      );
    }),
  ];
  const reviewCount = reviewRows.length;

  const docStatusValue = (d: BillingDocumentListItem): DocStatus => {
    if (d.kind === "cancellation") return "cancelled";
    if (d.paid_at) return "paid";
    switch (d.status) {
      case "open":
        return "open";
      case "correction_requested":
        return "correction_requested";
      case "approved":
      case "auto_approved":
      case "issued":
        return "approved";
      default:
        return "cancelled";
    }
  };

  const searchedDocs = docs.filter((d) => matchesSearch(search, d.trainer_name, d.number));
  const statusOptions = DOC_STATUSES.map((v) => ({ value: v, label: docStatusLabel[v], color: DOC_STATUS_COLOR[v] }));
  const list = useListFilters({
    rows: searchedDocs,
    columns: [{ key: "status", label: LS.colStatus, values: (d) => [docStatusValue(d)], options: statusOptions }],
    presets: DOC_STATUSES.map((v) => ({
      id: v,
      label: docStatusLabel[v],
      color: DOC_STATUS_COLOR[v],
      set: { status: [v] },
      hideEmpty: v === "cancelled",
    })),
  });

  const issueErrorKey = issue.isError ? (creditNoteErrorCode(issue.error) as keyof typeof C.errors) : null;
  const skippedText = isCredit
    ? skipped.length === 1
      ? B.checkSkippedOne
      : fill(B.checkSkipped, { count: skipped.length })
    : skipped.length === 1
      ? B.checkSkippedStatementsOne
      : fill(B.checkSkippedStatements, { count: skipped.length });

  return (
    <div className="space-y-5">
      <InvoicedMonthNotice invoice={invoicedBy} showLink={isAdmin} />

      {/* Stand des Monats: eine Zeile unter dem Kopf, Prüfpunkte nur als kurze Hinweise */}
      <section className="space-y-1.5 text-sm" data-testid="billing-month-head">
        <p className="text-muted-foreground" data-testid={monthOpen ? "billing-month-open" : undefined}>
          <b className="font-semibold text-foreground">{formatMonth(month)}</b> · {monthOpen ? B.monthOpen : statusLine}
        </p>
        {readOnly ? (
          <p className="flex items-start gap-2 text-muted-foreground" data-testid="billing-read-only">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" />
            {C.bookkeeperReadOnly}
          </p>
        ) : !canIssue ? (
          <p className="flex items-start gap-2 text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" />
            {C.coordinatorNoButton}
          </p>
        ) : (
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" data-testid="billing-checks">
            {settings?.billing_address_complete ? (
              <span className="inline-flex items-center gap-1.5 text-success">
                <CheckCircle2 className="size-3.5" />
                {B.checkAddressOk}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-destructive">
                <AlertTriangle className="size-3.5" />
                {B.checkAddressMissing}
                <Link href="/settings?section=company#company-address" className="font-semibold underline">
                  {C.checkAddressLink}
                </Link>
              </span>
            )}
            {isCredit && isAdmin && (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5",
                  withoutSupplier.length ? "text-warning" : "text-success",
                )}
                data-testid={withoutSupplier.length ? "checklist-supplier-missing" : undefined}
              >
                {withoutSupplier.length ? (
                  <AlertTriangle className="size-3.5" />
                ) : (
                  <CheckCircle2 className="size-3.5" />
                )}
                {withoutSupplier.length
                  ? fill(B.checkSupplierMissing, {
                      names: withoutSupplier.join(", "),
                    })
                  : B.checkSupplierOk}
              </span>
            )}
            {skipped.length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-warning" data-testid="checklist-skipped">
                <AlertTriangle className="size-3.5" />
                {skippedText}
              </span>
            )}
          </div>
        )}
        {result && (
          <p className="flex items-center gap-2 font-medium text-success">
            <CheckCircle2 className="size-4 shrink-0" />
            {fill(isCredit ? B.issuedCredit : B.issuedStatements, {
              ...result,
            })}
          </p>
        )}
        {issueErrorKey && <p className="text-destructive">{C.errors[issueErrorKey]}</p>}
      </section>

      {canIssue && preview.isError && <p className="text-sm text-destructive">{t.common.error}</p>}
      {canIssue && (
        <ReviewCard
          testId="billing-review"
          title={
            isCredit
              ? reviewCount === 1
                ? LS.reviewTitleCreditOne
                : fill(LS.reviewTitleCredit, { count: reviewCount })
              : reviewCount === 1
                ? LS.reviewTitleStatementsOne
                : fill(LS.reviewTitleStatements, { count: reviewCount })
          }
          reason={formatMonth(month)}
          actions={issueButton}
          expanded={search.trim() !== ""}
        >
          {reviewRows}
        </ReviewCard>
      )}

      <FilterBar
        list={list}
        pillsLabel={LS.colStatus}
        search={search}
        onSearch={setSearch}
        searchPlaceholder={LS.searchPlaceholder}
      />

      <ListTable minWidth={720} testId="billing-created">
        <colgroup>
          <col className="w-[38%]" />
          <col className="w-[22%]" />
          <col className="w-[17%]" />
          <col className="w-[12%]" />
          <col className="w-[130px]" />
        </colgroup>
        <thead>
          <tr>
            <ListTh>{LS.colPerson}</ListTh>
            <ListTh>{LS.colNumber}</ListTh>
            <ListTh filter={<ColumnFilter list={list} column="status" />}>{LS.colStatus}</ListTh>
            <ListTh align="right">{LS.colAmount}</ListTh>
            <ListTh srOnly>{LS.colActions}</ListTh>
          </tr>
        </thead>
        <tbody>
          {documents.isLoading ? (
            <ListEmptyRow colSpan={5}>{t.common.loading}</ListEmptyRow>
          ) : documents.isError ? (
            <ListEmptyRow colSpan={5}>
              <span className="text-destructive">{t.common.error}</span>
            </ListEmptyRow>
          ) : list.filtered.length === 0 ? (
            docs.length === 0 ? (
              <ListEmptyRow colSpan={5}>{isCredit ? B.createdNone : B.createdNoneStatements}</ListEmptyRow>
            ) : (
              <ListEmptyRow
                colSpan={5}
                onReset={() => {
                  list.clear();
                  setSearch("");
                }}
              />
            )
          ) : (
            list.filtered.map((d) => {
              const open = openComments.get(d.id) ?? [];
              const status = docStatusValue(d);
              return (
                <ListRow
                  key={d.id}
                  testId="billing-document-row"
                  muted={d.status === "cancelled" || d.status === "superseded"}
                >
                  <ListCell>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 font-semibold text-foreground">{d.trainer_name}</span>
                      {d.purpose === "coordination" && (
                        <span className="shrink-0 text-[13px] text-muted-foreground">{B.coordination}</span>
                      )}
                      {open.map((c) => (
                        <span
                          key={c.id}
                          className="flex min-w-0 items-center gap-1 text-[13px] text-warning"
                          data-testid="billing-comment"
                          title={c.body}
                        >
                          <MessageSquare className="size-3.5 shrink-0" />
                          <span className="truncate">„{c.body}“</span>
                          {!readOnly && (
                            <button
                              type="button"
                              title={B.resolve}
                              aria-label={B.resolve}
                              disabled={resolve.isPending}
                              onClick={() => run(() => resolve.mutateAsync(c.id))}
                              className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Check className="size-3.5" />
                            </button>
                          )}
                        </span>
                      ))}
                    </span>
                  </ListCell>
                  <ListCell className="text-muted-foreground tabular-nums">
                    {d.number ?? fill(C.version, { version: d.version })}
                    {d.status === "open" && d.review_due && (
                      <span className="text-[13px]"> · {fill(B.reviewUntil, { date: formatDateDE(d.review_due) })}</span>
                    )}
                  </ListCell>
                  <ListCell>
                    <DocumentTag doc={d} color={DOC_STATUS_COLOR[status]} />
                  </ListCell>
                  <ListCell align="right" className="font-semibold">
                    {d.can_view_amounts && d.gross != null ? (
                      formatEuro(Number(d.gross))
                    ) : (
                      <span className="text-xs font-normal text-muted-foreground">{C.amountsHidden}</span>
                    )}
                  </ListCell>
                  <ListCell className="pr-2">
                    {d.can_view_amounts && (
                      <span className="flex items-center justify-end">
                        <IconAction
                          label={B.pdfPreview}
                          testId="pdf-preview"
                          onClick={() =>
                            pdfPreview.open(
                              docItems,
                              docItems.findIndex((i) => i.id === `billing-document:${d.id}`),
                            )
                          }
                        >
                          <PdfIcon />
                        </IconAction>
                        <IconAction
                          label={B.pdfDownload}
                          testId="pdf-download"
                          onClick={() => run(() => downloadBillingDocumentPdf(d.id, d.trainer_name))}
                        >
                          <Download className="size-4" />
                        </IconAction>
                        {d.course_count > 0 && d.kind !== "statement" && (
                          <IconAction label={B.csvCourses} onClick={() => run(() => downloadBillingDocumentCsv(d.id))}>
                            <span className="text-[10px] font-bold">CSV</span>
                          </IconAction>
                        )}
                      </span>
                    )}
                  </ListCell>
                </ListRow>
              );
            })
          )}
        </tbody>
      </ListTable>
      {(actionError || resolve.isError) && <p className="text-sm text-destructive">{C.errors.generic}</p>}

      {/* Seitenspezifisches (Überweisung bzw. Lohnliste) als eigene Card unter der Liste */}
      {aside && <div className="grid items-start gap-4 lg:grid-cols-2">{aside}</div>}

      {confirming && (
        <Modal
          title={fill(
            onlyCorrections ? B.confirmCorrectionsTitle : isCredit ? B.confirmCreditTitle : B.confirmStatementsTitle,
            { month: formatMonth(month) },
          )}
          onClose={() => setConfirming(false)}
        >
          <p className="mb-1 text-sm text-muted-foreground">
            {fill(isCredit ? B.confirmCreditText : B.confirmStatementsText, {
              parts,
              days: settings?.review_days ?? 0,
            })}
          </p>
          {changed.length > 0 && (
            <p className="mb-3 text-xs text-muted-foreground">
              {isCredit ? B.confirmCorrectionCredit : B.confirmCorrectionStatement}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {t.common.cancel}
            </Button>
            <Button onClick={onIssue} data-testid="confirm-issue">
              {B.create}
            </Button>
          </div>
        </Modal>
      )}
      {pdfPreview.viewer}
    </div>
  );
}
