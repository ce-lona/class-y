"use client";

import { InvoicedMonthNotice } from "@/components/platform-invoices/invoiced-month-notice";
import { useCompanyPlatformInvoices } from "@/hooks/usePlatformInvoices";
import { activeInvoiceForMonth } from "@/lib/platformInvoices";
import { useMemo, useState } from "react";
import { MonthPicker, type MonthStatus } from "@/components/month-picker";
import { useCompanyContracts } from "@/hooks/useContracts";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Info,
  MessageSquare,
  Send,
} from "lucide-react";
import { useStudioAdminPermissions } from "@/hooks/useStudioAdminPermissions";
import { useContractBillingOptions } from "@/hooks/useBillingRules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BillingStatusBadge, kindLabel } from "@/components/billing-status-badge";
import { usePdfPreview, type PdfFile, type PdfPreviewItem } from "@/components/pdf-viewer";
import { downloadCourseListCsv } from "@/components/credit-note-course-list";
import {
  useBillingComments,
  useBillingDocuments,
  useBillingPreview,
  useBillingSettings,
  useIssueBillingDocuments,
  useBilledMonths,
  useResolveBillingComment,
} from "@/hooks/useCreditNotes";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { canReadCompanyBilling, isBillingReadOnly } from "@/lib/billingAccess";
import {
  creditNoteErrorCode,
  getBillingDocument,
  type BillingDocumentListItem,
  type BillingPreviewRow,
  type IssueResult,
} from "@/lib/creditNotes";
import { buildCreditNotePdf, creditNotePdfFileName } from "@/lib/creditNotePdf";
import { getBillingDocumentLogo } from "@/lib/companyLogo";
import {
  billingStartMonth,
  downloadFile,
  formatEuro,
  formatMonth,
  getRecentMonths,
  isMonthOpen,
  monthOf,
  nextUnbilledMonth,
} from "@/lib/billingExport";
import { fillTemplate as fill, formatDateDE } from "@/lib/format";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

const C = t.creditNotes;

const S = t.hints.billingSkip;
/** Gründe, die Admins selbst beheben (Team-Seite); den Rest ergänzt die Person im eigenen Profil. */
type AdminReason = keyof typeof S.admin;
const ADMIN_REASONS = Object.keys(S.admin) as AdminReason[];
function isAdminReason(reason: string): reason is AdminReason {
  return (ADMIN_REASONS as string[]).includes(reason);
}

interface SkipGroup {
  reason: string;
  names: string[];
}

/** Übersprungene Personen je Grund (jede Person einmal, auch mit Gutschrift + Nachweis). */
function groupSkipped(rows: BillingPreviewRow[]): SkipGroup[] {
  const byReason = new Map<string, Map<string, string>>();
  for (const r of rows) {
    for (const reason of r.skip_reasons) {
      const people = byReason.get(reason) ?? new Map<string, string>();
      people.set(r.trainer_id, r.trainer_name || S.unnamed);
      byReason.set(reason, people);
    }
  }
  const order = (reason: string) => (isAdminReason(reason) ? ADMIN_REASONS.indexOf(reason) : ADMIN_REASONS.length);
  return Array.from(byReason, ([reason, people]) => ({ reason, names: Array.from(people.values()) })).sort(
    (a, b) => order(a.reason) - order(b.reason),
  );
}

/** Namen klein hinter der Zeile: höchstens vier, der Rest als „+n weitere“. */
function shortNames(names: string[]): string {
  return names.length > 4
    ? `${names.slice(0, 4).join(", ")} ${fill(S.more, { count: names.length - 4 })}`
    : names.join(", ");
}

function skipLabel(reason: string): string {
  return C.skipReasons[reason as keyof typeof C.skipReasons] ?? reason;
}

async function downloadBillingDocumentCsv(documentId: string) {
  downloadCourseListCsv(await getBillingDocument(documentId));
}

