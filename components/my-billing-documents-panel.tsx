"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Clock, Download, FileText, MessageSquare, Receipt } from "lucide-react";
import { PdfIcon } from "@/components/billing/billing-ui";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Label } from "@/components/ui/label";
import { BillingStatusBadge, kindLabel } from "@/components/billing-status-badge";
import { buildBillingDocumentPdfFile, downloadBillingDocumentPdf } from "@/components/billing/billing-pdf";
import { usePdfPreview, type PdfPreviewItem } from "@/components/pdf-viewer";
import { CreditNoteBreakdown, documentBreakdownLines } from "@/components/credit-note-breakdown";
import { CreditNoteCourseList } from "@/components/credit-note-course-list";
import { CorrectionRequestDrawer } from "@/components/billing-corrections/correction-request-drawer";
import {
  DocumentCorrectionPoints,
  MyCorrectionHistory,
  latestCaseByDocument,
} from "@/components/billing-corrections/my-correction-history";
import { useMyBillingCorrectionHistory } from "@/hooks/useBillingCorrections";
import { Badge } from "@/components/ui/badge";
import {
  useApproveBillingDocument,
  useCommentBillingDocument,
  useMyBillingDocuments,
} from "@/hooks/useCreditNotes";
import { creditNoteErrorCode, type MyBillingDocument } from "@/lib/creditNotes";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import { fillTemplate as fill, formatDateDE } from "@/lib/format";
import { t } from "@/i18n";

const C = t.creditNotes;

function documentTitle(d: MyBillingDocument): string {
  const title = `${kindLabel(d.kind)} ${d.number ?? fill(C.version, { version: d.version })}`;
  return d.purpose === "coordination" ? `${title} · ${t.billingBlocks.coordination.purpose}` : title;
}

function PaidBadge({ paidAt }: { paidAt: string | null }) {
  if (!paidAt) return null;
  return (
    <Badge className="bg-success-bg font-medium text-success" title={fill(t.billingBlocks.trainer.paidOn, { date: formatDateDE(paidAt.slice(0, 10)) })}>
      {t.billingBlocks.trainer.paid}
    </Badge>
  );
}

/**
 * „Korrektur anfordern“ (Fälle und Kurse als Vorschläge, siehe CorrectionRequestDrawer); ältere
 * Nachweise ohne Prüffrist (ausgestellt) nur kommentieren.
 */
export function CommentDrawer({
  document,
  onClose,
}: {
  document: MyBillingDocument | null;
  onClose: () => void;
}) {
  if (!document) return null;
  if (document.kind === "statement" && document.status === "issued") {
    return <PlainCommentDrawer key={document.id} document={document} onClose={onClose} />;
  }
  return <CorrectionRequestDrawer key={document.id} document={document} onClose={onClose} />;
}

