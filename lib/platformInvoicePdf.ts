import { A4_HEIGHT, fitImage, PdfDocument, type PdfJpeg } from "@/lib/pdf";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import { formatIban } from "@/lib/creditNotes";
import { fillTemplate as fill, formatDateDE } from "@/lib/format";
import type { PlatformInvoice, PlatformInvoiceLine, PlatformInvoiceParty } from "@/lib/platformInvoices";
// Dokumente bleiben unabhängig von der UI-Sprache Deutsch.
import { de as t } from "@/i18n/de";

/**
 * PDF der class-y-Rechnung an eine Company – ausschließlich aus dem gespeicherten Snapshot,
 * damit eine ausgestellte Rechnung immer gleich aussieht.
 * Pflichtangaben (§ 14 Abs. 4 UStG): Name/Anschrift beider Parteien, Steuernummer oder
 * USt-IdNr., Rechnungsdatum, fortlaufende Nummer, Menge und Art der Leistung, Leistungszeitraum,
 * Entgelt, Hinweis auf die Steuerbefreiung nach § 19 UStG.
 */

const L = t.platformInvoices;
const P = L.pdf;
const M_LEFT = 50;
const M_RIGHT = 545;
const BOTTOM = A4_HEIGHT - 90;
const MUTED = 0.4;
const RULE = 0.82;

function addressLines(a: PlatformInvoiceParty): string[] {
  const street = [a.street, a.house_number].filter(Boolean).join(" ");
  const city = [a.postal_code, a.city].filter(Boolean).join(" ");
  const country = a.country && a.country !== "DE" ? a.country : "";
  return [street, city, country].filter((line) => line.length > 0);
}

export function platformInvoiceLineLabel(line: PlatformInvoiceLine): string {
  if (line.key === "discount") {
    const percent = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 }).format(Number(line.percent ?? 0));
    return fill(line.base_only ? L.lines.discountBase : L.lines.discount, { label: line.label ?? "", percent });
  }
  if (line.key === "adjustment") {
    return fill(L.lines.adjustment, {
      month: line.period_month ? formatMonth(line.period_month.slice(0, 7)) : "",
      number: line.adjusts_number ?? "",
      kind: line.person_kind ? L.adjustmentKinds[line.person_kind] : "",
    });
  }
  return L.lines[line.key] ?? line.key;
}