/** Erzeugt das PDF eines Belegs (Gutschrift, Storno, Tätigkeitsnachweis) frisch im Browser. */
export async function buildBillingDocumentPdfFile(documentId: string, trainerName?: string | null): Promise<PdfFile> {
  const [doc, logo] = await Promise.all([getBillingDocument(documentId), getBillingDocumentLogo(documentId)]);
  return { bytes: buildCreditNotePdf(doc, logo), fileName: creditNotePdfFileName(doc, trainerName) };
}

export async function downloadBillingDocumentPdf(documentId: string, trainerName?: string | null) {
  const file = await buildBillingDocumentPdfFile(documentId, trainerName);
  downloadFile(file.bytes, file.fileName, "application/pdf");
}

function changeLabel(row: BillingPreviewRow): string {
  if (row.skip_reasons.length > 0) return C.change.skipped;
  if (row.change === "new") return C.change.new;
  if (row.change === "unchanged") return C.change.unchanged;
  return row.kind === "credit_note" ? C.change.changedCredit : C.change.changedStatement;
}

/**
 * Abrechnung → „Gutschriften & Nachweise“ für Company-Admins, Koordinator:innen und Buchhaltung.
 * Belege gelten immer für die ganze Company. Erstellen dürfen Company-Admins und Studio-Admins mit
 * dem Recht „Abrechnungen ausstellen“. Studio-Admins sehen Belege, die ihre Studios betreffen.
 * Buchhaltung sieht alle Belege mit Beträgen und lädt PDFs, ohne Aktionen und Einstellungen.
 */
