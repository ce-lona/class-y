import { A4_HEIGHT, fitImage, type PdfJpeg } from "@/lib/pdf";
import { PdfA3Document, type PdfA3Options } from "@/lib/pdfA3";
import { buildCreditNoteZugferdXml, isZugferdBillingDocument } from "@/lib/zugferdXml";
import { formatEuro, formatMonthDE } from "@/lib/billingExport";
import { fillTemplate as fill, formatDateDE, formatTimeShort, getIsoWeekday } from "@/lib/format";
import { companyLegalName } from "@/lib/companies";
import {
  formatIban,
  type BillingAddress,
  type BillingDocument,
  type BillingIssuer,
  type BillingLine,
} from "@/lib/creditNotes";
// Dokumente bleiben unabhängig von der UI-Sprache Deutsch.
import { de as t } from "@/i18n/de";

/**
 * PDFs für Gutschrift, Stornogutschrift und Tätigkeitsnachweis – ausschließlich aus dem
 * gespeicherten Snapshot des Belegs, damit ein ausgestellter Beleg immer gleich aussieht.
 * Bewusst förmlich: keine Anrede, keine Prüffrist, keine Hervorhebungen.
 * Einzige Ausnahme vom Snapshot: das Firmenlogo (oben rechts) ist immer das aktuelle.
 */

const P = t.creditNotes.pdf;
const B = t.billingBlocks.breakdown;
const M_LEFT = 50;
const M_RIGHT = 545;
/** Unterkante des Inhalts ohne Pflichtangaben-Zeilen im Fuß. */
const BOTTOM = A4_HEIGHT - 70;
/** Fuß: Linie, Zeile Absender/Seite, darunter die Pflichtangaben (klein). */
const FOOTER_Y = A4_HEIGHT - 40;
const LEGAL_SIZE = 6.5;
const LEGAL_LEADING = 8;
const MUTED = 0.4;
const RULE = 0.82;

function addressLines(a: BillingAddress): string[] {
  const street = [a.street, a.house_number].filter(Boolean).join(" ");
  const city = [a.postal_code, a.city].filter(Boolean).join(" ");
  return [street, city].filter((line) => line.length > 0);
}

/**
 * Pflichtangaben der ausstellenden Firma (§ 35a GmbHG, § 37a HGB) für den Fuß, nur was gepflegt ist:
 * „Firma GmbH · Sitz: Hamburg · Amtsgericht Hamburg HRB 12345 · Geschäftsführung: … · USt-IdNr. DE…“.
 * Die Firmierung steht nur dabei, wenn sie vom Namen in der Zeile darüber abweicht. Bewusst ohne
 * Bankverbindung der Firma. Ältere Belege ohne diese Angaben → leer.
 */
export function issuerLegalFooter(issuer: BillingIssuer, issuerName: string): string {
  const seat = issuer.registered_office?.trim() || (issuer.register_number?.trim() ? issuer.city?.trim() : "");
  const register = [issuer.register_court, issuer.register_number].map((v) => v?.trim()).filter(Boolean).join(" ");
  const directors = issuer.managing_directors?.trim();
  const parts = [
    seat ? fill(P.footerSeat, { place: seat }) : "",
    register,
    directors
      ? /gesch(ä|ae)ftsf|inhaber|vorstand|vertret/i.test(directors)
        ? directors
        : fill(P.footerManagement, { names: directors })
      : "",
    issuer.vat_id?.trim() ? fill(P.footerVatId, { id: issuer.vat_id.trim() }) : "",
  ].filter(Boolean);
  if (parts.length === 0) return "";
  const legalName = companyLegalName({
    name: issuer.name ?? "",
    legal_name: issuer.legal_name,
    legal_form: issuer.legal_form,
  });
  return [legalName && legalName !== issuerName ? legalName : "", ...parts].filter(Boolean).join(" · ");
}

function weekdayShort(isoDate: string): string {
  return t.plans.weekdaysShort[getIsoWeekday(isoDate) as keyof typeof t.plans.weekdaysShort];
}

/** Abstand Wochentag → Datum: das Datum steht in einer eigenen Spalte, damit alle Daten bündig sind. */
const DATE_OFFSET = 14;

