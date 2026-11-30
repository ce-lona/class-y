"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CircleCheck,
  Download,
  Info,
  MessageSquare,
  PauseCircle,
  Plus,
  RefreshCw,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePdfPreview, type PdfPreviewItem } from "@/components/pdf-viewer";
import { InvoicedMonthNotice } from "@/components/platform-invoices/invoiced-month-notice";
import { BillingBlock, BillingRow, BlockEmpty, IconAction, Modal, PdfIcon, Tag } from "@/components/billing/billing-ui";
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
import { activeInvoiceForMonth } from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const B = t.billingPage;
const C = t.creditNotes;
const S = t.hints.billingSkip;

type DocKind = "credit_note" | "statement";
type IssueSource = "fresh" | "changed";
type AdminReason = keyof typeof S.admin;
const ADMIN_REASONS = Object.keys(S.admin) as AdminReason[];
const isAdminReason = (reason: string): reason is AdminReason => (ADMIN_REASONS as string[]).includes(reason);
const skipLabel = (reason: string) => C.skipReasons[reason as keyof typeof C.skipReasons] ?? reason;

/** Grid der drei Spalten je Tab (wie im Prototyp). */
export const BOARD_COLUMNS: Record<DocKind, string> = {
  credit_note: "xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,0.75fr)]",
  statement: "xl:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.35fr)]",
};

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

/** Status-Tag eines erstellten Belegs. */
export function DocumentTag({ doc }: { doc: BillingDocumentListItem }) {
  if (doc.kind === "cancellation") return <Tag tone="muted">{B.status.cancellation}</Tag>;
  if (doc.paid_at) return <Tag tone="paid">{B.status.paid}</Tag>;
  switch (doc.status) {
    case "open":
      return <Tag tone="open">{B.status.open}</Tag>;
    case "correction_requested":
      return <Tag tone="warn">{B.status.correction_requested}</Tag>;
    case "approved":
      return <Tag tone="ok">{B.status.approved}</Tag>;
    case "auto_approved":
      return (
        <Tag tone="ok" title={B.status.autoApprovedHint}>
          {B.status.auto_approved}
        </Tag>
      );
    case "issued":
      return <Tag tone="ok">{B.status.issued}</Tag>;
    case "cancelled":
      return <Tag tone="muted">{B.status.cancelled}</Tag>;
    case "superseded":
      return <Tag tone="muted">{B.status.superseded}</Tag>;
  }
}

