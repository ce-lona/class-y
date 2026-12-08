"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Forward,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  Send,
  Undo2,
  X,
} from "lucide-react";
import { AdminEditCourseDrawer, type CorrectionRequestContext } from "@/components/admin-edit-course-drawer";
import { BillingBlock, BlockEmpty, IconAction, Modal, PdfIcon } from "@/components/billing/billing-ui";
import { buildBillingDocumentPdfFile, buildBillingDraftPdfFile, downloadBillingDocumentPdf } from "@/components/billing/billing-pdf";
import { BillingPayrollCard } from "@/components/billing/billing-payroll";
import { BillingTransferCard, type TransferFilter } from "@/components/billing/billing-transfer-card";
import { CorrectionHistoryAdmin } from "@/components/billing-corrections/correction-history-admin";
import { PointLine, pointText } from "@/components/billing-corrections/correction-ui";
import { CorrectionReviewDrawer } from "@/components/billing-corrections/correction-review-drawer";
import { CollapseToggle, CompactFilterBar, FilterPill, ListAvatar, useCollapsedList } from "@/components/list-page";
import { matchesSearch } from "@/components/list-toolbar";
import { usePdfPreview, type PdfPreviewItem } from "@/components/pdf-viewer";
import { ResolveOverdueDrawer } from "@/components/resolve-overdue-drawer";
import { HintBadge, StatusTag } from "@/components/status-tag";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useBillingCorrectionItems } from "@/hooks/useBillingCorrections";
import { useContractBillingOptions } from "@/hooks/useBillingRules";
import {
  useAdminApproveBillingDocument,
  useBillingComments,
  useBillingDocuments,
  useBillingPreview,
  useBillingSettings,
  useCancelBillingDocument,
  useDeferBillingCorrection,
  useDeferBillingCourses,
  useIssueBillingDocuments,
  useRejectCorrectionRequest,
  useUndoBillingCourseDeferral,
} from "@/hooks/useCreditNotes";
import {
  useCompanyPlatformInvoiceAdjustments,
  useCompanyPlatformInvoices,
  useEffectiveCompanyPrices,
} from "@/hooks/usePlatformInvoices";
import { useStudioAdminPermissions } from "@/hooks/useStudioAdminPermissions";
import { useStudios } from "@/hooks/useStudios";
import { useCompanySubstitutionReports } from "@/hooks/useSubstitutionReports";
import { isOpenForStudio } from "@/components/substitution-reports-admin";
import { canReadCompanyBilling, isBillingReadOnly } from "@/lib/billingAccess";
import { groupCorrectionCases, isTaken, type CorrectionCase } from "@/lib/billingCorrections";
import { formatEuro, formatMonth, isMonthOpen, shiftMonth } from "@/lib/billingExport";
import type { ManagedCompany } from "@/lib/companyAdmins";
import {
  creditNoteErrorCode,
  type BillingComment,
  type BillingDocumentListItem,
  type BillingPreviewRow,
  type IssueResult,
} from "@/lib/creditNotes";
import { fillTemplate as fill, formatDateDE, getInitials } from "@/lib/format";
import type { TagColor } from "@/lib/listFilters";
import type { MonitoringRow } from "@/lib/monitoring";
import { activeInvoiceForMonth } from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const B = t.billingPage;
const C = t.creditNotes;
const K = t.billingColumns;
const LS = t.listSchema.billing;
const L = t.billingColumns.late;
const CR = t.corrections.review;

/** released = nach Ablauf der Prüffrist zur Zahlung freigegeben (auto_approved). */
export type DocStatus = "open" | "correction_requested" | "released" | "approved" | "paid" | "cancelled";
/** Reihenfolge der Liste und der Filter-Pills. */
const DOC_STATUSES: DocStatus[] = ["open", "correction_requested", "released", "approved", "paid", "cancelled"];
/** In Prüfung=grau, Korrekturwunsch=sand, Freigegeben=salbei, Bezahlt=petrol, Storniert=koralle. */
const DOC_STATUS_COLOR: Record<DocStatus, TagColor> = {
  open: "gray",
  correction_requested: "sand",
  released: "sage",
  approved: "sage",
  paid: "petrol",
  cancelled: "coral",
};

export function docStatusValue(d: BillingDocumentListItem): DocStatus {
  if (d.kind === "cancellation") return "cancelled";
  if (d.paid_at) return "paid";
  switch (d.status) {
    case "open":
      return "open";
    case "correction_requested":
      return "correction_requested";
    case "auto_approved":
      return "released";
    case "approved":
    case "issued":
      return "approved";
    default:
      return "cancelled";
  }
}

const skipLabel = (reason: string) => C.skipReasons[reason as keyof typeof C.skipReasons] ?? reason;
// „Kurs ohne gültige Vereinbarung“ sagt neben „Keine gültige Vereinbarung in diesem Monat“ nichts Neues.
const skipReasonsDeduped = (reasons: readonly string[]) =>
  reasons.includes("no_active_contract") ? reasons.filter((r) => r !== "course_without_contract") : [...reasons];
// Fehlende Stammdaten (Gründe aus billing_master_data_gaps) für die Prüfung „Stammdaten der Trainer:innen“.
const MASTER_DATA_GAPS = new Set<string>(["name_missing", "address_missing", "iban_missing", "tax_number_missing", "consent_missing"]);
const SUPPLIER_GAP = "supplier_missing";
const gapLabel = (gap: string) => (gap === SUPPLIER_GAP ? B.gapSupplier : skipLabel(gap));
const initials = (name: string | null | undefined) => getInitials(name, "") || "?";

function ColumnHead({ label, count, right }: { label: string; count?: number; right?: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2 px-0.5 text-xs font-bold tracking-[.04em] text-muted-foreground uppercase">
      <span>{label}</span>
      {count != null && (
        <span className="rounded-full border border-border bg-muted px-1.5 text-[11px] font-semibold tracking-normal tabular-nums">
          {count}
        </span>
      )}
      {right && <span className="ml-auto font-normal tracking-normal normal-case tabular-nums">{right}</span>}
    </div>
  );
}

/** Zeile in den linken Karten: Avatar | Name, Tag, Details | Betrag | Aktion. */
function OpenRow({
  name,
  tag,
  details,
  amount,
  action,
  testId,
}: {
  name: ReactNode;
  tag: ReactNode;
  details?: ReactNode;
  amount?: ReactNode;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 border-t border-border px-3.5 py-2.5 text-[13px] first:border-t-0"
      data-testid={testId}
    >
      <ListAvatar initials={initials(typeof name === "string" ? name : null)} small />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="font-semibold">{name}</span>
          {tag}
        </div>
        {details && <div className="mt-0.5 text-xs [overflow-wrap:anywhere] text-muted-foreground">{details}</div>}
      </div>
      <div className="text-right font-semibold whitespace-nowrap tabular-nums">{amount}</div>
      <div className="flex shrink-0 items-center justify-end">{action}</div>
    </div>
  );
}

/**
 * Abrechnung › Freelancer dreispaltig: oben die Monatskarte mit Checks, darunter „Offen“ (Zu prüfen,
 * Korrekturen, Neu zu erstellen), „Erstellt“ (alle Gutschriften des Monats mit Filter und Suche) und
 * „Überweisung“. Unter ~1180px stehen die Spalten untereinander.
 *
 * Mit `kind="statement"` dasselbe für Angestellte (Tätigkeitsnachweise, siehe BillingEmployeesBoard):
 * rechts die Lohnliste statt der Überweisung, ohne „Auf nächste Gutschrift“ und Abrechnungsnummer-Check.
 *
 * Beim Monatswechsel mit `key={month}` neu aufsetzen (Filter, Suche, Rückmeldungen).
 *
 * Erstellen, Freigeben, Ablehnen und Korrigieren dürfen Company-Admins und die Kurskoordination mit
 * dem Recht „Abrechnungen ausstellen“; die Buchhaltung sieht die Belege und die Überweisung.
 */