function minutesLabel(minutes: number): string {
  return fill(P.minutes, { count: minutes });
}

function hoursLabel(minutes: number): string {
  const h = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(
    minutes / 60,
  );
  return fill(P.hours, { count: h });
}

function vatPercent(rate: number): string {
  return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 }).format(rate * 100);
}

/** Bricht einen Text in Zeilen der angegebenen Breite um. */
function wrap(pdf: { textWidth(text: string, size: number, bold?: boolean): number }, text: string, maxWidth: number, size: number): string[] {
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

function employmentLabel(type: string | null): string {
  // Belege entstehen nur mit geklärter Beschäftigungsart; ältere Kopien ohne Wert bleiben „–“.
  if (!type) return "–";
  return t.contracts.employmentTypes[type as keyof typeof t.contracts.employmentTypes] ?? type;
}

function remunerationLabel(model: string | null, amount: number | null): string {
  if (!model || amount == null) return "–";
  const m = t.contracts.rateModels[model as keyof typeof t.contracts.rateModels] ?? model;
  return `${formatEuro(Number(amount))} ${m}`;
}

export function creditNotePdfFileName(doc: BillingDocument, trainerName?: string | null): string {
  const kind =
    doc.kind === "credit_note" ? "Gutschrift" : doc.kind === "cancellation" ? "Stornogutschrift" : "Taetigkeitsnachweis";
  const id = doc.number ?? `${doc.snapshot.period_from.slice(0, 7)}-v${doc.version}`;
  const name = (trainerName ?? doc.snapshot.recipient.name ?? "")
    .normalize("NFKD")
    .replace(/[^\w-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return `${kind}_${id}${name ? `_${name}` : ""}.pdf`;
}

/** „Oktober 2026“, „September und Oktober 2026“ bzw. „A, B und C“. */
function joinGerman(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} und ${items[items.length - 1]}`;
}

/** Logo-Box oben rechts (pt), Kopf nach DIN 5008 Form A. */
const LOGO_TOP = 36;
const LOGO_MAX_W = 150;
const LOGO_MAX_H = 45;
const HEADER_Y = 100;

export async function buildCreditNotePdf(
  doc: BillingDocument,
  logo?: PdfJpeg | null,
  options?: PdfA3Options,
): Promise<Uint8Array> {
  const pdf = await PdfA3Document.create(options);
  const s = doc.snapshot;
  const isStatement = doc.kind === "statement";
  const isCancellation = doc.kind === "cancellation";
  const sign = isCancellation ? -1 : 1;
  const issuer = s.issuer;
  const recipient = s.recipient;
  const issuerName = issuer.name ?? "";
  const recipientCompany = isStatement ? null : recipient.company_name?.trim() || null;
  const providerName = recipientCompany
    ? `${recipientCompany} (${recipient.name ?? ""})`
    : (recipient.name ?? "");
  let y = 0;

  // Pflichtangaben im Fuß; ab drei Zeilen rückt der Fuß nach oben und der Inhalt endet früher.
  const legalLines = wrap(pdf, issuerLegalFooter(issuer, issuerName), M_RIGHT - M_LEFT, LEGAL_SIZE);
  const footerShift = Math.max(0, legalLines.length - 2) * LEGAL_LEADING;
  const bottom = BOTTOM - footerShift;

  // ── Kopf: Absenderzeile, Anschrift Leistende:r, Block Company rechts ──
  const head = () => {
    const senderLine = [issuerName, ...addressLines(issuer)].join(" · ");
    pdf.text(M_LEFT, HEADER_Y, senderLine, { size: 7, color: MUTED, maxWidth: 260 });
    pdf.line(M_LEFT, HEADER_Y + 4, M_LEFT + 260, HEADER_Y + 4, 0.4, RULE);
    let ay = HEADER_Y + 20;
    // Firmenname (Freelancer:innen mit Firma) über dem Namen, wie die Anschrift auf einem Brief.
    if (recipientCompany) {
      pdf.text(M_LEFT, ay, recipientCompany, { size: 10, maxWidth: 260 });
      ay += 13;
    }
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
    pdf.text(M_RIGHT, ry, issuerName, { size: 9, bold: true, align: "right", maxWidth: 220 });
    for (const line of addressLines(issuer)) {
      ry += 12;
      pdf.text(M_RIGHT, ry, line, { size: 9, align: "right", color: MUTED, maxWidth: 220 });
    }
    return Math.max(ay, ry);
  };
  const headBottom = head();

  // ── Titel und Kopfdaten ──
  y = Math.max(230, headBottom + 55);
  const title = isStatement
    ? doc.number
      ? `${P.statement} ${P.no} ${doc.number}`
      : `${P.statement} ${formatMonthDE(s.period_from.slice(0, 7))}`
    : `${isCancellation ? P.cancellation : P.creditNote} ${P.no} ${doc.number ?? ""}`;
  const dateLabel = isStatement ? P.createdAt : P.date;
  const dateValue = formatDateDE(doc.issue_date);
  const dateValueW = pdf.textWidth(dateValue, 8.5);
  const dateLabelW = pdf.textWidth(dateLabel, 8.5);
  pdf.text(M_LEFT, y, title, {
    size: 15,
    bold: true,
    maxWidth: M_RIGHT - M_LEFT - dateValueW - dateLabelW - 20,
  });
  pdf.text(M_RIGHT - dateValueW - 6, y, dateLabel, { size: 8.5, color: MUTED, align: "right" });
  pdf.text(M_RIGHT, y, dateValue, { size: 8.5, align: "right" });
  y += 22;

  // Nachmeldungen: Leistungszeitraum ab dem frühesten nachgemeldeten Kurs.
  const late = s.extras?.late;
  const lateMonths = late ? joinGerman(late.months.map((m) => formatMonthDE(m))) : "";
  const period = `${formatDateDE(late?.from && late.from < s.period_from ? late.from : s.period_from)} – ${formatDateDE(s.period_to)}`;
  const taxLabel = recipient.vat_id && !recipient.tax_number ? P.vatId : P.taxNumber;
  const taxValue = recipient.tax_number ?? recipient.vat_id ?? "–";
  const meta: [string, string, string, string][] = isStatement
    ? [
        [P.period, period, P.employmentType, employmentLabel(s.employment_type)],
        [P.employer, issuerName, P.remuneration, remunerationLabel(s.rate_model, s.rate_amount)],
        [P.employee, recipient.name ?? "", doc.version > 1 ? P.version : "", doc.version > 1 ? String(doc.version) : ""],
      ]
    : [
        [P.period, period, taxLabel, taxValue],
        [P.provider, providerName, P.courses, String(s.course_count)],
        [
          P.recipient,
          issuerName,
          recipient.supplier_number ? P.supplierNumber : "",
          recipient.supplier_number ?? "",
        ],
      ];
  if (s.studio_name) meta.push([P.studio, s.studio_name, "", ""]);
  for (const [l1, v1, l2, v2] of meta) {
    pdf.text(M_LEFT, y, l1, { size: 8.5, color: MUTED });
    pdf.text(M_LEFT + 95, y, v1, { size: 8.5, maxWidth: 150 });
    if (l2) {
      pdf.text(310, y, l2, { size: 8.5, color: MUTED });
      pdf.text(400, y, v2, { size: 8.5, maxWidth: M_RIGHT - 400 });
    }
    y += 13;
  }
  y += 12;

  const paragraph = (text: string, size = 9) => {
    for (const line of wrap(pdf, text, M_RIGHT - M_LEFT, size)) {
      ensureSpace(13);
      pdf.text(M_LEFT, y, line, { size });
      y += 12.5;
    }
    y += 6;
  };

  const newPage = () => {
    pdf.addPage();
    y = 60;
  };
  const ensureSpace = (needed: number, onBreak?: () => void) => {
    if (y + needed > bottom) {
      newPage();
      onBreak?.();
    }
  };

  // ── Einleitung ──
  if (isStatement) {
    paragraph(P.statementIntro);
    if (late) paragraph(fill(P.lateIntroStatement, { months: lateMonths }), 8.5);
  } else if (isCancellation) {
    paragraph(
      fill(s.standalone ? P.cancellationIntroStandalone : P.cancellationIntro, {
        number: s.cancels?.number ?? "",
        date: s.cancels ? formatDateDE(s.cancels.issue_date) : "",
        reason: s.cancel_reason ?? "",
      }),
    );
  } else {
    if (s.replaces) {
      paragraph(
        fill(P.replacesRef, {
          number: s.replaces.number,
          date: formatDateDE(s.replaces.issue_date),
          cancellation: s.replaces.cancellation_number,
          cancellationDate: formatDateDE(s.replaces.cancellation_date),
        }),
      );
    }
    paragraph(P.intro);
    if (late) paragraph(fill(P.lateIntro, { months: lateMonths }), 8.5);
    if (s.extras?.summary) paragraph(t.billingBlocks.pdf.summaryIntro, 8.5);
  }

  // ── Tabelle ──
  const lines = [...s.lines].sort((a, b) =>
    `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`),
  );
  const fee = (line: BillingLine) => (line.fee == null ? "–" : formatEuro(sign * Number(line.fee)));
  const noteFor = (line: BillingLine) =>
    [line.substitution ? P.substitution : null, line.late ? P.lateNote : null].filter(Boolean).join(", ");
  const courseFor = (line: BillingLine) => line.course;

  if (isStatement) {
    const col = { date: M_LEFT + 4, start: 140, end: 180, dur: 248, studio: 258, course: 338, note: 430, pay: M_RIGHT - 4 };
    const tableHead = () => {
      pdf.line(M_LEFT, y - 11, M_RIGHT, y - 11, 0.4, RULE);
      pdf.text(col.date, y, P.colDate, { size: 7.5, bold: true });
      pdf.text(col.start, y, P.colStart, { size: 7.5, bold: true });
      pdf.text(col.end, y, P.colEnd, { size: 7.5, bold: true });
      pdf.text(col.dur, y, P.colDuration, { size: 7.5, bold: true, align: "right" });
      pdf.text(col.studio, y, P.studio, { size: 7.5, bold: true });
      pdf.text(col.course, y, P.colCourse, { size: 7.5, bold: true });
      pdf.text(col.note, y, P.colNote, { size: 7.5, bold: true });
      pdf.text(col.pay, y, P.colPay, { size: 7.5, bold: true, align: "right" });
      pdf.line(M_LEFT, y + 5, M_RIGHT, y + 5, 0.4, RULE);
      y += 18;
    };
    ensureSpace(60);
    tableHead();
    for (const line of lines) {
      ensureSpace(14, tableHead);
      pdf.text(col.date, y, weekdayShort(line.date), { size: 8 });
      pdf.text(col.date + DATE_OFFSET, y, formatDateDE(line.date), { size: 8 });
      pdf.text(col.start, y, formatTimeShort(line.start), { size: 8 });
      pdf.text(col.end, y, formatTimeShort(line.end), { size: 8 });
      pdf.text(col.dur, y, minutesLabel(line.minutes), { size: 8, align: "right" });
      pdf.text(col.studio, y, line.studio, { size: 8, maxWidth: col.course - col.studio - 6 });
      pdf.text(col.course, y, courseFor(line), { size: 8, maxWidth: col.note - col.course - 6 });
      pdf.text(col.note, y, noteFor(line), { size: 8, maxWidth: 60 });
      pdf.text(col.pay, y, fee(line), { size: 8, align: "right" });
      y += 13;
    }
    if (s.fixed_amount != null) {
      ensureSpace(14, tableHead);
      pdf.text(col.date, y, P.fixedRow, { size: 8 });
      pdf.text(col.pay, y, formatEuro(Number(s.fixed_amount)), { size: 8, align: "right" });
      y += 13;
    }
    // Provision nach Teilnehmerzahl (auch für Minijob/Festanstellung).
    if (s.extras?.provision) {
      const prov = s.extras.provision;
      ensureSpace(14, tableHead);
      pdf.text(
        col.date,
        y,
        fill(prov.count === 1 ? B.provisionOne : B.provision, {
          count: prov.count,
          hours: prov.hours,
          rate: formatEuro(Number(prov.rate)),
        }),
        { size: 8, maxWidth: col.pay - col.date - 70 },
      );
      pdf.text(col.pay, y, formatEuro(Number(prov.amount)), { size: 8, align: "right" });
      y += 13;
    }
    ensureSpace(18);
    pdf.line(M_LEFT, y - 8, M_RIGHT, y - 8, 0.4, RULE);
    pdf.text(col.date, y + 2, fill(s.course_count === 1 ? P.totalOne : P.total, { count: s.course_count }), { size: 8, bold: true });
    pdf.text(col.dur, y + 2, hoursLabel(s.minutes), { size: 8, bold: true, align: "right" });
    pdf.text(col.pay, y + 2, formatEuro(Number(doc.gross)), { size: 8, bold: true, align: "right" });
    y += 28;
    paragraph(P.statementLegal, 8);
  } else {
    // Kurse chronologisch (Datum, Uhrzeit), das Studio steht an jeder Zeile.
    const col = { date: M_LEFT + 4, time: 125, studio: 195, course: 280, note: 385, dur: 470, fee: M_RIGHT - 4 };
    const tableHead = () => {
      pdf.line(M_LEFT, y - 11, M_RIGHT, y - 11, 0.4, RULE);
      pdf.text(col.date, y, P.colDate, { size: 7.5, bold: true });
      pdf.text(col.time, y, P.colTime, { size: 7.5, bold: true });
      pdf.text(col.studio, y, P.studio, { size: 7.5, bold: true });
      pdf.text(col.course, y, P.colCourse, { size: 7.5, bold: true });
      pdf.text(col.note, y, P.colNote, { size: 7.5, bold: true });
      pdf.text(col.dur, y, P.colDuration, { size: 7.5, bold: true, align: "right" });
      pdf.text(col.fee, y, P.colFee, { size: 7.5, bold: true, align: "right" });
      pdf.line(M_LEFT, y + 5, M_RIGHT, y + 5, 0.4, RULE);
      y += 18;
    };
    ensureSpace(60);
    tableHead();

    const extras = s.extras ?? {};
    const extraRow = (label: string, amount: number) => {
      ensureSpace(14, tableHead);
      pdf.text(col.date, y, label, { size: 8, maxWidth: col.fee - col.date - 70 });
      pdf.text(col.fee, y, formatEuro(sign * amount), { size: 8, align: "right" });
      y += 13;
    };

    // „Eine Summenzeile“: Kurse stehen nicht einzeln auf dem Beleg (Kursliste in der App/CSV).
    for (const line of extras.summary ? [] : lines) {
      ensureSpace(14, tableHead);
      pdf.text(col.date, y, weekdayShort(line.date), { size: 8 });
      pdf.text(col.date + DATE_OFFSET, y, formatDateDE(line.date), { size: 8 });
      pdf.text(col.time, y, `${formatTimeShort(line.start)} – ${formatTimeShort(line.end)}`, { size: 8 });
      pdf.text(col.studio, y, line.studio, { size: 8, maxWidth: col.course - col.studio - 6 });
      pdf.text(col.course, y, courseFor(line), { size: 8, maxWidth: col.note - col.course - 6 });
      pdf.text(col.note, y, noteFor(line), { size: 8, maxWidth: col.dur - col.note - 31 });
      pdf.text(col.dur, y, minutesLabel(line.minutes), { size: 8, align: "right" });
      pdf.text(col.fee, y, fee(line), { size: 8, align: "right" });
      y += 13;
    }
    y += 3;
    if (extras.summary) {
      extraRow(
        fill(B.summary, { label: extras.summary.label, month: formatMonthDE(s.period_from.slice(0, 7)) }),
        Number(extras.summary.amount),
      );
    } else {
      if (s.fixed_amount != null) {
        ensureSpace(14, tableHead);
        pdf.text(col.date, y, P.fixedRow, { size: 8 });
        pdf.text(col.fee, y, formatEuro(sign * Number(s.fixed_amount)), { size: 8, align: "right" });
        y += 16;
      }
      if (extras.provision) {
        extraRow(
          fill(extras.provision.count === 1 ? B.provisionOne : B.provision, {
            count: extras.provision.count,
            hours: extras.provision.hours,
            rate: formatEuro(Number(extras.provision.rate)),
          }),
          Number(extras.provision.amount),
        );
      }
      for (const c of extras.coordination ?? []) {
        extraRow(fill(B.coordination, { studio: c.studio }), Number(c.amount));
      }
    }
    if (extras.deduction) {
      extraRow(extras.deduction.label, -Number(extras.deduction.amount));
    }

    // Summen
    ensureSpace(60);
    y += 4;
    const sumLabel = 340;
    const rows: [string, number, boolean][] = recipient.kleinunternehmer
      ? [[isCancellation ? P.grossCancellation : P.grossCredit, Number(doc.gross), true]]
      : [
          [P.net, Number(doc.net), false],
          [fill(P.vat, { rate: vatPercent(Number(doc.vat_rate)) }), Number(doc.vat), false],
          [isCancellation ? P.grossCancellation : P.grossCredit, Number(doc.gross), true],
        ];
    rows.forEach(([label, amount, bold], i) => {
      if (bold && i > 0) {
        pdf.line(sumLabel, y - 9, M_RIGHT, y - 9, 0.4, RULE);
      }
      pdf.text(sumLabel, y, label, { size: 9, bold });
      pdf.text(col.fee, y, formatEuro(amount), { size: 9, bold, align: "right" });
      y += 14;
    });
    y += 12;

    if (recipient.kleinunternehmer) paragraph(P.kleinunternehmer, 8.5);

    // Zahlung
    const iban = formatIban(recipient.iban);
    const due = formatDateDE(s.payment_due);
    if (isCancellation) {
      paragraph(
        s.standalone
          ? s.cancels?.paid
            ? P.cancellationClosingPaid
            : P.cancellationClosingUnpaid
          : P.cancellationClosing,
      );
    } else if (s.replaces) {
      const difference = Number(doc.gross) - Number(s.replaces.gross);
      paragraph(
        fill(difference >= 0 ? P.paymentReplaced : P.paymentReplacedNegative, {
          number: s.replaces.number,
          amount: formatEuro(Number(s.replaces.gross)),
          difference: formatEuro(Math.abs(difference)),
          date: due,
          iban,
        }),
      );
    } else {
      paragraph(fill(P.payment, { date: due, iban }));
    }
  }

  // ── Fußzeile auf jeder Seite ──
  const pages = pdf.pageCount;
  for (let i = 0; i < pages; i++) {
    pdf.goToPage(i);
    const footerY = FOOTER_Y - footerShift;
    pdf.line(M_LEFT, footerY - 10, M_RIGHT, footerY - 10, 0.3, RULE);
    const left = isStatement
      ? `${issuerName} · ${P.statement} ${formatMonthDE(s.period_from.slice(0, 7))}`
      : s.consent_at
        ? `${issuerName} · ${fill(P.footerConsent, { date: formatDateDE(s.consent_at.slice(0, 10)) })}`
        : issuerName;
    pdf.text(M_LEFT, footerY, left, { size: 7, color: MUTED, maxWidth: 380 });
    pdf.text(M_RIGHT, footerY, fill(P.footerPage, { page: i + 1, pages }), {
      size: 7,
      color: MUTED,
      align: "right",
    });
    legalLines.forEach((line, k) => {
      pdf.text(M_LEFT, footerY + 9 + k * LEGAL_LEADING, line, { size: LEGAL_SIZE, color: MUTED });
    });
  }

  const zugferdXml = isZugferdBillingDocument(doc) ? buildCreditNoteZugferdXml(doc) : undefined;
  const author =
    companyLegalName({
      name: issuerName,
      legal_name: issuer.legal_name,
      legal_form: issuer.legal_form,
    }) || issuerName || "class-y";

  return pdf.toBytes({
    title,
    author,
    subject: isStatement
      ? `${P.statement} ${formatMonthDE(s.period_from.slice(0, 7))}`
      : `${isCancellation ? P.cancellation : P.creditNote} ${doc.number ?? ""}`.trim(),
    dateIso: doc.issue_date,
    documentSeed: `${doc.id}|${doc.kind}|${doc.number ?? doc.version}`,
    zugferdXml,
  });
}