export function BillingDocumentsPanel({ company }: { company: ManagedCompany }) {
  const readOnly = isBillingReadOnly(company.role);
  const { data: settings } = useBillingSettings(readOnly ? undefined : company.id);
  const isAdmin = company.role === "company_admin";
  const currentMonth = monthOf(new Date());
  // Frühester Monat: frühester Vertragsbeginn (nur Company-Admins sehen Verträge) bzw. Erstellung der
  // Firma, höchstens 24 Monate zurück. Solange die Verträge laden, ist nichts gesperrt.
  const contracts = useCompanyContracts(isAdmin ? company.id : undefined);
  const startMonth =
    isAdmin && contracts.isLoading
      ? undefined
      : billingStartMonth([company.created_at, ...(contracts.data ?? []).map((c) => c.valid_from)]);
  // Status „abgerechnet“: die letzten 12 Monate (auch für den Standardmonat) und jedes im
  // Jahresraster geöffnete Jahr.
  const recentMonths = useMemo(
    () => getRecentMonths(13).filter((m) => !startMonth || m >= startMonth),
    [startMonth],
  );
  const [shownYears, setShownYears] = useState<number[]>([]);
  const shownMonths = useMemo(
    () =>
      shownYears
        .flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}-01`))
        .filter((m) => m <= currentMonth && !recentMonths.includes(m) && (!startMonth || m >= startMonth)),
    [shownYears, currentMonth, recentMonths, startMonth],
  );
  const billedRecent = useBilledMonths(company.id, recentMonths);
  const billedShown = useBilledMonths(company.id, shownMonths);
  // Standard: nächster noch nicht abgerechneter Monat, ohne Abrechnung bisher der laufende Monat.
  const [pickedMonth, setMonth] = useState<string | null>(null);
  const lastBilled =
    Array.from(billedRecent.billed)
      .filter((m) => m < currentMonth)
      .sort()
      .at(-1) ?? null;
  const month = pickedMonth ?? nextUnbilledMonth(lastBilled);
  // Studio-Admins nur mit Recht „Abrechnungen ausstellen“.
  const { data: permissions } = useStudioAdminPermissions(
    isAdmin || readOnly ? undefined : company.id,
  );
  const canIssue = !readOnly && (isAdmin || permissions?.billing === "allowed");
  const monthOpen = isMonthOpen(month);

  const preview = useBillingPreview({
    companyId: company.id,
    month,
    enabled: !!settings && canIssue,
  });
  const documents = useBillingDocuments(company.id, month);
  // Von class-y abgerechneter Monat: Hinweis (Sperre selbst sitzt in der Datenbank).
  const canReadInvoices = canReadCompanyBilling(company.role);
  const { data: platformInvoices } = useCompanyPlatformInvoices(canReadInvoices ? company.id : undefined);
  const invoicedBy = activeInvoiceForMonth(platformInvoices, month);
  const comments = useBillingComments(company.id, month, !readOnly);
  const issue = useIssueBillingDocuments(company.id);
  const resolve = useResolveBillingComment(company.id);
  const [result, setResult] = useState<IssueResult | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const pdfPreview = usePdfPreview();

  const rows = useMemo(() => preview.data ?? [], [preview.data]);
  const skipped = rows.filter((r) => r.skip_reasons.length > 0);
  const skippedGroups = groupSkipped(skipped);
  // Wo Admins es beheben: Trainer-Verträge, gefiltert auf „Zu erledigen“ (Kurskoordination: /trainers).
  // Ohne Vertrag gibt es nichts zu filtern, dann nur die Vertragsliste.
  const teamLink =
    company.role === "bookkeeper"
      ? null
      : (reason: AdminReason) => {
          const todo = reason !== "course_without_contract" && reason !== "no_active_contract";
          if (company.role === "coordinator") return todo ? "/trainers?group=todo" : "/trainers";
          return todo ? "/team?tab=contracts&group=todo" : "/team?tab=contracts";
        };
  const actionable = rows.filter((r) => r.skip_reasons.length === 0 && r.change !== "unchanged");
  // Lieferantennummer fehlt: nur Hinweis für Firmen-Admins, die Gutschrift entsteht trotzdem.
  const { data: billingOptions } = useContractBillingOptions(company.id, isAdmin);
  const withoutSupplier = Array.from(
    new Set(
      rows
        .filter(
          (r) =>
            r.kind === "credit_note" &&
            Number(r.gross) > 0 &&
            r.skip_reasons.length === 0 &&
            (billingOptions ?? []).some((o) => o.trainer_id === r.trainer_id) &&
            !(billingOptions ?? []).some(
              (o) => o.trainer_id === r.trainer_id && !!o.supplier_number?.trim(),
            ),
        )
        .map((r) => r.trainer_name),
    ),
  );
  const nextNew = actionable.filter((r) => r.change === "new" && r.kind === "credit_note").length;
  const nextCorrections = actionable.filter((r) => r.change === "changed" && r.kind === "credit_note").length;
  const nextStatements = actionable.filter((r) => r.kind === "statement").length;

  const docs = useMemo(() => documents.data ?? [], [documents.data]);
  // Abgerechnet = Monat hat Belege; der gewählte Monat zählt live (auch direkt nach dem Erstellen).
  const monthStatus = (m: string): MonthStatus =>
    billedRecent.billed.has(m) || billedShown.billed.has(m) || (m === month && docs.length > 0)
      ? "billed"
      : m === currentMonth
        ? "current"
        : "open";
  const lastIssue = docs.reduce<string | null>(
    (max, d) => (max == null || d.issue_date > max ? d.issue_date : max),
    null,
  );
  // Vorschau blättert durch alle Belege der Liste, die man mit Beträgen sehen darf.
  const previewItems = useMemo<PdfPreviewItem[]>(
    () =>
      docs
        .filter((d) => d.can_view_amounts)
        .map((d) => ({
          id: `billing-document:${d.id}`,
          title: `${kindLabel(d.kind)} ${d.number ?? fill(C.version, { version: d.version })}`,
          subtitle: [d.trainer_name, d.studio_name, formatMonth(month)].filter(Boolean).join(" · "),
          load: () => buildBillingDocumentPdfFile(d.id, d.trainer_name),
        })),
    [docs, month],
  );
  const commentList = comments.data ?? [];
  const visibleComments = commentList;

  async function onIssue() {
    setResult(null);
    try {
      const res = await issue.mutateAsync({ month });
      setResult(res);
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  async function onPdf(id: string, name: string | null) {
    setPdfError(false);
    try {
      await downloadBillingDocumentPdf(id, name);
    } catch {
      setPdfError(true);
    }
  }

  async function onCsv(id: string) {
    setPdfError(false);
    try {
      await downloadBillingDocumentCsv(id);
    } catch {
      setPdfError(true);
    }
  }

  const nextParts = [
    nextNew > 0 ? fill(C.nextNew, { count: nextNew }) : null,
    nextCorrections > 0 ? fill(C.nextCorrections, { count: nextCorrections }) : null,
    nextStatements > 0 ? fill(C.nextStatements, { count: nextStatements }) : null,
    skipped.length > 0 ? fill(C.nextSkipped, { count: skipped.length }) : null,
  ].filter(Boolean);

  const issueErrorKey = issue.isError
    ? (creditNoteErrorCode(issue.error) as keyof typeof C.errors)
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {settings &&
            [
              C.perCompany,
              settings.mode === "scheduled" ? fill(C.modeScheduled, { day: settings.run_day }) : C.modeManual,
            ].join(" · ")}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <MonthPicker
            value={month}
            min={startMonth}
            max={currentMonth}
            monthStatus={monthStatus}
            onYearShown={(y) => setShownYears((ys) => (ys.includes(y) ? ys : [...ys, y]))}
            onChange={(m) => {
              setMonth(m);
              setResult(null);
            }}
          />
        </div>
      </div>

      <InvoicedMonthNotice invoice={invoicedBy} showLink={isAdmin} />

      {/* Erstellen */}
      {readOnly ? (
        <div
          className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
          data-testid="billing-read-only"
        >
          <Info className="mt-0.5 size-4 shrink-0 text-primary" />
          <p>{C.bookkeeperReadOnly}</p>
        </div>
      ) : !canIssue ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" />
          <p>{C.coordinatorNoButton}</p>
        </div>
      ) : pickedMonth == null && billedRecent.isLoading ? null : (
        <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-heading text-lg font-bold">{formatMonth(month)}</h2>
              <p className="text-sm text-muted-foreground" data-testid={monthOpen ? "billing-month-open" : undefined}>
                {monthOpen
                  ? C.monthOpen
                  : lastIssue
                  ? [
                      fill(C.statusCreatedAt, { date: formatDateDE(lastIssue) }),
                      actionable.length === 1
                        ? C.statusChangesOne
                        : actionable.length > 1
                          ? fill(C.statusChanges, { count: actionable.length })
                          : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : C.statusNone}
              </p>
              {!monthOpen && !preview.isLoading && rows.length > 0 && (
                <p className="text-sm">
                  {nextParts.length > 0 && actionable.length > 0
                    ? fill(C.nextClick, { parts: nextParts.join(", ") })
                    : C.nextClickNothing}
                </p>
              )}
            </div>
            <Button
              className="gap-1.5"
              disabled={monthOpen || issue.isPending || !settings?.billing_address_complete || actionable.length === 0}
              disabledReason={
                issue.isPending
                  ? null
                  : monthOpen
                    ? C.monthOpen
                    : !settings?.billing_address_complete
                    ? t.hints.issueNoAddress
                    : rows.length === 0
                      ? t.hints.issueNothing
                      : t.hints.issueUpToDate
              }
              onClick={onIssue}
              data-testid="issue-billing-documents"
            >
              <Send className="size-4" />
              <span>{issue.isPending ? C.issuing : C.issue}</span>
            </Button>
          </div>

          {result && (
            <p className="mt-4 flex items-center gap-2 rounded-lg bg-success-bg px-3.5 py-2.5 text-sm font-medium text-success">
              <CheckCircle2 className="size-4 shrink-0" />
              {fill(C.issued, { ...result })}
            </p>
          )}
          {issueErrorKey && <p className="mt-4 text-sm text-destructive">{C.errors[issueErrorKey]}</p>}

          {/* Prüfliste */}
          <div className="mt-5 space-y-2 border-t border-border pt-4">
            <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">{C.checklistTitle}</p>
            {settings?.billing_address_complete ? (
              <p className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="size-4 shrink-0 text-success" />
                {C.checkAddressOk}
              </p>
            ) : (
              <p className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                <AlertTriangle className="size-4 shrink-0" />
                <span>{C.checkAddressMissing}</span>
                <Link href="/settings?section=company#company-address" className="font-semibold underline">
                  {C.checkAddressLink}
                </Link>
              </p>
            )}
            {skipped.length === 0 ? (
              rows.length > 0 && (
                <p className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="size-4 shrink-0 text-success" />
                  {C.checkNothingSkipped}
                </p>
              )
            ) : (
              <ul className="space-y-1.5 text-sm" data-testid="checklist-skipped">
                {skippedGroups.map(({ reason, names }) => {
                  const count = names.length;
                  const label = isAdminReason(reason)
                    ? fill(count === 1 ? S.admin[reason].one : S.admin[reason].other, { count })
                    : fill(S.profileGap, { count, reason: skipLabel(reason) });
                  return (
                    <li
                      key={reason}
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-warning"
                      title={names.join(", ")}
                      data-testid={`checklist-skipped-${reason}`}
                    >
                      <AlertTriangle className="size-4 shrink-0" />
                      <span>{label}</span>
                      {!isAdminReason(reason) && (
                        <span className="text-muted-foreground">
                          ({count === 1 ? S.profileFixesOne : S.profileFixesOther})
                        </span>
                      )}
                      {isAdminReason(reason) && teamLink && (
                        <Link href={teamLink(reason)} className="font-semibold underline">
                          {S.review}
                        </Link>
                      )}
                      <span className="text-xs text-muted-foreground">{shortNames(names)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {isAdmin && withoutSupplier.length > 0 && (
              <p className="flex flex-wrap items-center gap-2 text-sm text-warning" data-testid="checklist-supplier-missing">
                <AlertTriangle className="size-4 shrink-0" />
                <span>{fill(t.creditNotes.supplierNumberMissingList, { names: withoutSupplier.join(", ") })}</span>
              </p>
            )}
          </div>

          {/* Vorschau */}
          <div className="mt-5 border-t border-border pt-4">
            <p className="mb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">
              {fill(C.previewTitle, { month: formatMonth(month) })}
            </p>
            {preview.isLoading ? (
              <p className="text-sm text-muted-foreground">{t.common.loading}</p>
            ) : preview.isError ? (
              <p className="text-sm text-destructive">{t.common.error}</p>
            ) : rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">{C.previewEmpty}</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-3.5">{C.cols.person}</TableHead>
                      <TableHead className="px-3">{C.cols.document}</TableHead>
                      <TableHead className="px-3 text-right">{C.cols.courses}</TableHead>
                      <TableHead className="px-3 text-right">{C.cols.gross}</TableHead>
                      <TableHead className="px-3">{C.cols.status}</TableHead>
                      <TableHead className="px-3.5">{C.cols.next}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={`${r.trainer_id}-${r.kind}-${r.purpose}`} data-testid="billing-preview-row">
                        <TableCell className="px-3.5 font-semibold">
                          {r.trainer_name}
                          {r.kind === "credit_note" && r.kleinunternehmer && (
                            <span className="ml-2 text-xs font-normal text-muted-foreground">{C.kleinunternehmer}</span>
                          )}
                        </TableCell>
                        <TableCell className="px-3 text-muted-foreground">
                          {kindLabel(r.kind)}
                          {r.purpose === "coordination" && ` · ${t.billingBlocks.coordination.purpose}`}
                          {r.current_number && <span className="ml-1.5 tabular-nums">{r.current_number}</span>}
                        </TableCell>
                        <TableCell className="px-3 text-right tabular-nums">{r.course_count}</TableCell>
                        <TableCell className="px-3 text-right tabular-nums">{formatEuro(Number(r.gross))}</TableCell>
                        <TableCell className="px-3">
                          {r.current_status ? (
                            <BillingStatusBadge status={r.current_status} reviewDue={null} />
                          ) : (
                            <span className="text-muted-foreground">–</span>
                          )}
                        </TableCell>
                        <TableCell className="px-3.5">
                          <span
                            className={cn(
                              "text-sm",
                              r.skip_reasons.length > 0
                                ? "font-medium text-warning"
                                : r.change === "unchanged"
                                  ? "text-muted-foreground"
                                  : "font-medium",
                            )}
                            title={r.skip_reasons.map(skipLabel).join(", ") || undefined}
                          >
                            {changeLabel(r)}
                          </span>
                          {r.change === "changed" && r.changed_lines > 0 && r.skip_reasons.length === 0 && (
                            <span className="ml-1.5 text-xs text-muted-foreground">
                              (
                              {r.changed_lines === 1
                                ? C.change.linesOne
                                : fill(C.change.lines, { count: r.changed_lines })}
                              )
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Korrekturwünsche (nicht für die Buchhaltung) */}
      {!readOnly && (
      <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="mb-3 flex items-center gap-2">
          <MessageSquare className="size-4 text-primary" />
          <h2 className="font-heading text-lg font-bold">{C.commentsTitle}</h2>
          {visibleComments.filter((c) => !c.resolved_at).length > 0 && (
            <Badge className="bg-warning-bg text-warning">
              {fill(C.openComments, { count: visibleComments.filter((c) => !c.resolved_at).length })}
            </Badge>
          )}
        </div>
        {comments.isLoading ? (
          <p className="text-sm text-muted-foreground">{t.common.loading}</p>
        ) : visibleComments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{C.commentsEmpty}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {visibleComments.map((c) => (
              <li
                key={c.id}
                className={cn("flex flex-wrap items-start justify-between gap-3 p-4", c.resolved_at && "opacity-60")}
                data-testid="billing-comment"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm">
                    <span className="font-semibold">{c.trainer_name}</span>
                    <span className="text-muted-foreground">
                      {" · "}
                      {fill(C.commentOn, {
                        kind: kindLabel(c.document_kind),
                        number: c.document_number ?? fill(C.version, { version: c.document_version }),
                      })}
                      {" · "}
                      {new Date(c.created_at).toLocaleDateString(intlLocale())}
                    </span>
                  </p>
                  <p className="text-sm whitespace-pre-line">„{c.body}“</p>
                  {c.resolved_at && (
                    <p className="text-xs text-muted-foreground">
                      {C.resolved}{" "}
                      {fill(C.resolvedBy, {
                        name: c.resolved_by_name ?? "",
                        date: new Date(c.resolved_at).toLocaleDateString(intlLocale()),
                      })}
                    </p>
                  )}
                </div>
                {!c.resolved_at && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={resolve.isPending}
                    onClick={() => resolve.mutate(c.id)}
                  >
                    <CheckCircle2 className="size-3.5" />
                    <span>{C.resolve}</span>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {resolve.isError && <p className="mt-3 text-sm text-destructive">{C.errors.generic}</p>}
      </section>
      )}

      {/* Belege */}
      <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="mb-3 flex items-center gap-2">
          <FileText className="size-4 text-primary" />
          <h2 className="font-heading text-lg font-bold">
            {fill(C.documentsTitle, { month: formatMonth(month) })}
          </h2>
        </div>
        {documents.isLoading ? (
          <p className="text-sm text-muted-foreground">{t.common.loading}</p>
        ) : documents.isError ? (
          <p className="text-sm text-destructive">{t.common.error}</p>
        ) : docs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{C.documentsEmpty}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-3.5">{C.cols.person}</TableHead>
                  <TableHead className="px-3">{C.cols.document}</TableHead>
                  <TableHead className="px-3 text-right">{C.cols.courses}</TableHead>
                  <TableHead className="px-3 text-right">{C.cols.gross}</TableHead>
                  <TableHead className="px-3">{C.cols.status}</TableHead>
                  <TableHead className="px-3.5 text-right" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {docs.map((d) => (
                  <TableRow key={d.id} data-testid="billing-document-row">
                    <TableCell className="px-3.5 font-semibold">
                      {d.trainer_name}
                      {d.studio_name && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">{d.studio_name}</span>
                      )}
                    </TableCell>
                    <TableCell className="px-3 text-muted-foreground">
                      {kindLabel(d.kind)}{" "}
                      <span className="tabular-nums">
                        {d.number ?? fill(C.version, { version: d.version })}
                      </span>
                      {d.purpose === "coordination" && (
                        <span className="block text-xs">{t.billingBlocks.coordination.purpose}</span>
                      )}
                    </TableCell>
                    <TableCell className="px-3 text-right tabular-nums">{d.course_count}</TableCell>
                    <TableCell className="px-3 text-right tabular-nums">
                      {d.can_view_amounts && d.gross != null ? (
                        formatEuro(Number(d.gross))
                      ) : (
                        <span className="text-xs text-muted-foreground">{C.amountsHidden}</span>
                      )}
                    </TableCell>
                    <TableCell className="px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <BillingStatusBadge status={d.status} reviewDue={d.review_due} />
                        {d.paid_at && (
                          <Badge className="bg-success-bg font-medium text-success">{t.billingBlocks.trainer.paid}</Badge>
                        )}
                        {d.open_comments > 0 && (
                          <Badge className="gap-1 bg-warning-bg text-warning">
                            <MessageSquare className="size-3" />
                            {d.open_comments}
                          </Badge>
                        )}
                      </div>
                      <ChangeNote doc={d} />
                    </TableCell>
                    <TableCell className="px-3.5 text-right">
                      {d.can_view_amounts && (
                        <div className="flex justify-end gap-1.5">
                          {d.course_count > 0 && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="gap-1.5"
                              onClick={() => onCsv(d.id)}
                            >
                              <Download className="size-3.5" />
                              <span>{t.billingBlocks.trainer.coursesCsv}</span>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1.5"
                            onClick={() =>
                              pdfPreview.open(
                                previewItems,
                                previewItems.findIndex((p) => p.id === `billing-document:${d.id}`),
                              )
                            }
                            data-testid="pdf-preview"
                          >
                            <Eye className="size-3.5" />
                            <span>{t.pdfViewer.preview}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="gap-1.5"
                            onClick={() => onPdf(d.id, d.trainer_name)}
                          >
                            <Download className="size-3.5" />
                            <span>{C.downloadPdf}</span>
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {pdfError && <p className="mt-3 text-sm text-destructive">{C.errors.generic}</p>}
      </section>
      {pdfPreview.viewer}
    </div>
  );
}

/** Wer hat storniert/ersetzt bzw. das Storno oder die neue Version erstellt, und wann. */
function ChangeNote({ doc }: { doc: BillingDocumentListItem }) {
  const day = (ts: string) => new Date(ts).toLocaleDateString(intlLocale());
  let text: string | null = null;
  if ((doc.status === "cancelled" || doc.status === "superseded") && doc.changed_at) {
    text = fill(doc.status === "cancelled" ? C.cancelledBy : C.supersededBy, {
      name: doc.changed_by_name ?? C.automatic,
      date: day(doc.changed_at),
    });
  } else if (doc.kind === "cancellation") {
    text = fill(C.cancellationBy, { name: doc.created_by_name ?? C.automatic, date: day(doc.created_at) });
  } else if (doc.is_replacement) {
    text = fill(C.replacementBy, { name: doc.created_by_name ?? C.automatic, date: day(doc.created_at) });
  }
  if (!text) return null;
  return <p className="mt-1 text-xs text-muted-foreground">{text}</p>;
}