export function BillingFreelancerBoard({
  company,
  month,
  kind = "credit_note",
}: {
  company: ManagedCompany;
  month: string;
  kind?: "credit_note" | "statement";
}) {
  const isCredit = kind === "credit_note";
  // Texte: Gutschrift-Fassung, unter Angestellte mit den Nachweis-Abweichungen überschrieben.
  const KT = isCredit ? K : { ...K, ...K.statement };
  const readOnly = isBillingReadOnly(company.role);
  const isAdmin = company.role === "company_admin";
  const canReadAll = canReadCompanyBilling(company.role);
  const { data: settings } = useBillingSettings(readOnly ? undefined : company.id);
  const { data: permissions } = useStudioAdminPermissions(isAdmin || readOnly ? undefined : company.id);
  const canIssue = !readOnly && (isAdmin || permissions?.billing === "allowed");
  const monthOpen = isMonthOpen(month);

  const preview = useBillingPreview({ companyId: company.id, month, enabled: !!settings && canIssue });
  const substReports = useCompanySubstitutionReports(canIssue && isCredit ? company.id : undefined, null);
  const documents = useBillingDocuments(company.id, month);
  const comments = useBillingComments(company.id, month, !readOnly);
  const correctionItems = useBillingCorrectionItems(company.id, month, !readOnly);
  const issue = useIssueBillingDocuments(company.id);
  const approve = useAdminApproveBillingDocument(company.id);
  const reject = useRejectCorrectionRequest(company.id);
  const defer = useDeferBillingCourses(company.id);
  const deferCorrection = useDeferBillingCorrection(company.id);
  const cancelDoc = useCancelBillingDocument(company.id);
  const undoDefer = useUndoBillingCourseDeferral(company.id);
  const { data: billingOptions } = useContractBillingOptions(company.id, isAdmin && isCredit);
  const { data: platformInvoices } = useCompanyPlatformInvoices(canReadAll ? company.id : undefined);
  const { data: studios } = useStudios(company.id);
  const invoicedBy = activeInvoiceForMonth(platformInvoices, month);
  const { data: adjustments } = useCompanyPlatformInvoiceAdjustments(canReadAll && invoicedBy ? company.id : undefined);
  const prices = useEffectiveCompanyPrices(company.id, canReadAll && !!invoicedBy);
  const pdfPreview = usePdfPreview();

  const [confirming, setConfirming] = useState<"new" | "changed" | null>(null);
  const [result, setResult] = useState<IssueResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<DocStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [rejecting, setRejecting] = useState<BillingDocumentListItem | null>(null);
  const [deferring, setDeferring] = useState<BillingPreviewRow | null>(null);
  const [approving, setApproving] = useState<BillingDocumentListItem | null>(null);
  const [rejectComment, setRejectComment] = useState("");
  const [cancelling, setCancelling] = useState<BillingDocumentListItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [correcting, setCorrecting] = useState<CorrectionRequestContext | null>(null);
  // Korrekturwunsch zu einer bezahlten Gutschrift: Auswahl „Auf nächste Gutschrift“ / „Storno und neue Gutschrift“.
  const [paidCorrect, setPaidCorrect] = useState<BillingDocumentListItem | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [resolveRow, setResolveRow] = useState<MonitoringRow | null>(null);
  const createdRef = useRef<HTMLDivElement>(null);


  const rows = useMemo(() => (preview.data ?? []).filter((r) => r.kind === kind), [preview.data, kind]);
  const skipped = rows.filter((r) => r.skip_reasons.length > 0);
  const ok = rows.filter((r) => r.skip_reasons.length === 0);
  const changed = ok.filter((r) => r.change === "changed");
  const fresh = ok.filter((r) => r.change === "new");

  const docs = useMemo(
    () =>
      (documents.data ?? [])
        .filter((d) => (isCredit ? d.kind === "credit_note" || d.kind === "cancellation" : d.kind === "statement"))
        .sort(
          (a, b) =>
            DOC_STATUSES.indexOf(docStatusValue(a)) - DOC_STATUSES.indexOf(docStatusValue(b)) ||
            (a.trainer_name ?? "").localeCompare(b.trainer_name ?? "", "de"),
        ),
    [documents.data, isCredit],
  );
  const requestComments = useMemo(() => {
    const byDoc = new Map<string, BillingComment>();
    for (const c of comments.data ?? []) {
      if (c.resolved_at || c.kind !== "correction_request") continue;
      const prev = byDoc.get(c.document_id);
      if (!prev || c.created_at > prev.created_at) byDoc.set(c.document_id, c);
    }
    return byDoc;
  }, [comments.data]);
  // Korrekturwünsche mit Punkten (Korrektur mit Vorschlägen), je Beleg dieses Tabs.
  const cases = useMemo(
    () => groupCorrectionCases(correctionItems.data ?? []).filter((c) => c.document_kind === kind),
    [correctionItems.data, kind],
  );
  const openCaseByDoc = useMemo(() => {
    const byDoc = new Map<string, CorrectionCase>();
    for (const c of cases) if (!c.resolved_at && !byDoc.has(c.document_id)) byDoc.set(c.document_id, c);
    return byDoc;
  }, [cases]);
  const finishedCaseDocs = new Set(cases.filter((c) => c.resolved_at).map((c) => c.document_id));
  // Nach „Fertig“ wartet der Beleg unter „Korrekturen“ auf die neue Version und steht nicht mehr unter „Zu prüfen“.
  const requests = docs.filter(
    (d) =>
      d.kind === kind &&
      d.status === "correction_requested" &&
      (requestComments.has(d.id) || openCaseByDoc.has(d.id) || !finishedCaseDocs.has(d.id)),
  );
  // Belege, die über „Vertragsart falsch“ schon ersetzt sind, deren Wunsch aber noch offene Punkte hat.
  const orphanCases = Array.from(openCaseByDoc.values()).filter((c) => !requests.some((d) => d.id === c.document_id));
  const reviewingCase = reviewing ? cases.find((c) => c.comment_id === reviewing) ?? null : null;

  // Stammdaten der Trainer:innen: Lücken aus der Berechnung (billing_master_data_gaps über die
  // Gründe der Übersprungenen) plus fehlende Abrechnungsnummer (nur Admins sehen die Vereinbarungen,
  // nur bei Gutschriften; unter Angestellte bleiben die Lücken, die den Nachweis blockieren).
  const masterDataGaps = useMemo(() => {
    const byTrainer = new Map<string, { row: BillingPreviewRow; gaps: string[] }>();
    for (const r of rows) {
      const gaps: string[] = r.skip_reasons.filter((g) => MASTER_DATA_GAPS.has(g));
      const options = (billingOptions ?? []).filter((o) => o.trainer_id === r.trainer_id);
      const counts = r.skip_reasons.length > 0 || Number(r.gross) > 0;
      if (isCredit && counts && options.length > 0 && !options.some((o) => !!o.supplier_number?.trim())) gaps.push(SUPPLIER_GAP);
      if (gaps.length === 0) continue;
      const entry = byTrainer.get(r.trainer_id);
      if (entry) entry.gaps = Array.from(new Set([...entry.gaps, ...gaps]));
      else byTrainer.set(r.trainer_id, { row: r, gaps });
    }
    return Array.from(byTrainer.values()).sort((a, b) =>
      (a.row.trainer_name ?? "").localeCompare(b.row.trainer_name ?? "", "de"),
    );
  }, [rows, billingOptions, isCredit]);
  const [gapsOpen, setGapsOpen] = useState(false);

  const lastIssue = docs.reduce<string | null>((max, d) => (max == null || d.issue_date > max ? d.issue_date : max), null);
  const runDate = settings ? `${shiftMonth(month, 1).slice(0, 8)}${String(settings.run_day).padStart(2, "0")}` : null;
  const toCheck = canIssue ? skipped.length + requests.length + orphanCases.length : 0;
  const statusLine = [
    lastIssue
      ? fill(isCredit ? B.createdAt : B.statementsCreatedAt, { date: formatDateDE(lastIssue) })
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
    settings ? (settings.review_days === 1 ? B.reviewDaysOne : fill(B.reviewDays, { days: settings.review_days })) : null,
    toCheck > 0 ? fill(K.toCheck, { count: toCheck }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  async function onIssue() {
    const change = confirming;
    setConfirming(null);
    setResult(null);
    setNotice(null);
    if (!change) return;
    try {
      setResult(await issue.mutateAsync({ month, kind, change }));
    } catch {
      // Fehler in der Monatskarte
    }
  }

  async function run(action: () => Promise<unknown>, success?: string) {
    setActionError(null);
    setNotice(null);
    try {
      await action();
      if (success) setNotice(success);
    } catch (err) {
      const code = creditNoteErrorCode(err) as keyof typeof C.errors;
      setActionError(C.errors[code] ?? C.errors.generic);
    }
  }

  async function onCancelDoc() {
    if (!cancelling || !cancelReason.trim()) return;
    const doc = cancelling;
    const reason = cancelReason.trim();
    setCancelling(null);
    setCancelReason("");
    await run(
      () => cancelDoc.mutateAsync({ documentId: doc.id, reason }),
      fill(doc.paid_at ? K.cancelDonePaid : K.cancelDone, { number: doc.number ?? "", name: doc.trainer_name ?? "" }),
    );
  }

  async function onReject() {
    if (!rejecting) return;
    const doc = rejecting;
    const comment = rejectComment.trim();
    setRejecting(null);
    setRejectComment("");
    await run(
      () => reject.mutateAsync({ documentId: doc.id, comment: comment || null }),
      comment ? K.rejectedWithComment : K.rejected,
    );
  }

  // ── Nachmeldungen ──────────────────────────────────────────────────
  async function onDefer() {
    if (!deferring) return;
    const r = deferring;
    setDeferring(null);
    await run(async () => {
      const res = await defer.mutateAsync({ month, trainerId: r.trainer_id });
      setNotice(
        fill(res.count === 1 ? L.deferredOne : L.deferred, {
          count: res.count,
          name: r.trainer_name,
          month: formatMonth(res.target_month.slice(0, 7)),
        }),
      );
    });
  }

  /** Kontext für „Korrigieren“ (Kurs-Drawer mit dem Text des Korrekturwunsches). */
  const correctionContext = (d: BillingDocumentListItem): CorrectionRequestContext => {
    const comment = requestComments.get(d.id);
    return {
      trainerId: d.trainer_id,
      trainerName: d.trainer_name ?? "",
      body: comment?.body ?? "",
      createdAt: comment?.created_at ?? d.issue_date,
      number: d.number,
      month,
    };
  };
  /** Noch nicht abgerechnete Kurse der Person (Zeile unter „Korrekturen“) → Differenz zur alten Gutschrift. */
  const changedFor = (d: BillingDocumentListItem) =>
    changed.find((r) => r.trainer_id === d.trainer_id && r.current_document_id === d.id) ?? null;

  async function onPaidCorrectNext() {
    const d = paidCorrect;
    if (!d) return;
    setPaidCorrect(null);
    if (!changedFor(d)) {
      // Erst den fehlenden Kurs eintragen, dann erneut „Auf nächste Gutschrift“.
      setActionError(null);
      setNotice(K.paidCorrectNextEnter);
      setCorrecting(correctionContext(d));
      return;
    }
    await run(async () => {
      const res = await deferCorrection.mutateAsync(d.id);
      setNotice(
        fill(res.count === 1 ? K.paidDeferredOne : K.paidDeferred, {
          count: res.count,
          name: d.trainer_name ?? "",
          month: formatMonth(res.target_month.slice(0, 7)),
        }),
      );
    });
  }

  function onPaidCorrectStorno() {
    const d = paidCorrect;
    if (!d) return;
    setPaidCorrect(null);
    setCorrecting(correctionContext(d));
  }

  // Überweisung, in die eine Differenz aus Korrekturen kommt: der neueste Abrechnungsmonat
  // (in der Regel der Vormonat von heute), mindestens der gewählte Monat.
  const prevCalendarMonth = shiftMonth(`${new Date().toISOString().slice(0, 7)}-01`, -1);
  const transferMonth = prevCalendarMonth > month ? prevCalendarMonth : month;

  async function onUndoDefer(r: BillingPreviewRow) {
    await run(
      () => undoDefer.mutateAsync({ month, trainerId: r.trainer_id }),
      fill(L.undone, { name: r.trainer_name }),
    );
  }

  // Nur vergangene Monate: noch nicht abgerechnete Kurse auf die nächste Gutschrift schieben
  // (nur Freelancer; unter Angestellte gab es das nie).
  const deferButton = (r: BillingPreviewRow) =>
    isCredit &&
    canIssue && !monthOpen && r.purpose === "courses" && r.course_count > 0 ? (
      <IconAction
        label={L.defer}
        testId="defer-billing-courses"
        disabled={defer.isPending}
        onClick={() => setDeferring(r)}
      >
        <Forward className="size-4" />
      </IconAction>
    ) : null;
  const undoDeferButton = (r: BillingPreviewRow) =>
    canIssue && r.extras?.late && r.change !== "unchanged" ? (
      <IconAction
        label={L.undo}
        testId="undo-billing-deferral"
        disabled={undoDefer.isPending}
        onClick={() => onUndoDefer(r)}
      >
        <Undo2 className="size-4" />
      </IconAction>
    ) : null;
  const lateTag = (r: BillingPreviewRow) =>
    r.extras?.late ? (
      <HintBadge tone="info" title={lateDetails(r) ?? undefined}>
        {L.tag}
      </HintBadge>
    ) : null;
  const lateDetails = (r: BillingPreviewRow) => {
    const late = r.extras?.late;
    if (!late) return null;
    const months = late.months.map((m) => formatMonth(m)).join(", ");
    return late.count === 1 ? fill(L.detailsOne, { months }) : fill(L.details, { count: late.count, months });
  };
  const rowActions = (r: BillingPreviewRow, extra?: ReactNode) => (
    <div className="flex items-center">
      {undoDeferButton(r)}
      {deferButton(r)}
      {extra}
    </div>
  );

  function showFilter(next: DocStatus | "all") {
    setFilter(next);
    setSearch("");
    // Unter ~1180px steht die Liste weiter oben: hinscrollen.
    if (typeof window !== "undefined" && window.innerWidth < 1180) {
      createdRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // ── PDFs ───────────────────────────────────────────────────────────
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
  const openDocPdf = (d: BillingDocumentListItem) =>
    pdfPreview.open(docItems, docItems.findIndex((i) => i.id === `billing-document:${d.id}`));
  const docPdfButton = (d: BillingDocumentListItem) =>
    d.can_view_amounts ? (
      <IconAction label={B.pdfPreview} testId="pdf-preview" onClick={() => openDocPdf(d)}>
        <PdfIcon />
      </IconAction>
    ) : null;

  const draftKey = (r: BillingPreviewRow) => `billing-draft:${r.trainer_id}:${r.kind}:${r.purpose}:${month}:${r.gross}`;
  const draftItems: PdfPreviewItem[] = [...changed, ...fresh].map((r) => ({
    id: draftKey(r),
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
  const draftButton = (r: BillingPreviewRow) => (
    <IconAction
      label={B.draftPreview}
      testId="draft-preview"
      onClick={() => pdfPreview.open(draftItems, draftItems.findIndex((i) => i.id === draftKey(r)))}
    >
      <PdfIcon />
    </IconAction>
  );

  const fixLink = (r: BillingPreviewRow) => {
    if (isAdmin) return `/team?person=${encodeURIComponent(r.trainer_id)}`;
    if (company.role !== "coordinator") return null;
    const reason = r.skip_reasons[0];
    return reason === "course_without_contract" || reason === "no_active_contract" ? "/trainers" : "/trainers?group=todo";
  };

  const kuMark = (r: BillingPreviewRow) =>
    r.kleinunternehmer ? <small className="font-normal text-muted-foreground">§ 19</small> : null;
  const contentLine = (r: BillingPreviewRow) =>
    [
      r.purpose === "coordination" ? B.coordination : r.course_count === 1 ? B.coursesOne : fill(B.courses, { count: r.course_count }),
      r.extras?.provision ? B.provision : null,
      r.purpose !== "coordination" && r.extras?.coordination?.length ? B.coordination : null,
      lateDetails(r),
    ]
      .filter(Boolean)
      .join(" · ");

  const issueBlockedReason = issue.isPending
    ? null
    : monthOpen
      ? B.monthOpen
      : !settings?.billing_address_complete
        ? t.hints.issueNoAddress
        : null;
  const issueButton = (change: "new" | "changed", count: number) => (
    <Button
      size="sm"
      className="gap-1.5"
      disabled={count === 0 || monthOpen || issue.isPending || !settings?.billing_address_complete}
      disabledReason={count === 0 ? null : issueBlockedReason}
      onClick={() => setConfirming(change)}
      data-testid={change === "new" ? "issue-billing-fresh" : "issue-billing-corrections"}
    >
      <Send className="size-3.5" />
      {issue.isPending && issue.variables?.change === change
        ? C.issuing
        : change === "new"
          ? KT.issueFresh
          : K.issueCorrections}
    </Button>
  );

  // ── Spalte 1: Offen ────────────────────────────────────────────────
  /** Korrekturwunsch mit Punkten: kompakte Liste, „Ablehnen“ (ganzer Wunsch) und „Vorschläge prüfen“. */
  const caseRow = (c: CorrectionCase, d: BillingDocumentListItem | null) => {
    const anyTaken = c.items.some((i) => isTaken(i.status));
    return (
      <div
        key={`case-${c.comment_id}`}
        className="flex gap-2.5 border-t border-border px-3.5 py-2.5 text-[13px] first:border-t-0"
        data-testid="billing-correction-request"
      >
        <ListAvatar initials={initials(c.trainer_name)} small className="mt-px" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex min-h-6 items-center gap-1.5">
            <span className="truncate font-semibold">{c.trainer_name}</span>
            <HintBadge tone="warn">{K.tagRequest}</HintBadge>
            <span className="ml-auto font-semibold whitespace-nowrap tabular-nums">
              {d?.gross != null ? formatEuro(Number(d.gross)) : ""}
            </span>
            {d && docPdfButton(d)}
          </div>
          {d?.paid_at && (
            <p className="-mt-1 text-[12px] text-muted-foreground" data-testid="billing-correction-paid">
              {fill(K.paidSub, { month: formatMonth(month.slice(0, 7)), date: formatDateDE(d.paid_at.slice(0, 10)) })}
            </p>
          )}
          <div className="flex flex-col gap-1" data-testid="billing-correction-points">
            {c.items.map((i) => (
              <PointLine key={i.id} kind={i.kind} text={pointText(i)} status={i.status} testId="billing-correction-point" />
            ))}
          </div>
          {c.body && (
            <p
              className="border-l-2 border-warning py-px pl-2.5 text-[12.5px] leading-snug whitespace-pre-wrap text-foreground"
              data-testid="billing-comment"
            >
              {c.body}
            </p>
          )}
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground tabular-nums">
              {c.document_number ?? fill(C.version, { version: c.document_version ?? 1 })}
            </span>
            {d && !anyTaken && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-muted-foreground"
                disabled={reject.isPending}
                onClick={() => setRejecting(d)}
                data-testid="reject-correction"
              >
                {K.reject}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-7"
              onClick={() => setReviewing(c.comment_id)}
              data-testid="review-correction"
            >
              {fill(CR.pointsButton, { count: c.items.length })}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  // Offene Vertretungsmeldungen im Monat: Hinweis unter „Zu prüfen“ (Kurs wechselt evtl. noch die Person).
  const openSubstReports = (substReports.data ?? []).filter(
    (r) => isOpenForStudio(r) && r.date.slice(0, 7) === month.slice(0, 7),
  ).length;
  const reviewRows = useCollapsedList<ReactNode>([
        ...(openSubstReports > 0
          ? [
              <div
                key="subst-reports"
                className="flex items-center gap-2.5 border-t border-border px-3.5 py-2.5 text-[13px] first:border-t-0"
                data-testid="billing-subst-reports"
              >
                <Repeat className="size-4 shrink-0 text-link-600 dark:text-link-400" />
                <span className="min-w-0 flex-1">
                  {openSubstReports === 1
                    ? t.substReports.billingHintOne
                    : fill(t.substReports.billingHint, { count: openSubstReports })}
                </span>
                <Link
                  href="/monitoring?view=substitutions"
                  className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-semibold whitespace-nowrap text-primary hover:bg-accent"
                >
                  {t.substReports.billingHintLink}
                  <ChevronRight className="size-3.5" />
                </Link>
              </div>,
            ]
          : []),
        ...skipped.map((r) => {
          const href = fixLink(r);
          const reasons = skipReasonsDeduped(r.skip_reasons);
          return (
            <OpenRow
              key={`skipped-${r.trainer_id}-${r.purpose}`}
              testId="billing-preview-row"
              name={r.trainer_name}
              tag={
                <HintBadge tone="danger" className="max-w-full shrink whitespace-normal">
                  {skipLabel(reasons[0])}
                </HintBadge>
              }
              details={reasons.length > 1 ? reasons.slice(1).map(skipLabel).join(" · ") : B.fixProfile}
              action={
                <>
                  {undoDeferButton(r)}
                  {href ? (
                    <Link
                      href={href}
                      className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-semibold whitespace-nowrap text-primary hover:bg-accent"
                    >
                      {K.profileLink}
                      <ChevronRight className="size-3.5" />
                    </Link>
                  ) : null}
                </>
              }
            />
          );
        }),
        ...orphanCases.map((c) => caseRow(c, null)),
        ...requests.map((d) => {
          const comment = requestComments.get(d.id);
          const ready = changed.some((r) => r.current_document_id === d.id);
          const withPoints = openCaseByDoc.get(d.id);
          if (withPoints && withPoints.items.length > 0) return caseRow(withPoints, d);
          return (
            <div
              key={d.id}
              className="flex gap-2.5 border-t border-border px-3.5 py-2.5 text-[13px] first:border-t-0"
              data-testid="billing-correction-request"
            >
              <ListAvatar initials={initials(d.trainer_name)} small className="mt-px" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex min-h-6 items-center gap-1.5">
                  <span className="truncate font-semibold">{d.trainer_name}</span>
                  <HintBadge tone="warn">{K.tagRequest}</HintBadge>
                  <span className="ml-auto font-semibold whitespace-nowrap tabular-nums">
                    {d.gross != null ? formatEuro(Number(d.gross)) : ""}
                  </span>
                  {docPdfButton(d)}
                </div>
                {d.paid_at && (
                  <p className="-mt-1 text-[12px] text-muted-foreground" data-testid="billing-correction-paid">
                    {fill(K.paidSub, { month: formatMonth(month.slice(0, 7)), date: formatDateDE(d.paid_at.slice(0, 10)) })}
                  </p>
                )}
                {comment && (
                  <p
                    className="border-l-2 border-warning py-px pl-2.5 text-[12.5px] leading-snug whitespace-pre-wrap text-foreground"
                    data-testid="billing-comment"
                  >
                    {comment.body}
                  </p>
                )}
                {ready && <p className="text-xs text-success">{K.correctionReady}</p>}
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground tabular-nums">
                    {d.number ?? fill(C.version, { version: d.version })}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-muted-foreground"
                    disabled={reject.isPending}
                    onClick={() => setRejecting(d)}
                    data-testid="reject-correction"
                  >
                    {K.reject}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() => (d.paid_at && isCredit ? setPaidCorrect(d) : setCorrecting(correctionContext(d)))}
                    data-testid="correct-correction"
                  >
                    {d.paid_at && isCredit ? K.correctMenu : K.correct}
                  </Button>
                </div>
              </div>
            </div>
          );
        }),
  ]);
  const reviewCard =
    canIssue && reviewRows.total > 0 ? (
      <BillingBlock icon={<AlertTriangle />} title={K.reviewTitle} count={reviewRows.total} testId="billing-review">
        {reviewRows.visible}
        <CollapseToggle list={reviewRows} testId="billing-review-toggle" />
      </BillingBlock>
    ) : null;

  const changedRows = useCollapsedList(changed);
  /** „Aus Korrekturwunsch“: was die übernommenen Punkte geändert haben (eigene und gestrichene Kurse). */
  const fromRequest = (r: BillingPreviewRow): string | null => {
    const own = cases
      .filter((c) => c.resolved_at && c.trainer_id === r.trainer_id && (!r.current_document_id || c.document_id === r.current_document_id))
      .flatMap((c) => c.items)
      .filter((i) => isTaken(i.status));
    const struck = cases
      .flatMap((c) => c.items)
      .filter((i) => i.strike_other && isTaken(i.status) && i.other_trainer_id === r.trainer_id && i.trainer_id !== r.trainer_id);
    if (own.length === 0 && struck.length === 0) return null;
    const count = (k: string) => own.filter((i) => i.kind === k).length;
    const added = count("missing_session");
    const parts = [
      added ? fill(added === 1 ? CR.whatAdded : CR.whatAddedMany, { count: added }) : null,
      count("extra_session") ? fill(CR.whatCancelled, { count: count("extra_session") }) : null,
      count("session_change") ? fill(CR.whatChanged, { count: count("session_change") }) : null,
      count("contract_rate") ? CR.whatRate : null,
      struck.length
        ? fill(struck.length === 1 ? CR.whatStruck : CR.whatStruckMany, { count: struck.length, name: struck[0].trainer_name })
        : null,
    ].filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  };
  const freshRows = useCollapsedList(fresh);

  // ── Nachberechnung auf der nächsten class-y-Rechnung (Migration 20261207210000) ──
  // Ist der Monat schon über class-y abgerechnet, zeigt die Karte „Neu“ bzw. „Korrekturen“, wie viele
  // aktive Personen die nächste Rechnung zusätzlich berechnet: was die Datenbank schon zählt (Personen
  // mit erfassten Kursen ohne Gutschrift, neue Belege) plus Korrekturen, die eine bestehende Gutschrift
  // erst über die Freigrenze heben.
  const nextInvoiceMonth = (() => {
    const current = `${new Date().toISOString().slice(0, 7)}-01`;
    let m = shiftMonth(month, 1);
    while (m < current && activeInvoiceForMonth(platformInvoices, m)) m = shiftMonth(m, 1);
    return m;
  })();
  const surcharge = (() => {
    if (!invoicedBy) return null;
    const lines = (adjustments ?? []).filter((l) => l.adjusts_invoice_id === invoicedBy.id);
    let count = lines.reduce((sum, l) => sum + l.quantity, 0);
    let amount = lines.reduce((sum, l) => sum + l.amount, 0);
    if (isCredit) {
      const unit =
        Number(invoicedBy.snapshot.lines.find((l) => l.key === "freelancers")?.unit_price ?? 0) || prices.freelancerAmount;
      const deduction = (r: BillingPreviewRow) => Number(r.extras?.deduction?.amount ?? 0);
      for (const r of changed) {
        if (r.purpose !== "courses" || (r.employment_type ?? "freelancer") !== "freelancer") continue;
        const current = docs.find((d) => d.id === r.current_document_id);
        if (!current || current.net == null) continue;
        const before = Number(current.net) + deduction(r);
        const after = Number(r.net) + deduction(r);
        if (before < prices.freelancerMinNet && after >= prices.freelancerMinNet) {
          count += 1;
          amount += unit;
        }
      }
    }
    return count > 0 ? { count, amount } : null;
  })();
  const surchargeHint = (testId: string) =>
    surcharge ? (
      <p
        className="flex items-start gap-2 border-t border-border bg-info-bg px-3.5 py-2 text-xs text-info"
        data-testid={testId}
      >
        <Info className="mt-px size-3.5 shrink-0" />
        <span>
          {fill(surcharge.count === 1 ? K.surchargeOne : K.surcharge, {
            month: formatMonth(nextInvoiceMonth.slice(0, 7)).split(" ")[0],
            count: surcharge.count,
            amount: formatEuro(surcharge.amount),
          })}
        </span>
      </p>
    ) : null;

  const correctionsCard = (
    <BillingBlock
      icon={<RefreshCw />}
      title={K.correctionsTitle}
      count={changed.length}
      action={issueButton("changed", changed.length)}
      testId="billing-corrections"
    >
      {changed.length === 0 ? (
        <BlockEmpty>{KT.correctionsEmpty}</BlockEmpty>
      ) : (
        <>
          {changedRows.visible.map((r) => (
            <OpenRow
              key={`changed-${r.trainer_id}-${r.purpose}`}
              testId="billing-preview-row"
              name={r.trainer_name}
              tag={
                <>
                  {kuMark(r)}
                  {lateTag(r)}
                  {fromRequest(r) && <HintBadge tone="info">{CR.fromRequest}</HintBadge>}
                </>
              }
              details={
                <>
                  {fromRequest(r) && <span className="block">{fromRequest(r)}</span>}
                  {r.extras?.late && <span className="block">{lateDetails(r)}</span>}
                  {r.changed_lines > 0 && (
                    <span className="block">
                      {r.changed_lines === 1 ? B.changedLinesOne : fill(B.changedLines, { count: r.changed_lines })}
                    </span>
                  )}
                  {r.current_number && <span className="block">{fill(B.replacesStorno, { number: r.current_number })}</span>}
                </>
              }
              amount={
                <>
                  {r.current_gross != null && (
                    <s className="block text-xs font-normal text-muted-foreground">{formatEuro(Number(r.current_gross))}</s>
                  )}
                  {formatEuro(Number(r.gross))}
                </>
              }
              action={rowActions(r, draftButton(r))}
            />
          ))}
          <CollapseToggle list={changedRows} testId="billing-corrections-toggle" />
          <p className="border-t border-border bg-muted px-3.5 py-2 text-xs text-muted-foreground">{KT.correctionsHint}</p>
          {surchargeHint("billing-corrections-surcharge")}
        </>
      )}
      {cases.some((c) => c.items.length > 0) && <CorrectionHistoryAdmin cases={cases} />}
    </BillingBlock>
  );

  const freshCard = (
    <BillingBlock
      icon={<Plus />}
      title={K.freshTitle}
      count={fresh.length}
      action={issueButton("new", fresh.length)}
      testId="billing-fresh"
    >
      {fresh.length === 0 ? (
        <BlockEmpty>{monthOpen ? B.monthOpen : KT.freshEmpty}</BlockEmpty>
      ) : (
        <>
          {freshRows.visible.map((r) => (
            <OpenRow
              key={`fresh-${r.trainer_id}-${r.purpose}`}
              testId="billing-preview-row"
              name={r.trainer_name}
              tag={
                <>
                  {kuMark(r)}
                  {lateTag(r)}
                </>
              }
              details={contentLine(r)}
              amount={formatEuro(Number(r.gross))}
              action={rowActions(r, draftButton(r))}
            />
          ))}
          <CollapseToggle list={freshRows} testId="billing-fresh-toggle" />
          {changed.length === 0 && surchargeHint("billing-fresh-surcharge")}
        </>
      )}
    </BillingBlock>
  );

  // ── Spalte 2: Erstellt ─────────────────────────────────────────────
  const counts = DOC_STATUSES.map((s) => ({ s, n: docs.filter((d) => docStatusValue(d) === s).length }));
  const activeFilter = filter !== "all" && counts.find((c) => c.s === filter)?.n ? filter : "all";
  const visible = docs.filter(
    (d) =>
      (activeFilter === "all" || docStatusValue(d) === activeFilter) &&
      matchesSearch(search, d.trainer_name, d.number),
  );
  // Lange Liste gekürzt; bei Suche oder Filter-Pill ≠ Alle stehen alle Treffer da.
  const createdRows = useCollapsedList(visible, { expanded: search.trim() !== "" || activeFilter !== "all" });
  const createdSum = docs
    .filter((d) => d.kind === kind && docStatusValue(d) !== "cancelled" && d.gross != null)
    .reduce((acc, d) => acc + Number(d.gross), 0);
  const anyAmounts = docs.some((d) => d.can_view_amounts);

  const filterBar =
    docs.length > 0 ? (
      <CompactFilterBar
        pillsLabel={K.filterLabel}
        search={search}
        onSearch={setSearch}
        searchPlaceholder={LS.searchPlaceholder}
        pillsTestId="billing-status-pills"
        searchTestId="billing-search"
        searchOpenTestId="billing-search-open"
      >
        <FilterPill
          pill={{ label: K.all, count: docs.length, active: activeFilter === "all" }}
          onClick={() => setFilter("all")}
        />
        {counts
          .filter((c) => c.n > 0)
          .map((c) => (
            <FilterPill
              key={c.s}
              pill={{ label: K.status[c.s], count: c.n, active: activeFilter === c.s, color: DOC_STATUS_COLOR[c.s] }}
              onClick={() => setFilter(c.s)}
            />
          ))}
      </CompactFilterBar>
    ) : null;

  const createdList = (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="billing-created">
      {documents.isLoading ? (
        <BlockEmpty>{t.common.loading}</BlockEmpty>
      ) : documents.isError ? (
        <p className="px-4 py-3 text-sm text-destructive">{t.common.error}</p>
      ) : docs.length === 0 ? (
        <BlockEmpty>{KT.createdEmpty}</BlockEmpty>
      ) : (
        <>
          <div className="hidden grid-cols-[30px_minmax(0,1fr)_168px_88px_104px] items-center gap-2 border-b border-border px-3.5 py-2 text-[11px] font-semibold text-muted-foreground sm:grid">
            <span />
            <span>{K.headPerson}</span>
            <span>{LS.colStatus}</span>
            <span className="text-right">{LS.colAmount}</span>
            <span className="sr-only">{LS.colActions}</span>
          </div>
          {visible.length === 0 ? (
            <BlockEmpty>{K.noMatches}</BlockEmpty>
          ) : (
            createdRows.visible.map((d) => {
              const status = docStatusValue(d);
              const tag = (
                <StatusTag
                  color={DOC_STATUS_COLOR[status]}
                  title={
                    status === "open" && d.review_due
                      ? fill(B.reviewUntil, { date: formatDateDE(d.review_due) })
                      : d.status === "auto_approved"
                        ? B.status.autoApprovedHint
                        : undefined
                  }
                >
                  {K.status[status]}
                </StatusTag>
              );
              return (
                <div
                  key={d.id}
                  className={cn(
                    "grid grid-cols-[30px_minmax(0,1fr)_auto_auto] items-center gap-2 border-t border-border px-3.5 py-2 text-[13px] first:border-t-0 sm:grid-cols-[30px_minmax(0,1fr)_168px_88px_104px]",
                    status === "cancelled" && "opacity-60",
                  )}
                  data-testid="billing-document-row"
                >
                  <ListAvatar initials={initials(d.trainer_name)} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">
                      {d.trainer_name}
                      {d.purpose === "coordination" && (
                        <small className="ml-1 font-normal text-muted-foreground">{B.coordination}</small>
                      )}
                    </div>
                    <div className="truncate text-[11.5px] text-muted-foreground tabular-nums">
                      {d.number ?? fill(C.version, { version: d.version })}
                    </div>
                    <div className="mt-1 sm:hidden">{tag}</div>
                  </div>
                  <div className="hidden min-w-0 sm:block">{tag}</div>
                  <div className="text-right font-semibold whitespace-nowrap tabular-nums">
                    {d.can_view_amounts && d.gross != null ? (
                      formatEuro(Number(d.gross))
                    ) : (
                      <span className="text-xs font-normal text-muted-foreground">{C.amountsHidden}</span>
                    )}
                  </div>
                  <div className="flex items-center justify-end">
                    {canIssue && status === "open" && d.kind === kind && (
                      <IconAction
                        label={K.approveNow}
                        testId="approve-now"
                        disabled={approve.isPending}
                        onClick={() => setApproving(d)}
                      >
                        <Check className="size-4" />
                      </IconAction>
                    )}
                    {canIssue &&
                      d.kind === kind &&
                      (status === "open" || status === "released" || status === "approved" || status === "paid") && (
                        <IconAction
                          label={K.adminCorrect}
                          testId="admin-correct"
                          onClick={() => {
                            setActionError(null);
                            setNotice(fill(K.adminCorrectNotice, { name: d.trainer_name ?? "" }));
                            setCorrecting({ ...correctionContext(d), body: "", createdAt: d.issue_date });
                          }}
                        >
                          <Pencil className="size-4" />
                        </IconAction>
                      )}
                    {canIssue &&
                      kind === "credit_note" &&
                      d.kind === "credit_note" &&
                      status !== "cancelled" && (
                        <IconAction
                          label={K.cancelDoc}
                          testId="cancel-document"
                          disabled={cancelDoc.isPending}
                          onClick={() => {
                            setCancelReason("");
                            setCancelling(d);
                          }}
                        >
                          <Ban className="size-4" />
                        </IconAction>
                      )}
                    {docPdfButton(d)}
                    {d.can_view_amounts && (
                      <IconAction
                        label={B.pdfDownload}
                        testId="pdf-download"
                        onClick={() => run(() => downloadBillingDocumentPdf(d.id, d.trainer_name))}
                      >
                        <Download className="size-4" />
                      </IconAction>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <CollapseToggle list={createdRows} testId="billing-created-toggle" />
        </>
      )}
    </section>
  );

  const issueErrorKey = issue.isError ? (creditNoteErrorCode(issue.error) as keyof typeof C.errors) : null;
  const confirmList = confirming === "new" ? fresh : changed;

  return (
    <div className="space-y-4">
      {/* Monatskarte mit Checks */}
      <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="billing-month-head">
        <div className="px-4 py-3">
          <h2 className="font-heading text-base font-bold">{formatMonth(month)}</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground" data-testid={monthOpen ? "billing-month-open" : undefined}>
            {monthOpen ? B.monthOpen : statusLine}
          </p>
        </div>
        <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 border-t border-border px-4 py-2.5 text-xs">
          {readOnly ? (
            <span className="inline-flex items-start gap-1.5 text-muted-foreground" data-testid="billing-read-only">
              <Info className="mt-px size-3.5 shrink-0 text-primary" />
              {C.bookkeeperReadOnly}
            </span>
          ) : !canIssue ? (
            <span className="inline-flex items-start gap-1.5 text-muted-foreground">
              <Info className="mt-px size-3.5 shrink-0 text-primary" />
              {C.coordinatorNoButton}
            </span>
          ) : (
            <span className="contents" data-testid="billing-checks">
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
              {!preview.data ? null : masterDataGaps.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setGapsOpen((v) => !v)}
                  aria-expanded={gapsOpen}
                  className="inline-flex items-center gap-1.5 text-warning hover:underline"
                  data-testid="checklist-master-data-missing"
                >
                  <AlertTriangle className="size-3.5" />
                  {masterDataGaps.length === 1
                    ? B.checkMasterDataMissingOne
                    : fill(B.checkMasterDataMissing, { count: masterDataGaps.length })}
                  <ChevronRight className={cn("size-3.5 transition-transform", gapsOpen && "rotate-90")} />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-success" data-testid="checklist-master-data-ok">
                  <CheckCircle2 className="size-3.5" />
                  {B.checkMasterDataOk}
                </span>
              )}
              {skipped.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-warning" data-testid="checklist-skipped">
                  <AlertTriangle className="size-3.5" />
                  {isCredit
                    ? skipped.length === 1
                      ? B.checkSkippedOne
                      : fill(B.checkSkipped, { count: skipped.length })
                    : skipped.length === 1
                      ? B.checkSkippedStatementsOne
                      : fill(B.checkSkippedStatements, { count: skipped.length })}
                </span>
              )}
            </span>
          )}
        </div>
        {canIssue && !readOnly && gapsOpen && masterDataGaps.length > 0 && (
          <div className="border-t border-border px-4 py-2.5 text-xs" data-testid="master-data-gaps">
            <ul className="space-y-1">
              {masterDataGaps.map(({ row, gaps }) => {
                const href = fixLink(row);
                return (
                  <li key={row.trainer_id} className="flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="master-data-gap-row">
                    <span className="font-semibold">{row.trainer_name}</span>
                    {gaps.map((g) => (
                      <HintBadge key={g} tone={g === SUPPLIER_GAP ? "warn" : "danger"}>
                        {gapLabel(g)}
                      </HintBadge>
                    ))}
                    {href && (
                      <Link href={href} className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline">
                        {K.profileLink}
                        <ChevronRight className="size-3.5" />
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-muted-foreground">{B.masterDataHint}</p>
          </div>
        )}
        {(result || issueErrorKey || notice || actionError || (canIssue && preview.isError)) && (
          <div className="space-y-1 border-t border-border px-4 py-2.5 text-sm">
            {result && (
              <p className="flex items-center gap-2 font-medium text-success">
                <CheckCircle2 className="size-4 shrink-0" />
                {fill(isCredit ? B.issuedCredit : B.issuedStatements, { ...result })}
              </p>
            )}
            {notice && (
              <p className="flex items-center gap-2 font-medium text-success" data-testid="billing-notice">
                <CheckCircle2 className="size-4 shrink-0" />
                {notice}
              </p>
            )}
            {issueErrorKey && <p className="text-destructive">{C.errors[issueErrorKey]}</p>}
            {actionError && <p className="text-destructive">{actionError}</p>}
            {canIssue && preview.isError && <p className="text-destructive">{t.common.error}</p>}
          </div>
        )}
      </section>

      <div className="grid items-start gap-4 min-[1180px]:grid-cols-[minmax(0,.9fr)_minmax(0,1.2fr)_330px]">
        {canIssue && (
          <div className="flex min-w-0 flex-col gap-3" data-testid="billing-col-open">
            <ColumnHead label={K.colOpen} count={skipped.length + requests.length + orphanCases.length + changed.length + fresh.length} />
            {reviewCard}
            {freshCard}
            {correctionsCard}
          </div>
        )}
        <div
          ref={createdRef}
          className={cn("flex min-w-0 scroll-mt-4 flex-col gap-3", !canIssue && "min-[1180px]:col-span-2")}
          data-testid="billing-col-created"
        >
          <ColumnHead
            label={K.colCreated}
            count={docs.length}
            right={anyAmounts && docs.length > 0 ? formatEuro(createdSum) : null}
          />
          {filterBar}
          {createdList}
        </div>
        {canReadAll && isCredit && (
          <div className="flex min-w-0 flex-col gap-3" data-testid="billing-col-transfer">
            <ColumnHead label={K.colTransfer} right={formatMonth(month)} />
            <BillingTransferCard
              company={company}
              month={month}
              onFilter={(f: TransferFilter) => showFilter(f)}
            />
          </div>
        )}
        {canReadAll && !isCredit && (
          <div className="flex min-w-0 flex-col gap-3" data-testid="billing-col-payroll">
            <ColumnHead label={K.colPayroll} right={formatMonth(month)} />
            <BillingPayrollCard company={company} month={month} statements onShowPeople={() => showFilter("all")} />
          </div>
        )}
      </div>

      {confirming && (
        <Modal
          title={
            confirming === "new"
              ? confirmList.length === 1
                ? KT.confirmFreshTitleOne
                : fill(KT.confirmFreshTitle, { count: confirmList.length })
              : confirmList.length === 1
                ? K.confirmCorrectionsTitleOne
                : fill(K.confirmCorrectionsTitle, { count: confirmList.length })
          }
          onClose={() => setConfirming(null)}
        >
          {(() => {
            const n = confirmList.length;
            const isNew = confirming === "new";
            const days = settings?.review_days ?? 0;
            const period = days === 1 ? K.confirmDaysOne : fill(K.confirmDays, { days });
            const mailText = fill(KT.confirmMail, { period });
            const sum = confirmList.reduce((acc, r) => acc + Number(r.gross), 0);
            const hasPaid =
              !isNew && confirmList.some((r) => docs.some((d) => d.id === r.current_document_id && d.paid_at));
            return (
              <>
                <p className="mb-3 text-sm text-muted-foreground">
                  {isNew ? mailText : `${KT.confirmCorrectionsText} ${mailText}`}
                </p>
                <div className="overflow-hidden rounded-lg border border-border" data-testid="confirm-issue-list">
                  <ul className="max-h-80 divide-y divide-border overflow-y-auto text-sm">
                    {confirmList.map((r) => {
                      const paidDoc =
                        !isNew && r.current_document_id
                          ? docs.find((d) => d.id === r.current_document_id && d.paid_at) ?? null
                          : null;
                      const diff = paidDoc ? Number(r.gross) - Number(r.current_gross ?? 0) : 0;
                      return (
                      <li key={`${r.trainer_id}-${r.purpose}`} className="px-3 py-2">
                       <div className="flex items-baseline gap-3">
                        <span className="min-w-0 flex-1 truncate">
                          {r.trainer_name}
                          <span className="ml-2 text-xs text-muted-foreground">
                            {r.purpose === "coordination" ? `${B.coordination} · ` : ""}
                            {r.course_count === 1 ? B.coursesOne : fill(B.courses, { count: r.course_count })}
                          </span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                          {!isNew && r.current_gross != null && (
                            <>
                              <s className="text-xs text-muted-foreground">{formatEuro(Number(r.current_gross))}</s>
                              <span className="mx-1 text-xs text-muted-foreground">→</span>
                            </>
                          )}
                          {formatEuro(Number(r.gross))}
                        </span>
                       </div>
                        {paidDoc && (
                          <dl
                            className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 rounded-md bg-muted/60 px-2 py-1 text-xs tabular-nums"
                            data-testid="confirm-paid-diff"
                          >
                            <dt className="text-muted-foreground">{K.confirmPaidAlready}</dt>
                            <dd className="text-right">{formatEuro(Number(r.current_gross ?? 0))}</dd>
                            <dt className="text-muted-foreground">{K.confirmPaidNew}</dt>
                            <dd className="text-right">{formatEuro(Number(r.gross))}</dd>
                            <dt className="font-semibold">{K.confirmPaidDiff}</dt>
                            <dd className="text-right font-semibold">
                              {diff > 0 ? "+" : ""}
                              {formatEuro(diff)}
                            </dd>
                          </dl>
                        )}
                      </li>
                      );
                    })}
                  </ul>
                  <div className="flex items-baseline gap-3 border-t border-border bg-muted px-3 py-2 text-sm font-semibold">
                    <span className="flex-1">
                      {isNew
                        ? n === 1
                          ? KT.confirmSumOne
                          : fill(KT.confirmSum, { count: n })
                        : n === 1
                          ? K.confirmCorrectionsSumOne
                          : fill(K.confirmCorrectionsSum, { count: n })}
                    </span>
                    <span className="text-right tabular-nums">{formatEuro(sum)}</span>
                  </div>
                </div>
                {hasPaid && (
                  <p className="mt-3 text-sm text-muted-foreground" data-testid="confirm-paid-text">
                    {fill(K.confirmPaidText, { month: formatMonth(transferMonth.slice(0, 7)) })}
                  </p>
                )}
                <div className="mt-4 flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setConfirming(null)}>
                    {t.common.cancel}
                  </Button>
                  <Button onClick={onIssue} className="gap-1.5" data-testid="confirm-issue">
                    <Send className="size-4" />
                    {isNew
                      ? n === 1
                        ? KT.confirmFreshButtonOne
                        : fill(KT.confirmFreshButton, { count: n })
                      : n === 1
                        ? K.confirmCorrectionsButtonOne
                        : fill(K.confirmCorrectionsButton, { count: n })}
                  </Button>
                </div>
              </>
            );
          })()}
        </Modal>
      )}

      {approving && (
        <Modal title={KT.approveTitle} onClose={() => setApproving(null)}>
          <p className="text-sm text-muted-foreground">
            {fill(approving.review_due ? KT.approveText : KT.approveTextNoDate, {
              name: approving.trainer_name ?? "",
              date: approving.review_due ? formatDateDE(approving.review_due) : "",
            })}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setApproving(null)}>
              {t.common.cancel}
            </Button>
            <Button
              disabled={approve.isPending}
              className="gap-1.5"
              data-testid="confirm-approve"
              onClick={() => {
                const doc = approving;
                setApproving(null);
                run(() => approve.mutateAsync(doc.id), K.approved);
              }}
            >
              <Check className="size-4" />
              {K.approveConfirm}
            </Button>
          </div>
        </Modal>
      )}

      {deferring && (
        <Modal title={L.deferTitle} onClose={() => setDeferring(null)}>
          <p className="mb-2 text-sm text-muted-foreground">
            {fill(L.deferText, { name: deferring.trainer_name, month: formatMonth(month) })}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeferring(null)}>
              {t.common.cancel}
            </Button>
            <Button onClick={onDefer} className="gap-1.5" data-testid="confirm-defer">
              <Forward className="size-4" />
              {L.deferConfirm}
            </Button>
          </div>
        </Modal>
      )}

      {paidCorrect && (
        <Modal title={K.paidCorrectTitle} onClose={() => setPaidCorrect(null)}>
          {(() => {
            const row = changedFor(paidCorrect);
            const diff = row ? Number(row.gross) - Number(row.current_gross ?? paidCorrect.gross ?? 0) : null;
            const option =
              "flex w-full flex-col items-start gap-0.5 rounded-lg border border-border px-3 py-2.5 text-left hover:bg-muted disabled:opacity-60";
            return (
              <>
                <p className="mb-3 text-sm text-muted-foreground">
                  {fill(K.paidCorrectText, { number: paidCorrect.number ?? "" })}
                </p>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    className={option}
                    disabled={deferCorrection.isPending}
                    onClick={onPaidCorrectNext}
                    data-testid="paid-correct-next"
                  >
                    <span className="text-sm font-semibold">{K.paidCorrectNext}</span>
                    <span className="text-xs text-muted-foreground">
                      {fill(K.paidCorrectNextHint, { name: paidCorrect.trainer_name ?? "" })}
                    </span>
                  </button>
                  <button type="button" className={option} onClick={onPaidCorrectStorno} data-testid="paid-correct-storno">
                    <span className="text-sm font-semibold">{K.paidCorrectStorno}</span>
                    <span className="text-xs text-muted-foreground">
                      {diff != null
                        ? fill(K.paidCorrectStornoHintDiff, { diff: `${diff > 0 ? "+" : ""}${formatEuro(diff)}` })
                        : K.paidCorrectStornoHint}
                    </span>
                  </button>
                </div>
                <div className="mt-4 flex justify-end">
                  <Button variant="outline" onClick={() => setPaidCorrect(null)}>
                    {t.common.cancel}
                  </Button>
                </div>
              </>
            );
          })()}
        </Modal>
      )}

      {cancelling && (
        <Modal
          title={fill(K.cancelTitle, { number: cancelling.number ?? "" })}
          onClose={() => setCancelling(null)}
        >
          <p className="mb-3 text-sm text-muted-foreground">
            {fill(cancelling.paid_at ? K.cancelTextPaid : K.cancelText, {
              name: cancelling.trainer_name ?? "",
              amount: cancelling.gross != null ? formatEuro(Number(cancelling.gross)) : "",
            })}
          </p>
          <p className="mb-3 text-xs text-muted-foreground">{K.cancelCoursesHint}</p>
          <Label htmlFor="cancel-reason" className="text-xs text-muted-foreground">
            {K.cancelReasonLabel}
          </Label>
          <textarea
            id="cancel-reason"
            rows={3}
            maxLength={500}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder={K.cancelReasonPlaceholder}
            className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCancelling(null)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="destructive"
              onClick={onCancelDoc}
              disabled={!cancelReason.trim() || cancelDoc.isPending}
              className="gap-1.5"
              data-testid="confirm-cancel-document"
            >
              <Ban className="size-4" />
              {K.cancelConfirm}
            </Button>
          </div>
        </Modal>
      )}

      {rejecting && (
        <Modal title={K.rejectTitle} onClose={() => setRejecting(null)}>
          {(() => {
            const name = rejecting.trainer_name ?? "";
            const firstName = name.split(/\s+/)[0] || name;
            return (
              <>
                <p className="mb-3 text-sm text-muted-foreground">{fill(KT.rejectText, { name })}</p>
                <Label htmlFor="reject-comment" className="text-xs text-muted-foreground">
                  {fill(K.rejectCommentLabel, { name: firstName })}{" "}
                  <span className="font-normal">{K.optional}</span>
                </Label>
                <textarea
                  id="reject-comment"
                  rows={3}
                  maxLength={2000}
                  value={rejectComment}
                  onChange={(e) => setRejectComment(e.target.value)}
                  placeholder={K.rejectPlaceholder}
                  className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                />
                <div className="mt-4 flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setRejecting(null)}>
                    {t.common.cancel}
                  </Button>
                  <Button onClick={onReject} className="gap-1.5" data-testid="confirm-reject">
                    <X className="size-4" />
                    {K.rejectConfirm}
                  </Button>
                </div>
              </>
            );
          })()}
        </Modal>
      )}

      <AdminEditCourseDrawer
        open={!!correcting}
        onClose={() => setCorrecting(null)}
        companyId={company.id}
        studios={(studios ?? []).map((s) => ({ id: s.id, name: s.name }))}
        request={correcting}
        knownNames={correcting ? { [correcting.trainerId]: correcting.trainerName } : undefined}
        onResolveOverdue={(row) => {
          setCorrecting(null);
          setResolveRow(row);
        }}
      />
      <ResolveOverdueDrawer companyId={company.id} row={resolveRow} onClose={() => setResolveRow(null)} />
      {reviewingCase && (
        <CorrectionReviewDrawer
          key={reviewingCase.comment_id}
          companyId={company.id}
          month={month}
          correction={reviewingCase}
          onClose={() => setReviewing(null)}
          onFinished={(message) => {
            setReviewing(null);
            setActionError(null);
            setNotice(message);
          }}
        />
      )}
      {pdfPreview.viewer}
    </div>
  );
}

/** Abrechnung › Angestellte mit Tätigkeitsnachweisen: dreispaltig wie Freelancer, rechts die Lohnliste. */
export function BillingEmployeesBoard({ company, month }: { company: ManagedCompany; month: string }) {
  return <BillingFreelancerBoard company={company} month={month} kind="statement" />;
}