function PlainCommentDrawer({
  document,
  onClose,
}: {
  document: MyBillingDocument | null;
  onClose: () => void;
}) {
  const comment = useCommentBillingDocument();
  const [body, setBody] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!document || !body.trim()) return;
    try {
      await comment.mutateAsync({ id: document.id, body: body.trim() });
      setBody("");
      onClose();
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  const errorKey = comment.isError ? (creditNoteErrorCode(comment.error) as keyof typeof C.errors) : null;

  return (
    <Drawer
      open={!!document}
      onClose={onClose}
      title={C.commentTitle}
      description={C.commentHint}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {document && (
          <p className="text-sm text-muted-foreground">
            {documentTitle(document)} · {document.company_name} · {formatMonth(document.month.slice(0, 7))}
          </p>
        )}
        <div className="grid gap-2">
          <Label htmlFor="billing-comment">{C.commentLabel}</Label>
          <textarea
            id="billing-comment"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={C.commentPlaceholder}
            rows={5}
            maxLength={2000}
            className="min-h-28 w-full resize-y rounded-lg border border-input bg-card px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
          />
        </div>
        {errorKey && <p className="text-sm text-destructive">{C.errors[errorKey]}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" disabled={!body.trim() || comment.isPending} disabledReason={!body.trim() ? t.hints.commentEmpty : null}>
            {C.send}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

/** „davon N Nachmeldungen aus {Monate} (+Betrag)“ – nur wenn die Gutschrift Nachmeldungen enthält. */
export function lateHint(d: Pick<MyBillingDocument, "extras">): string | null {
  const late = d.extras?.late;
  if (!late || !late.count) return null;
  return fill(late.count === 1 ? C.lateHintOne : C.lateHint, {
    count: late.count,
    months: late.months.map((m) => formatMonth(m.slice(0, 7))).join(", "),
    amount: formatEuro(Number(late.amount ?? 0)),
  });
}

function amountLabel(d: MyBillingDocument): string {
  return formatEuro(Number(d.gross));
}

function isOpenDocument(d: MyBillingDocument) {
  return (d.kind === "credit_note" || d.kind === "statement") && d.status === "open";
}

/** Gleiche Reihenfolge wie auf der Seite: erst offene Gutschriften, dann alle übrigen. */
function sortedForPreview(docs: MyBillingDocument[]) {
  return [...docs.filter(isOpenDocument), ...docs.filter((d) => !isOpenDocument(d))];
}

function previewItem(d: MyBillingDocument): PdfPreviewItem {
  return {
    id: `billing-document:${d.id}`,
    title: documentTitle(d),
    subtitle: [d.company_name, d.studio_name, formatMonth(d.month.slice(0, 7))].filter(Boolean).join(" · "),
    load: () => buildBillingDocumentPdfFile(d.id),
  };
}

/** Abrechnung → „Gutschriften & Nachweise“ für Trainer:innen. */
export function MyBillingDocumentsPanel({
  companyId,
  openPdfId,
  onPdfOpened,
}: {
  companyId?: string;
  /** Link „PDF ansehen“ aus der Mail: öffnet die Vorschau dieses Belegs, sobald er geladen ist. */
  openPdfId?: string | null;
  onPdfOpened?: () => void;
}) {
  const { data, isLoading, isError } = useMyBillingDocuments();
  const { data: corrections } = useMyBillingCorrectionHistory();
  const approve = useApproveBillingDocument();
  const [commenting, setCommenting] = useState<MyBillingDocument | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const pdfPreview = usePdfPreview();
  const openedFromLink = useRef<string | null>(null);

  useEffect(() => {
    if (!openPdfId || !data || openedFromLink.current === openPdfId) return;
    openedFromLink.current = openPdfId;
    const docs = data.filter((d) => !companyId || d.company_id === companyId);
    const items = sortedForPreview(docs).map(previewItem);
    const index = items.findIndex((p) => p.id === `billing-document:${openPdfId}`);
    if (index >= 0) pdfPreview.open(items, index);
    onPdfOpened?.();
  }, [openPdfId, data, companyId, pdfPreview, onPdfOpened]);

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  if (isError) return <p className="text-sm text-destructive">{t.common.error}</p>;

  const all = (data ?? []).filter((d) => !companyId || d.company_id === companyId);
  const open = all.filter(isOpenDocument);
  const rest = all.filter((d) => !isOpenDocument(d));
  const previewItems: PdfPreviewItem[] = sortedForPreview(all).map(previewItem);
  const caseByDocument = latestCaseByDocument(corrections);
  // Neue Version nach einem Korrekturwunsch: Punkte des ersetzten Belegs mit Ergebnis zeigen.
  const caseForNewVersion = (d: MyBillingDocument) =>
    d.number ? (corrections ?? []).find((c) => c.new_document_number === d.number) : undefined;
  const documentIds = new Set(all.map((d) => d.id));

  function onPreview(d: MyBillingDocument) {
    pdfPreview.open(
      previewItems,
      previewItems.findIndex((p) => p.id === `billing-document:${d.id}`),
    );
  }

  async function onPdf(d: MyBillingDocument) {
    setPdfError(false);
    try {
      await downloadBillingDocumentPdf(d.id);
    } catch {
      setPdfError(true);
    }
  }

  if (all.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card p-8 text-center">
        <div className="flex size-11 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
          <Receipt className="size-5" />
        </div>
        <p className="text-sm text-muted-foreground">{C.myEmpty}</p>
      </div>
    );
  }

  const approveErrorKey = approve.isError
    ? (creditNoteErrorCode(approve.error) as keyof typeof C.errors)
    : null;

  return (
    <div className="space-y-6">
      {open.map((d) => (
        <section
          key={d.id}
          className="rounded-xl border border-primary/40 bg-card p-5 max-md:hidden sm:p-6"
          data-testid="open-credit-note"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-bold tracking-wide text-primary uppercase">
                {fill(C.reviewTitle, { date: d.review_due ? formatDateDE(d.review_due) : "" })}
              </p>
              <h2 className="font-heading text-lg font-bold">
                {documentTitle(d)}
                {d.replaces_number && (
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {fill(C.replaces, { number: d.replaces_number })}
                  </span>
                )}
              </h2>
              <p className="text-sm text-muted-foreground">
                {[d.company_name, d.studio_name, formatMonth(d.month.slice(0, 7))].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="text-right">
              <p className="font-heading text-2xl font-extrabold tabular-nums">{amountLabel(d)}</p>
              <p className="text-xs text-muted-foreground">
                {C.cols.courses}: {d.course_count}
              </p>
              {lateHint(d) && (
                <p className="text-xs text-muted-foreground" data-testid="credit-note-late">
                  {lateHint(d)}
                </p>
              )}
            </div>
          </div>
          <DocumentCorrectionPoints correction={caseForNewVersion(d)} />
          {d.kind === "credit_note" && (
            <CreditNoteBreakdown
              className="mt-4"
              testId="credit-note-breakdown"
              lines={documentBreakdownLines(d)}
              kleinunternehmer={Number(d.vat) === 0}
            />
          )}
          {d.course_count > 0 && (
            <div className="mt-2">
              <CreditNoteCourseList documentId={d.id} />
            </div>
          )}
          {d.review_due && (
            <p className="mt-3 text-sm text-muted-foreground">
              {fill(d.kind === "statement" ? C.reviewHintStatement : C.reviewHint, {
                date: formatDateDE(d.review_due),
              })}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              className="gap-1.5"
              disabled={approve.isPending}
              onClick={() => approve.mutate(d.id)}
              data-testid="approve-credit-note"
            >
              <Check className="size-4" />
              <span>{C.approve}</span>
            </Button>
            <Button variant="outline" className="gap-1.5" onClick={() => setCommenting(d)}>
              <MessageSquare className="size-4" />
              <span>{C.requestCorrection}</span>
            </Button>
            <Button variant="ghost" className="gap-1.5" onClick={() => onPreview(d)} data-testid="pdf-preview">
              <FileText className="size-4" />
              <span>{t.pdfViewer.preview}</span>
            </Button>
            <Button variant="ghost" className="gap-1.5" onClick={() => onPdf(d)}>
              <Download className="size-4" />
              <span>{C.downloadPdf}</span>
            </Button>
          </div>
          {approveErrorKey && <p className="mt-3 text-sm text-destructive">{C.errors[approveErrorKey]}</p>}
        </section>
      ))}

      {/* Handy: offene Belege mit dem Betrag vorn, darunter alle Belege nach Jahr und Monat */}
      {open.map((d) => (
        <MobileOpenDocument
          key={`m-${d.id}`}
          document={d}
          busy={approve.isPending}
          onApprove={() => approve.mutate(d.id)}
          onComment={() => setCommenting(d)}
          onPreview={() => onPreview(d)}
          onPdf={() => onPdf(d)}
          error={approveErrorKey ? C.errors[approveErrorKey] : null}
        />
      ))}
      {rest.length > 0 && <MobileDocumentList documents={rest} onPreview={onPreview} />}

      <div className="grid items-start gap-6 min-[1100px]:grid-cols-2">
      {rest.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-5 max-md:hidden sm:p-6">
          <div className="mb-3 flex items-center gap-2">
            <FileText className="size-4 text-primary" />
            <h2 className="font-heading text-lg font-bold">{C.allDocuments}</h2>
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {rest.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 p-4"
                data-testid="my-billing-document"
              >
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <span>{documentTitle(d)}</span>
                    <BillingStatusBadge status={d.status} reviewDue={d.review_due} />
                    <PaidBadge paidAt={d.paid_at} />
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {[d.company_name, d.studio_name, formatMonth(d.month.slice(0, 7))]
                      .filter(Boolean)
                      .join(" · ")}
                    {" · "}
                    <span className="tabular-nums">{amountLabel(d)}</span>
                  </p>
                  {d.last_comment && (
                    <p className="text-xs text-muted-foreground">{fill(C.lastComment, { text: d.last_comment })}</p>
                  )}
                  {d.kind !== "statement" && Object.keys(d.extras ?? {}).length > 0 && (
                    <CreditNoteBreakdown
                      className="mt-2 max-w-md"
                      lines={documentBreakdownLines({
                        ...d,
                        net: d.kind === "cancellation" ? -Number(d.net) : Number(d.net),
                      }).map(([label, amount]) => [
                        label,
                        d.kind === "cancellation" ? -amount : amount,
                      ])}
                      kleinunternehmer={Number(d.vat) === 0}
                    />
                  )}
                  {d.extras?.summary && <CreditNoteCourseList documentId={d.id} />}
                  {d.status === "correction_requested" && <DocumentCorrectionPoints correction={caseByDocument.get(d.id)} />}
                </div>
                <div className="flex flex-wrap gap-2">
                  {((d.kind === "statement" && d.status === "issued") ||
                    ((d.kind === "credit_note" || d.kind === "statement") &&
                      (d.status === "approved" || d.status === "auto_approved"))) && (
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setCommenting(d)}>
                      <MessageSquare className="size-3.5" />
                      <span>{d.status === "issued" ? C.addComment : C.requestCorrection}</span>
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onPreview(d)} data-testid="pdf-preview">
                    <FileText className="size-3.5" />
                    <span>{t.pdfViewer.preview}</span>
                  </Button>
                  <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => onPdf(d)}>
                    <Download className="size-3.5" />
                    <span>{C.downloadPdf}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
        <MyCorrectionHistory documentIds={documentIds} />
      </div>
      {pdfError && <p className="text-sm text-destructive">{C.errors.generic}</p>}

      <CommentDrawer document={commenting} onClose={() => setCommenting(null)} />
      {pdfPreview.viewer}
    </div>
  );
}

/**
 * Handy: offener Beleg mit dem Betrag als Hauptsache, Frist als Chip; Aufschlüsselung und Kurse
 * eingeklappt; „Freigeben“ breit, Korrektur, PDF-Vorschau und Download als Icons.
 */
function MobileOpenDocument({
  document: d,
  busy,
  onApprove,
  onComment,
  onPreview,
  onPdf,
  error,
}: {
  document: MyBillingDocument;
  busy: boolean;
  onApprove: () => void;
  onComment: () => void;
  onPreview: () => void;
  onPdf: () => void;
  error: string | null;
}) {
  const [details, setDetails] = useState(false);
  const iconButton = "size-10 shrink-0";
  return (
    <section className="space-y-3 rounded-xl border border-primary/40 bg-card p-4 md:hidden" data-testid="open-credit-note-mobile">
      <div className="flex items-center justify-between gap-2">
        {d.review_due ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-warning-bg px-2 py-0.5 text-xs font-bold text-warning">
            <Clock className="size-3.5" />
            {fill(C.reviewDueShort, { date: formatDateDE(d.review_due) })}
          </span>
        ) : (
          <span />
        )}
        <span className="truncate text-xs text-muted-foreground">{documentTitle(d)}</span>
      </div>
      <div>
        <p className="font-heading text-3xl font-extrabold tracking-tight tabular-nums">{amountLabel(d)}</p>
        <p className="text-sm text-muted-foreground">
          {[formatMonth(d.month.slice(0, 7)), fill(C.coursesShort, { count: d.course_count }), d.company_name]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {lateHint(d) && (
          <p className="text-xs text-muted-foreground" data-testid="credit-note-late-mobile">
            {lateHint(d)}
          </p>
        )}
      </div>
      {(d.kind === "credit_note" || d.course_count > 0) && (
        <div className="rounded-lg bg-muted/60">
          <button
            type="button"
            aria-expanded={details}
            onClick={() => setDetails((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-[13px] font-semibold"
          >
            {C.breakdownToggle}
            <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", details && "rotate-180")} />
          </button>
          {details && (
            <div className="space-y-2 px-3 pb-3">
              {d.kind === "credit_note" && (
                <CreditNoteBreakdown lines={documentBreakdownLines(d)} kleinunternehmer={Number(d.vat) === 0} />
              )}
              {d.course_count > 0 && <CreditNoteCourseList documentId={d.id} />}
            </div>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button className="h-10 flex-1 gap-1.5" disabled={busy} onClick={onApprove} data-testid="approve-credit-note-mobile">
          <Check className="size-4" />
          <span>{C.approve}</span>
        </Button>
        <Button variant="outline" size="icon" className={iconButton} onClick={onComment} aria-label={C.requestCorrection} title={C.requestCorrection}>
          <MessageSquare className="size-4" />
        </Button>
        <Button variant="outline" size="icon" className={iconButton} onClick={onPreview} aria-label={t.pdfViewer.preview} title={t.pdfViewer.preview}>
          <PdfIcon className="size-[18px]" />
        </Button>
        <Button variant="outline" size="icon" className={iconButton} onClick={onPdf} aria-label={C.downloadPdfLong} title={C.downloadPdfLong}>
          <Download className="size-4" />
        </Button>
      </div>
      {d.review_due && (
        <p className="text-xs text-muted-foreground">
          {fill(d.kind === "statement" ? C.reviewHintStatement : C.reviewHint, { date: formatDateDE(d.review_due) })}
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </section>
  );
}

/** Handy: alle übrigen Belege nach Jahr gruppiert, je Zeile Monat, Art, Betrag und Status; Tippen = Vorschau. */
function MobileDocumentList({
  documents,
  onPreview,
}: {
  documents: MyBillingDocument[];
  onPreview: (d: MyBillingDocument) => void;
}) {
  const years = Array.from(new Set(documents.map((d) => d.month.slice(0, 4)))).sort().reverse();
  return (
    <div className="space-y-4 md:hidden" data-testid="my-billing-documents-mobile">
      {years.map((year) => (
        <section key={year}>
          <h3 className="mb-1.5 px-0.5 font-heading text-xs font-extrabold tracking-wide text-muted-foreground uppercase">
            {year}
          </h3>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {documents
              .filter((d) => d.month.startsWith(year))
              .sort((a, b) => b.month.localeCompare(a.month))
              .map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => onPreview(d)}
                    className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left"
                    data-testid="my-billing-document-mobile"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-heading text-sm font-bold">
                        {t.period.months[Number(d.month.slice(5, 7)) - 1]}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[kindLabel(d.kind), d.company_name].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-heading text-sm font-extrabold tabular-nums">{amountLabel(d)}</span>
                      {d.paid_at ? <PaidBadge paidAt={d.paid_at} /> : <BillingStatusBadge status={d.status} reviewDue={d.review_due} />}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
