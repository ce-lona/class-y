"use client";

import type { PdfFile } from "@/components/pdf-viewer";
import { downloadCourseListCsv } from "@/components/credit-note-course-list";
import { downloadFile } from "@/lib/billingExport";
import { getBillingDocumentLogo, getCompanyLogo } from "@/lib/companyLogo";
import { getBillingDocument, getBillingDraft, type BillingPurpose } from "@/lib/creditNotes";
import { buildCreditNotePdf, creditNotePdfFileName } from "@/lib/creditNotePdf";
import { isZugferdBillingDocument } from "@/lib/zugferdXml";

/** Erzeugt das PDF eines Belegs (Gutschrift, Storno als ZUGFeRD-2.3-PDF/A-3b; Nachweis als PDF/A-3b). */
export async function buildBillingDocumentPdfFile(documentId: string, trainerName?: string | null): Promise<PdfFile> {
  const [doc, logo] = await Promise.all([getBillingDocument(documentId), getBillingDocumentLogo(documentId)]);
  return {
    bytes: await buildCreditNotePdf(doc, logo),
    fileName: creditNotePdfFileName(doc, trainerName),
    einvoice: isZugferdBillingDocument(doc),
  };
}

export async function downloadBillingDocumentPdf(documentId: string, trainerName?: string | null) {
  const file = await buildBillingDocumentPdfFile(documentId, trainerName);
  downloadFile(file.bytes, file.fileName, "application/pdf");
}

export async function downloadBillingDocumentCsv(documentId: string) {
  downloadCourseListCsv(await getBillingDocument(documentId));
}

/** PDF-Entwurf einer noch nicht erstellten Gutschrift bzw. eines Nachweises (Vorschau-Zeile). */
export async function buildBillingDraftPdfFile(params: {
  companyId: string;
  logoPath: string | null | undefined;
  month: string;
  trainerId: string;
  trainerName: string;
  kind: "credit_note" | "statement";
  purpose: BillingPurpose;
}): Promise<PdfFile> {
  const [doc, logo] = await Promise.all([getBillingDraft(params), getCompanyLogo(params.logoPath)]);
  return { bytes: await buildCreditNotePdf(doc, logo), fileName: creditNotePdfFileName(doc, params.trainerName) };
}