function wrap(pdf: PdfDocument, text: string, maxWidth: number, size: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (pdf.textWidth(next, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** class-y-Logo oben rechts (pt), Kopf nach DIN 5008 Form A. */
const LOGO_TOP = 36;
const LOGO_MAX_W = 72;
const LOGO_MAX_H = 25;
const HEADER_Y = 100;

export function buildPlatformInvoicePdf(invoice: PlatformInvoice, logo?: PdfJpeg | null): Uint8Array {
  const pdf = new PdfDocument();
  const s = invoice.snapshot;
  const issuer = s.issuer;
  const recipient = s.recipient;
  const isCancellation = invoice.kind === "cancellation";
  const issuerName = [issuer.business_name, issuer.name].filter(Boolean).join(" · ");

  // ── Kopf ──
  pdf.text(M_LEFT, HEADER_Y, [issuer.name, ...addressLines(issuer)].join(" · "), { size: 7, color: MUTED, maxWidth: 260 });
  pdf.line(M_LEFT, HEADER_Y + 4, M_LEFT + 260, HEADER_Y + 4, 0.4, RULE);
  let ay = HEADER_Y + 20;
  pdf.text(M_LEFT, ay, recipient.name ?? "", { size: 10, maxWidth: 260 });
  for (const line of addressLines(recipient)) {
    ay += 13;
    pdf.text(M_LEFT, ay, line, { size: 10, maxWidth: 260 });
  }

  let ry = HEADER_Y;
  if (logo) {
    const { width, height } = fitImage(logo, LOGO_MAX_W, LOGO_MAX_H);
    pdf.image(logo, M_RIGHT - width, LOGO_TOP, width, height);
    ry = Math.max(ry, LOGO_TOP + height + 18);
  }
  pdf.text(M_RIGHT, ry, issuerName, { size: 9, bold: true, align: "right", maxWidth: 240 });
  const contact = [...addressLines(issuer), issuer.email, issuer.phone, issuer.website].filter(
    (v): v is string => !!v,
  );
  for (const line of contact) {
    ry += 12;
    pdf.text(M_RIGHT, ry, line, { size: 9, align: "right", color: MUTED, maxWidth: 240 });
  }

  // ── Titel und Kopfdaten ──
  let y = Math.max(230, Math.max(ay, ry) + 55);
  const dateValue = formatDateDE(invoice.issue_date);
  const dateValueW = pdf.textWidth(dateValue, 8.5);
  const dateLabelW = pdf.textWidth(P.date, 8.5);
  const titleText = `${isCancellation ? P.cancellationTitle : P.title} ${P.no} ${invoice.number}`;
  pdf.text(M_LEFT, y, titleText, {
    size: 15,
    bold: true,
    maxWidth: M_RIGHT - M_LEFT - dateValueW - dateLabelW - 20,
  });
  pdf.text(M_RIGHT - dateValueW - 6, y, P.date, { size: 8.5, color: MUTED, align: "right" });
  pdf.text(M_RIGHT, y, dateValue, { size: 8.5, align: "right" });
  y += 22;

  pdf.text(M_LEFT, y, P.period, { size: 8.5, color: MUTED });
  pdf.text(M_LEFT + 95, y, `${formatDateDE(s.period_from)} – ${formatDateDE(s.period_to)}`, {
    size: 8.5,
    maxWidth: 300,
  });
  y += 25;

  const paragraph = (text: string, size = 9) => {
    for (const line of wrap(pdf, text, M_RIGHT - M_LEFT, size)) {
      if (y + 13 > BOTTOM) {
        pdf.addPage();
        y = 60;
      }
      pdf.text(M_LEFT, y, line, { size });
      y += 12.5;
    }
    y += 6;
  };

  paragraph(
    isCancellation
      ? fill(P.introCancellation, {
          number: s.cancels_number ?? "",
          date: s.cancels_issue_date ? formatDateDE(s.cancels_issue_date) : "",
        })
      : P.intro,
  );

  // ── Positionen ──
  const X_QTY = 360;
  const X_UNIT = 455;
  const header = () => {
    pdf.text(M_LEFT, y, P.colDescription, { size: 8.5, bold: true });
    pdf.text(X_QTY, y, P.colQuantity, { size: 8.5, bold: true, align: "right" });
    pdf.text(X_UNIT, y, P.colUnitPrice, { size: 8.5, bold: true, align: "right" });
    pdf.text(M_RIGHT, y, P.colAmount, { size: 8.5, bold: true, align: "right" });
    y += 6;
    pdf.line(M_LEFT, y, M_RIGHT, y, 0.6, RULE);
    y += 14;
  };
  header();

  const regular = s.lines.filter((l) => l.key !== "discount");
  const discounts = s.lines.filter((l) => l.key === "discount");
  const row = (line: PlatformInvoiceLine) => {
    // Lange Bezeichnungen (Nachberechnung) umbrechen statt abschneiden.
    const label = wrap(pdf, platformInvoiceLineLabel(line), X_QTY - M_LEFT - 50, 9);
    const extra = Math.max(0, label.length - 1) * 11;
    if (y + 16 + extra > BOTTOM) {
      pdf.addPage();
      y = 60;
      header();
    }
    label.forEach((text, i) => pdf.text(M_LEFT, y + i * 11, text, { size: 9 }));
    pdf.text(X_QTY, y, String(line.quantity), { size: 9, align: "right" });
    pdf.text(X_UNIT, y, formatEuro(Number(line.unit_price)), { size: 9, align: "right" });
    pdf.text(M_RIGHT, y, formatEuro(Number(line.amount)), { size: 9, align: "right" });
    y += 16 + extra;
  };
  regular.forEach(row);

  if (discounts.length > 0) {
    pdf.line(X_QTY - 40, y - 8, M_RIGHT, y - 8, 0.4, RULE);
    y += 2;
    pdf.text(X_UNIT, y, P.subtotal, { size: 9, align: "right", color: MUTED });
    pdf.text(M_RIGHT, y, formatEuro(Number(s.subtotal)), { size: 9, align: "right" });
    y += 16;
    discounts.forEach(row);
  }

  pdf.line(X_QTY - 40, y - 6, M_RIGHT, y - 6, 0.8, 0.3);
  y += 8;
  pdf.text(X_UNIT, y, P.total, { size: 10, bold: true, align: "right" });
  pdf.text(M_RIGHT, y, formatEuro(Number(s.total)), { size: 10, bold: true, align: "right" });
  y += 30;

  // ── Hinweise ──
  if (issuer.small_business) paragraph(P.smallBusiness);
  const debit = !isCancellation ? s.payment : undefined;
  if (debit) {
    paragraph(
      fill(P.paymentDebit, {
        date: formatDateDE(debit.debit_date),
        iban: debit.iban_masked,
        holder: debit.account_holder,
        reference: debit.mandate_reference,
        creditorId: debit.creditor_id,
      }),
    );
  } else if (!isCancellation) {
    paragraph(fill(P.payment, { date: formatDateDE(invoice.due_date) }));
  }

  // ── Fußzeile je Seite ──
  const footer: string[] = [];
  if (issuer.iban) {
    footer.push(
      [
        `${P.bank}: ${issuer.bank_name ?? ""}`.trim(),
        `IBAN ${formatIban(issuer.iban)}`,
        issuer.bic ? `BIC ${issuer.bic}` : "",
        issuer.account_holder ? `${P.accountHolder}: ${issuer.account_holder}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  footer.push(
    [
      issuer.name,
      issuer.tax_number ? `${P.taxNumber} ${issuer.tax_number}` : "",
      issuer.vat_id ? `${P.vatId} ${issuer.vat_id}` : "",
      issuer.email ?? "",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const pages = pdf.pageCount;
  for (let i = 0; i < pages; i++) {
    pdf.goToPage(i);
    let fy = A4_HEIGHT - 60;
    pdf.line(M_LEFT, fy - 12, M_RIGHT, fy - 12, 0.4, RULE);
    for (const line of footer) {
      pdf.text(M_LEFT, fy, line, { size: 7, color: MUTED, maxWidth: M_RIGHT - M_LEFT - 60 });
      fy += 10;
    }
    if (pages > 1) {
      pdf.text(M_RIGHT, A4_HEIGHT - 60, fill(P.page, { page: i + 1, pages }), { size: 7, color: MUTED, align: "right" });
    }
  }

  return pdf.toBytes();
}