/**
 * Abrechnung › Freelancer bzw. › Angestellte (mit Tätigkeitsnachweisen): Kopf mit Status und
 * Prüfliste, darunter drei Spalten: Blockiert / Geändert → Korrekturen / Neu zu erstellen (die beiden
 * mit eigenem Erstellen-Knopf im Kartenkopf), die erstellten Belege und rechts `aside` (Überweisung bzw. Lohnliste).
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
  // Welcher Karten-Knopf den Bestätigungsdialog geöffnet hat (für die Ladeanzeige am Knopf).
  const [confirming, setConfirming] = useState<IssueSource | null>(null);
  const [issuingFrom, setIssuingFrom] = useState<IssueSource | null>(null);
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

  // Der Dialog nennt nur den Teil, den der gedrückte Knopf erstellt.
  const parts = confirming === "changed" ? issueParts(0, changed.length) : issueParts(fresh.length, 0);

  async function onIssue() {
    const source = confirming;
    setIssuingFrom(source);
    setConfirming(null);
    setResult(null);
    try {
      setResult(await issue.mutateAsync({ month, kind, change: source === "changed" ? "changed" : "new" }));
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

  /**
   * Erstellen-Knopf im Kopf von „Neu zu erstellen“ bzw. „Geändert → Korrekturen“: erstellt nur die
   * Belege seiner Karte (p_change). Der automatische Lauf am Stichtag erstellt weiter beides.
   */
  const issueButton = (source: IssueSource) => {
    const count = source === "fresh" ? fresh.length : changed.length;
    const label = source === "fresh" ? (isCredit ? B.issueCredit : B.issueStatements) : B.issueCorrections;
    const none = source === "fresh" ? B.freshNone : isCredit ? B.changedNoneCredit : B.changedNoneStatement;
    return (
      <Button
        size="sm"
        className="gap-1.5"
        disabled={monthOpen || issue.isPending || !settings?.billing_address_complete || count === 0}
        disabledReason={
          issue.isPending
            ? null
            : monthOpen
              ? B.monthOpen
              : !settings?.billing_address_complete
                ? t.hints.issueNoAddress
                : rows.length === 0
                  ? t.hints.issueNothing
                  : none
        }
        onClick={() => setConfirming(source)}
        data-testid={source === "fresh" ? "issue-billing-documents" : "issue-billing-corrections"}
      >
        <Send className="size-3.5" />
        <span>{issue.isPending && issuingFrom === source ? C.issuing : label}</span>
      </Button>
    );
  };

  const blockedBlock = (
    <BillingBlock icon={<PauseCircle />} title={B.blocked} count={skipped.length} testId="billing-blocked">
      {skipped.length === 0 ? (
        <BlockEmpty>{isCredit ? B.blockedNoneCredit : B.blockedNone}</BlockEmpty>
      ) : (
        skipped.map((r) => {
          const href = fixLink(r, r.skip_reasons.find(isAdminReason));
          return (
            <BillingRow
              key={`${r.trainer_id}-${r.purpose}`}
              testId="billing-preview-row"
              name={r.trainer_name}
              sub={<span className="text-warning">{r.skip_reasons.map(skipLabel).join(", ")}</span>}
              actions={
                href ? (
                  <Link
                    href={href}
                    className="text-xs font-semibold whitespace-nowrap text-primary hover:underline"
                  >
                    {B.fix} ›
                  </Link>
                ) : (
                  <span className="text-xs text-muted-foreground">{B.fixProfile}</span>
                )
              }
            />
          );
        })
      )}
    </BillingBlock>
  );

  const changedBlock = (
    <BillingBlock
      icon={<RefreshCw />}
      title={B.changed}
      count={changed.length}
      action={issueButton("changed")}
      testId="billing-changed"
    >
      {changed.length === 0 ? (
        <BlockEmpty>{isCredit ? B.changedNoneCredit : B.changedNoneStatement}</BlockEmpty>
      ) : (
        changed.map((r) => (
          <BillingRow
            key={`${r.trainer_id}-${r.purpose}`}
            testId="billing-preview-row"
            name={
              <>
                {r.trainer_name}
                {kuMark(r)}
              </>
            }
            sub={
              <>
                {r.changed_lines > 0 && (
                  <span className="block text-foreground">
                    • {r.changed_lines === 1 ? B.changedLinesOne : fill(B.changedLines, { count: r.changed_lines })}
                  </span>
                )}
                {r.current_number && (
                  <span className="block">
                    {fill(isCredit ? B.replacesStorno : B.replaces, {
                      number: r.current_number,
                    })}
                  </span>
                )}
              </>
            }
            amount={
              <>
                <span>{formatEuro(Number(r.gross))}</span>
                {r.current_gross != null && (
                  <s className="text-xs font-normal text-muted-foreground">{formatEuro(Number(r.current_gross))}</s>
                )}
              </>
            }
            actions={draftButton(r)}
          />
        ))
      )}
    </BillingBlock>
  );

  const freshBlock = (
    <BillingBlock
      icon={<Plus />}
      title={B.fresh}
      count={fresh.length}
      action={issueButton("fresh")}
      testId="billing-fresh"
    >
      {fresh.length === 0 ? (
        <BlockEmpty>{B.freshNone}</BlockEmpty>
      ) : (
        fresh.map((r) => (
          <BillingRow
            key={`${r.trainer_id}-${r.purpose}`}
            testId="billing-preview-row"
            name={
              <>
                {r.trainer_name}
                {kuMark(r)}
              </>
            }
            sub={contentLine(r)}
            amount={formatEuro(Number(r.gross))}
            actions={draftButton(r)}
          />
        ))
      )}
    </BillingBlock>
  );

  const createdBlock = (
    <BillingBlock
      icon={<CircleCheck />}
      title={isCredit ? B.created : B.createdStatements}
      count={docs.length}
      testId="billing-created"
    >
      {documents.isLoading ? (
        <BlockEmpty>{t.common.loading}</BlockEmpty>
      ) : documents.isError ? (
        <BlockEmpty>
          <span className="text-destructive">{t.common.error}</span>
        </BlockEmpty>
      ) : docs.length === 0 ? (
        <BlockEmpty>{isCredit ? B.createdNone : B.createdNoneStatements}</BlockEmpty>
      ) : (
        docs.map((d) => {
          const open = openComments.get(d.id) ?? [];
          return (
            <BillingRow
              key={d.id}
              testId="billing-document-row"
              muted={d.status === "cancelled" || d.status === "superseded"}
              name={
                <>
                  {d.trainer_name}
                  {d.purpose === "coordination" && (
                    <small className="ml-1 font-normal text-muted-foreground">{B.coordination}</small>
                  )}
                </>
              }
              sub={
                <>
                  <span className="tabular-nums">{d.number ?? fill(C.version, { version: d.version })}</span>
                  {d.status === "open" && d.review_due && (
                    <span>
                      {" "}
                      ·{" "}
                      {fill(B.reviewUntil, {
                        date: formatDateDE(d.review_due),
                      })}
                    </span>
                  )}
                  {open.map((c) => (
                    <span
                      key={c.id}
                      className="mt-0.5 flex items-start gap-1.5 text-warning"
                      data-testid="billing-comment"
                    >
                      <MessageSquare className="mt-0.5 size-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 whitespace-pre-line">„{c.body}“</span>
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
                </>
              }
              tag={<DocumentTag doc={d} />}
              amount={
                d.can_view_amounts && d.gross != null ? (
                  formatEuro(Number(d.gross))
                ) : (
                  <span className="text-xs font-normal text-muted-foreground">{C.amountsHidden}</span>
                )
              }
              actions={
                d.can_view_amounts && (
                  <>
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
                  </>
                )
              }
            />
          );
        })
      )}
      {(actionError || resolve.isError) && (
        <p className="border-t border-border px-4 py-2 text-sm text-destructive">{C.errors.generic}</p>
      )}
    </BillingBlock>
  );

  const issueErrorKey = issue.isError ? (creditNoteErrorCode(issue.error) as keyof typeof C.errors) : null;
  const skippedText = isCredit
    ? skipped.length === 1
      ? B.checkSkippedOne
      : fill(B.checkSkipped, { count: skipped.length })
    : skipped.length === 1
      ? B.checkSkippedStatementsOne
      : fill(B.checkSkippedStatements, { count: skipped.length });

  return (
    <div className="space-y-4">
      <InvoicedMonthNotice invoice={invoicedBy} showLink={isAdmin} />

      {/* Kopf des Monats */}
      <section className="rounded-xl border border-border bg-card" data-testid="billing-month-head">
        <div className="flex flex-wrap items-center gap-4 px-4 py-3.5">
          <div className="min-w-60 flex-1">
            <h2 className="font-heading text-base font-bold">{formatMonth(month)}</h2>
            <p className="text-sm text-muted-foreground" data-testid={monthOpen ? "billing-month-open" : undefined}>
              {monthOpen ? B.monthOpen : statusLine}
            </p>
          </div>
        </div>
        {readOnly ? (
          <p
            className="flex items-start gap-2 border-t border-border px-4 py-2.5 text-sm text-muted-foreground"
            data-testid="billing-read-only"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-primary" />
            {C.bookkeeperReadOnly}
          </p>
        ) : !canIssue ? (
          <p className="flex items-start gap-2 border-t border-border px-4 py-2.5 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" />
            {C.coordinatorNoButton}
          </p>
        ) : (
          <div
            className="flex flex-wrap gap-x-4 gap-y-1.5 border-t border-border px-4 py-2.5 text-xs"
            data-testid="billing-checks"
          >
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
        {(result || issueErrorKey) && (
          <div className="border-t border-border px-4 py-2.5">
            {result && (
              <p className="flex items-center gap-2 text-sm font-medium text-success">
                <CheckCircle2 className="size-4 shrink-0" />
                {fill(isCredit ? B.issuedCredit : B.issuedStatements, {
                  ...result,
                })}
              </p>
            )}
            {issueErrorKey && <p className="text-sm text-destructive">{C.errors[issueErrorKey]}</p>}
          </div>
        )}
      </section>

      <div
        className={cn(
          "grid items-start gap-4 lg:grid-cols-2",
          canIssue ? BOARD_COLUMNS[kind] : "xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]",
        )}
      >
        {canIssue && (
          <div className="space-y-4">
            {preview.isError ? (
              <p className="text-sm text-destructive">{t.common.error}</p>
            ) : (
              <>
                {blockedBlock}
                {changedBlock}
                {freshBlock}
              </>
            )}
          </div>
        )}
        <div>{createdBlock}</div>
        <div className={cn("space-y-4", canIssue && "lg:col-span-2 xl:col-span-1")}>{aside}</div>
      </div>

      {confirming != null && (
        <Modal
          title={fill(
            confirming === "changed"
              ? B.confirmCorrectionsTitle
              : isCredit
                ? B.confirmCreditTitle
                : B.confirmStatementsTitle,
            { month: formatMonth(month) },
          )}
          onClose={() => setConfirming(null)}
        >
          <p className="mb-1 text-sm text-muted-foreground">
            {fill(isCredit ? B.confirmCreditText : B.confirmStatementsText, {
              parts,
              days: settings?.review_days ?? 0,
            })}
          </p>
          {confirming === "changed" && (
            <p className="mb-3 text-xs text-muted-foreground">
              {isCredit ? B.confirmCorrectionCredit : B.confirmCorrectionStatement}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirming(null)}>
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
