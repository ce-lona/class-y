/**
 * ZUGFeRD 2.3 / Factur-X 1.07 XML-Generator nach EN 16931 (UN/CEFACT CII D16B).
 *
 * Erzeugt ausschließlich aus einem unveränderlichen BillingDocument + Snapshot deterministisches
 * CII-XML für:
 *   - Gutschrift nach § 14 Abs. 2 S. 5 UStG: TypeCode 389 (Self-billed invoice)
 *   - Stornogutschrift: TypeCode 261 (Self-billed credit note, Beträge positiv + Referenz BG-3)
 *
 * Rollen im XML (nicht vertauschen!):
 *   - SellerTradeParty (BG-4) = Leistende:r (Trainer:in = snapshot.recipient)
 *   - BuyerTradeParty  (BG-7) = Leistungsempfänger (Company/Studio = snapshot.issuer)
 */

import { formatEuro, formatMonthDE } from "@/lib/billingExport";
import { companyLegalName } from "@/lib/companies";
import { normalizeIban, type BillingAddress, type BillingDocument, type BillingLine } from "@/lib/creditNotes";
import { fillTemplate as fill, formatDateDE, formatTimeShort } from "@/lib/format";
import { de as t } from "@/i18n/de";

const EN16931_GUIDELINE = "urn:cen.eu:en16931:2017";
const KLEINUNTERNEHMER_REASON =
  "Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.";

interface XmlLineItem {
  id: string;
  name: string;
  description?: string;
  quantity: number;
  unitCode: "C62" | "HUR" | "MON";
  unitPrice: number;
  lineTotal: number;
  periodDate?: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function fmtAmount(n: number): string {
  const val = round2(n);
  return (Object.is(val, -0) ? 0 : val).toFixed(2);
}

function fmtQty(n: number): string {
  const val = Math.round(n * 10000) / 10000;
  return Number.isInteger(val) ? String(val) : String(val);
}

function fmtDate102(iso: string): string {
  const clean = iso.slice(0, 10).replace(/-/g, "");
  if (!/^\d{8}$/.test(clean)) throw new Error(`zugferd_invalid_date:${iso}`);
  return clean;
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function cleanText(value: string | null | undefined): string | null {
  const trimmed = value?.replace(/\s+/g, " ").trim();
  return trimmed ? trimmed : null;
}

function normalizeCountryCode(country: string | null | undefined): string {
  const raw = country?.trim().toUpperCase();
  if (raw && /^[A-Z]{2}$/.test(raw)) return raw;
  if (raw === "DEUTSCHLAND" || raw === "GERMANY") return "DE";
  if (raw === "ÖSTERREICH" || raw === "AUSTRIA") return "AT";
  if (raw === "SCHWEIZ" || raw === "SWITZERLAND") return "CH";
  return "DE";
}

function normalizeVatId(vatId: string | null | undefined): string | null {
  const cleaned = vatId?.replace(/\s+/g, "").toUpperCase();
  // EN 16931 BR-CO-9: USt-IdNr. beginnt mit zweistelligem ISO-Länderkürzel.
  return cleaned && /^[A-Z]{2}[A-Z0-9]{2,15}$/.test(cleaned) ? cleaned : null;
}

function buildPostalAddressXml(addr: BillingAddress, indent: string): string {
  const postcode = cleanText(addr.postal_code);
  const lineOne = cleanText([addr.street, addr.house_number].filter(Boolean).join(" "));
  const city = cleanText(addr.city);
  const country = normalizeCountryCode(addr.country);

  const parts: string[] = [];
  if (postcode) parts.push(`${indent}  <ram:PostcodeCode>${esc(postcode)}</ram:PostcodeCode>`);
  if (lineOne) parts.push(`${indent}  <ram:LineOne>${esc(lineOne)}</ram:LineOne>`);
  if (city) parts.push(`${indent}  <ram:CityName>${esc(city)}</ram:CityName>`);
  parts.push(`${indent}  <ram:CountryID>${esc(country)}</ram:CountryID>`);

  return `${indent}<ram:PostalTradeAddress>\n${parts.join("\n")}\n${indent}</ram:PostalTradeAddress>`;
}

function buildLegalNote(doc: BillingDocument): string | null {
  const issuer = doc.snapshot.issuer;
  const seat = issuer.registered_office?.trim() || (issuer.register_number?.trim() ? issuer.city?.trim() : "");
  const register = [issuer.register_court, issuer.register_number].map((v) => v?.trim()).filter(Boolean).join(" ");
  const directors = issuer.managing_directors?.trim();
  const P = t.creditNotes.pdf;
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
  if (parts.length === 0) return null;
  const legalName = companyLegalName({
    name: issuer.name ?? "",
    legal_name: issuer.legal_name,
    legal_form: issuer.legal_form,
  });
  return [legalName, ...parts].filter(Boolean).join(" · ");
}

function buildLineItems(doc: BillingDocument): XmlLineItem[] {
  const s = doc.snapshot;
  const extras = s.extras ?? {};
  const P = t.creditNotes.pdf;
  const B = t.billingBlocks.breakdown;
  const items: XmlLineItem[] = [];
  let seq = 1;

  const pushItem = (item: Omit<XmlLineItem, "id">) => {
    items.push({ ...item, id: String(seq++) });
  };

  if (extras.summary) {
    const amount = round2(Math.abs(Number(extras.summary.amount)));
    const name = fill(B.summary, {
      label: extras.summary.label,
      month: formatMonthDE(s.period_from.slice(0, 7)),
    });
    pushItem({
      name,
      quantity: 1,
      unitCode: "C62",
      unitPrice: amount,
      lineTotal: amount,
    });
  } else {
    const sortedLines: BillingLine[] = [...s.lines].sort((a, b) =>
      `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`),
    );
    for (const line of sortedLines) {
      if (line.fee == null) continue;
      const amount = round2(Math.abs(Number(line.fee)));
      const timeRange = `${formatTimeShort(line.start)}–${formatTimeShort(line.end)}`;
      const notes = [
        line.substitution ? P.substitution : null,
        line.late ? P.lateNote : null,
      ].filter(Boolean);
      const name = `${line.course} · ${line.studio}`;
      const descParts = [
        `${formatDateDE(line.date)} ${timeRange}`,
        `${line.minutes} Min.`,
        ...notes,
      ];
      // Einheit C62 (1 Kurs) mit exaktem Einzelbetrag vermeidet jede Rundungsabweichung
      // bei Stundenmodellen oder 45-Minuten-Rundung (EN 16931 BR-CO-4).
      pushItem({
        name,
        description: descParts.join(" · "),
        quantity: 1,
        unitCode: "C62",
        unitPrice: amount,
        lineTotal: amount,
        periodDate: line.date,
      });
    }

    if (s.fixed_amount != null) {
      const amount = round2(Math.abs(Number(s.fixed_amount)));
      const hours = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(
        s.minutes / 60,
      );
      const desc =
        s.course_count > 0
          ? `${s.course_count} ${s.course_count === 1 ? "Kurs" : "Kurse"} · ${hours} Std.`
          : undefined;
      pushItem({
        name: P.fixedRow,
        description: desc,
        quantity: 1,
        unitCode: "MON",
        unitPrice: amount,
        lineTotal: amount,
      });
    }

    if (extras.provision) {
      const prov = extras.provision;
      const amount = round2(Math.abs(Number(prov.amount)));
      const hours = Number(prov.hours);
      const rate = round2(Math.abs(Number(prov.rate)));
      const exactHourly = hours > 0 && rate > 0 && round2(hours * rate) === amount;
      const label = fill(prov.count === 1 ? B.provisionOne : B.provision, {
        count: prov.count,
        hours: prov.hours,
        rate: formatEuro(rate),
      });
      pushItem({
        name: label,
        quantity: exactHourly ? hours : 1,
        unitCode: exactHourly ? "HUR" : "C62",
        unitPrice: exactHourly ? rate : amount,
        lineTotal: amount,
      });
    }

    for (const c of extras.coordination ?? []) {
      const amount = round2(Math.abs(Number(c.amount)));
      pushItem({
        name: fill(B.coordination, { studio: c.studio }),
        quantity: 1,
        unitCode: "C62",
        unitPrice: amount,
        lineTotal: amount,
      });
    }
  }

  // EN 16931 BR-16 verlangt mindestens eine Position.
  if (items.length === 0) {
    const fallbackAmount = round2(Math.abs(Number(doc.net)) + Math.abs(Number(extras.deduction?.amount ?? 0)));
    pushItem({
      name: `Leistungen ${formatMonthDE(s.period_from.slice(0, 7))}`,
      quantity: 1,
      unitCode: "C62",
      unitPrice: fallbackAmount,
      lineTotal: fallbackAmount,
    });
  }

  return items;
}

/**
 * Prüft, ob ein Beleg ein ZUGFeRD-XML erhält (Gutschriften und Stornogutschriften mit Nummer,
 * keine Tätigkeitsnachweise und keine ungespeicherten Entwürfe).
 */
export function isZugferdBillingDocument(doc: BillingDocument): boolean {
  return (
    (doc.kind === "credit_note" || doc.kind === "cancellation") &&
    doc.id !== "draft" &&
    Boolean(doc.number && doc.number.trim())
  );
}

/**
 * Erzeugt das ZUGFeRD-2.3-/EN-16931-CII-XML für eine Gutschrift (389) oder Stornogutschrift (261).
 */
export function buildCreditNoteZugferdXml(doc: BillingDocument): string {
  if (!isZugferdBillingDocument(doc)) {
    throw new Error(`zugferd_unsupported_document:${doc.kind}:${doc.id}`);
  }

  const s = doc.snapshot;
  const isCancellation = doc.kind === "cancellation";
  const typeCode = isCancellation ? "261" : "389";
  const number = doc.number!.trim();
  const issueDate102 = fmtDate102(doc.issue_date);

  const isExempt = s.recipient.kleinunternehmer || Number(doc.vat_rate) === 0;
  const taxCategory = isExempt ? "E" : "S";
  const taxRatePercent = isExempt ? "0.00" : fmtAmount(Number(doc.vat_rate) * 100);

  // Bei Stornogutschriften (TypeCode 261) sind alle Beträge im XML gemäß EN 16931 positiv.
  const netAmount = round2(Math.abs(Number(doc.net)));
  const vatAmount = round2(Math.abs(Number(doc.vat)));
  const grossAmount = round2(Math.abs(Number(doc.gross)));

  const items = buildLineItems(doc);
  const lineTotalAmount = round2(items.reduce((sum, item) => sum + item.lineTotal, 0));

  const rawDeduction = s.extras?.deduction ? round2(Math.abs(Number(s.extras.deduction.amount))) : 0;
  const deductionAmount = rawDeduction > 0 ? rawDeduction : 0;
  const deductionReason = cleanText(s.extras?.deduction?.label) ?? "Abzug";

  // Invarianz-Prüfung (BR-CO-10 / BR-CO-13 / BR-CO-15): XML-Summen müssen exakt zum Beleg passen.
  const computedTaxBasis = round2(lineTotalAmount - deductionAmount);
  if (Math.abs(computedTaxBasis - netAmount) > 0.001) {
    throw new Error(
      `zugferd_sum_mismatch:lines=${lineTotalAmount},deduction=${deductionAmount},net=${netAmount}`,
    );
  }
  if (Math.abs(round2(netAmount + vatAmount) - grossAmount) > 0.001) {
    throw new Error(
      `zugferd_gross_mismatch:net=${netAmount},vat=${vatAmount},gross=${grossAmount}`,
    );
  }

  // ── Hinweise (BT-22) ────────────────────────────────────────────
  const notes: { content: string; subjectCode?: string }[] = [];
  if (s.consent_at) {
    notes.push({
      content: `Gutschrift gemäß § 14 Abs. 2 S. 5 UStG (Einverständnis vom ${formatDateDE(s.consent_at.slice(0, 10))}).`,
    });
  } else {
    notes.push({ content: "Gutschrift gemäß § 14 Abs. 2 S. 5 UStG." });
  }
  if (isCancellation && s.cancels) {
    notes.push({
      content: `Stornogutschrift zur Gutschrift Nr. ${s.cancels.number} vom ${formatDateDE(s.cancels.issue_date)}.`,
    });
  } else if (s.replaces) {
    notes.push({
      content: `Ersetzt Gutschrift Nr. ${s.replaces.number} vom ${formatDateDE(s.replaces.issue_date)} (Stornogutschrift Nr. ${s.replaces.cancellation_number} vom ${formatDateDE(s.replaces.cancellation_date)}).`,
    });
  }
  const legalNote = buildLegalNote(doc);
  if (legalNote) {
    notes.push({ content: legalNote, subjectCode: "REG" });
  }

  const notesXml = notes
    .map(
      (n) =>
        `    <ram:IncludedNote>\n` +
        `      <ram:Content>${esc(n.content)}</ram:Content>\n` +
        (n.subjectCode ? `      <ram:SubjectCode>${esc(n.subjectCode)}</ram:SubjectCode>\n` : "") +
        `    </ram:IncludedNote>`,
    )
    .join("\n");

  // ── Positionen (BG-25) ──────────────────────────────────────────
  const linesXml = items
    .map((item) => {
      const periodXml = item.periodDate
        ? `\n        <ram:BillingSpecifiedPeriod>\n` +
          `          <ram:StartDateTime><udt:DateTimeString format="102">${fmtDate102(item.periodDate)}</udt:DateTimeString></ram:StartDateTime>\n` +
          `          <ram:EndDateTime><udt:DateTimeString format="102">${fmtDate102(item.periodDate)}</udt:DateTimeString></ram:EndDateTime>\n` +
          `        </ram:BillingSpecifiedPeriod>`
        : "";
      const descXml = item.description ? `\n        <ram:Description>${esc(item.description)}</ram:Description>` : "";
      return (
        `    <ram:IncludedSupplyChainTradeLineItem>\n` +
        `      <ram:AssociatedDocumentLineDocument>\n` +
        `        <ram:LineID>${esc(item.id)}</ram:LineID>\n` +
        `      </ram:AssociatedDocumentLineDocument>\n` +
        `      <ram:SpecifiedTradeProduct>\n` +
        `        <ram:Name>${esc(item.name)}</ram:Name>${descXml}\n` +
        `      </ram:SpecifiedTradeProduct>\n` +
        `      <ram:SpecifiedLineTradeAgreement>\n` +
        `        <ram:NetPriceProductTradePrice>\n` +
        `          <ram:ChargeAmount>${fmtAmount(item.unitPrice)}</ram:ChargeAmount>\n` +
        `        </ram:NetPriceProductTradePrice>\n` +
        `      </ram:SpecifiedLineTradeAgreement>\n` +
        `      <ram:SpecifiedLineTradeDelivery>\n` +
        `        <ram:BilledQuantity unitCode="${item.unitCode}">${fmtQty(item.quantity)}</ram:BilledQuantity>\n` +
        `      </ram:SpecifiedLineTradeDelivery>\n` +
        `      <ram:SpecifiedLineTradeSettlement>\n` +
        `        <ram:ApplicableTradeTax>\n` +
        `          <ram:TypeCode>VAT</ram:TypeCode>\n` +
        `          <ram:CategoryCode>${taxCategory}</ram:CategoryCode>\n` +
        `          <ram:RateApplicablePercent>${taxRatePercent}</ram:RateApplicablePercent>\n` +
        `        </ram:ApplicableTradeTax>${periodXml}\n` +
        `        <ram:SpecifiedTradeSettlementLineMonetarySummation>\n` +
        `          <ram:LineTotalAmount>${fmtAmount(item.lineTotal)}</ram:LineTotalAmount>\n` +
        `        </ram:SpecifiedTradeSettlementLineMonetarySummation>\n` +
        `      </ram:SpecifiedLineTradeSettlement>\n` +
        `    </ram:IncludedSupplyChainTradeLineItem>`
      );
    })
    .join("\n");

  // ── Seller (BG-4) = Leistende:r (Trainer:in / snapshot.recipient) ──
  const seller = s.recipient;
  const sellerCompany = cleanText(seller.company_name);
  const sellerPerson = cleanText(seller.name) ?? "Leistende:r";
  const sellerName = sellerCompany ?? sellerPerson;
  const sellerSupplierNo = cleanText(seller.supplier_number);
  const sellerEmail = cleanText(seller.email);
  const sellerVatId = normalizeVatId(seller.vat_id);
  const sellerTaxNumber = cleanText(seller.tax_number);

  const sellerParts: string[] = [];
  // EN 16931 BR-CO-26 verlangt mindestens BT-29 (Seller ID), BT-30 oder BT-31 (VAT ID).
  // Fehlt bei Kleinunternehmer:innen oder Alt-Belegen sowohl supplier_number als auch vat_id,
  // dient die Steuernummer (ersatzweise Belegnummer) als stabile Seller-ID (BT-29).
  const sellerIdentifier = sellerSupplierNo ?? (!sellerVatId ? (sellerTaxNumber ?? number) : null);
  if (sellerIdentifier) {
    sellerParts.push(`        <ram:ID>${esc(sellerIdentifier)}</ram:ID>`);
  }
  sellerParts.push(`        <ram:Name>${esc(sellerName)}</ram:Name>`);
  if (sellerCompany || sellerEmail) {
    const contactParts: string[] = [];
    if (sellerCompany) contactParts.push(`          <ram:PersonName>${esc(sellerPerson)}</ram:PersonName>`);
    if (sellerEmail) {
      contactParts.push(
        `          <ram:EmailURIUniversalCommunication>\n` +
          `            <ram:URIID>${esc(sellerEmail)}</ram:URIID>\n` +
          `          </ram:EmailURIUniversalCommunication>`,
      );
    }
    sellerParts.push(`        <ram:DefinedTradeContact>\n${contactParts.join("\n")}\n        </ram:DefinedTradeContact>`);
  }
  sellerParts.push(buildPostalAddressXml(seller, "        "));
  if (sellerEmail) {
    sellerParts.push(
      `        <ram:URIUniversalCommunication>\n` +
        `          <ram:URIID schemeID="EM">${esc(sellerEmail)}</ram:URIID>\n` +
        `        </ram:URIUniversalCommunication>`,
    );
  }
  if (sellerTaxNumber) {
    sellerParts.push(
      `        <ram:SpecifiedTaxRegistration>\n` +
        `          <ram:ID schemeID="FC">${esc(sellerTaxNumber)}</ram:ID>\n` +
        `        </ram:SpecifiedTaxRegistration>`,
    );
  }
  if (sellerVatId) {
    sellerParts.push(
      `        <ram:SpecifiedTaxRegistration>\n` +
        `          <ram:ID schemeID="VA">${esc(sellerVatId)}</ram:ID>\n` +
        `        </ram:SpecifiedTaxRegistration>`,
    );
  } else if (!sellerTaxNumber && cleanText(seller.vat_id)) {
    // Fallback falls ein Alt-Beleg eine Steuernummer im USt-IdNr.-Feld hatte.
    sellerParts.push(
      `        <ram:SpecifiedTaxRegistration>\n` +
        `          <ram:ID schemeID="FC">${esc(cleanText(seller.vat_id)!)}</ram:ID>\n` +
        `        </ram:SpecifiedTaxRegistration>`,
    );
  }

  // ── Buyer (BG-7) = Leistungsempfänger (Company / snapshot.issuer) ──
  const buyer = s.issuer;
  const buyerName =
    cleanText(
      companyLegalName({
        name: buyer.name ?? "",
        legal_name: buyer.legal_name,
        legal_form: buyer.legal_form,
      }),
    ) ??
    cleanText(buyer.name) ??
    "Leistungsempfänger";
  const buyerEmail = cleanText(buyer.invoice_email);
  const buyerVatId = normalizeVatId(buyer.vat_id);

  const buyerParts: string[] = [];
  buyerParts.push(`        <ram:Name>${esc(buyerName)}</ram:Name>`);
  buyerParts.push(buildPostalAddressXml(buyer, "        "));
  if (buyerEmail) {
    buyerParts.push(
      `        <ram:URIUniversalCommunication>\n` +
        `          <ram:URIID schemeID="EM">${esc(buyerEmail)}</ram:URIID>\n` +
        `        </ram:URIUniversalCommunication>`,
    );
  }
  if (buyerVatId) {
    buyerParts.push(
      `        <ram:SpecifiedTaxRegistration>\n` +
        `          <ram:ID schemeID="VA">${esc(buyerVatId)}</ram:ID>\n` +
        `        </ram:SpecifiedTaxRegistration>`,
    );
  }

  // ── Settlement (BG-14, BG-16, BG-20, BG-22, BG-23, BG-3) ────────
  const iban = seller.iban ? normalizeIban(seller.iban) : "";
  const paymentMeansXml =
    `      <ram:SpecifiedTradeSettlementPaymentMeans>\n` +
    `        <ram:TypeCode>58</ram:TypeCode>` +
    (iban
      ? `\n        <ram:PayeePartyCreditorFinancialAccount>\n` +
        `          <ram:IBANID>${esc(iban)}</ram:IBANID>\n` +
        `        </ram:PayeePartyCreditorFinancialAccount>`
      : "") +
    `\n      </ram:SpecifiedTradeSettlementPaymentMeans>`;

  const taxBreakdownXml =
    `      <ram:ApplicableTradeTax>\n` +
    `        <ram:CalculatedAmount>${fmtAmount(vatAmount)}</ram:CalculatedAmount>\n` +
    `        <ram:TypeCode>VAT</ram:TypeCode>\n` +
    (isExempt ? `        <ram:ExemptionReason>${esc(KLEINUNTERNEHMER_REASON)}</ram:ExemptionReason>\n` : "") +
    `        <ram:BasisAmount>${fmtAmount(netAmount)}</ram:BasisAmount>\n` +
    `        <ram:CategoryCode>${taxCategory}</ram:CategoryCode>\n` +
    `        <ram:RateApplicablePercent>${taxRatePercent}</ram:RateApplicablePercent>\n` +
    `      </ram:ApplicableTradeTax>`;

  const lateFrom = s.extras?.late?.from;
  const periodStart = lateFrom && lateFrom < s.period_from ? lateFrom : s.period_from;
  const billingPeriodXml =
    `      <ram:BillingSpecifiedPeriod>\n` +
    `        <ram:StartDateTime><udt:DateTimeString format="102">${fmtDate102(periodStart)}</udt:DateTimeString></ram:StartDateTime>\n` +
    `        <ram:EndDateTime><udt:DateTimeString format="102">${fmtDate102(s.period_to)}</udt:DateTimeString></ram:EndDateTime>\n` +
    `      </ram:BillingSpecifiedPeriod>`;

  const allowanceXml =
    deductionAmount > 0
      ? `\n      <ram:SpecifiedTradeAllowanceCharge>\n` +
        `        <ram:ChargeIndicator>\n` +
        `          <udt:Indicator>false</udt:Indicator>\n` +
        `        </ram:ChargeIndicator>\n` +
        `        <ram:ActualAmount>${fmtAmount(deductionAmount)}</ram:ActualAmount>\n` +
        `        <ram:Reason>${esc(deductionReason)}</ram:Reason>\n` +
        `        <ram:CategoryTradeTax>\n` +
        `          <ram:TypeCode>VAT</ram:TypeCode>\n` +
        `          <ram:CategoryCode>${taxCategory}</ram:CategoryCode>\n` +
        `          <ram:RateApplicablePercent>${taxRatePercent}</ram:RateApplicablePercent>\n` +
        `        </ram:CategoryTradeTax>\n` +
        `      </ram:SpecifiedTradeAllowanceCharge>`
      : "";

  // BR-CO-25: bei DuePayableAmount > 0 muss BT-9 (DueDateDateTime) oder BT-20 (Description) vorliegen.
  const paymentTermsXml = isCancellation
    ? `\n      <ram:SpecifiedTradePaymentTerms>\n` +
      `        <ram:Description>${esc("Stornogutschrift – kein Auszahlungsanspruch; ggf. Verrechnung mit Folgegutschrift.")}</ram:Description>\n` +
      `      </ram:SpecifiedTradePaymentTerms>`
    : `\n      <ram:SpecifiedTradePaymentTerms>\n` +
      `        <ram:Description>${esc(`Überweisung bis zum ${formatDateDE(s.payment_due)} auf das angegebene Konto.`)}</ram:Description>\n` +
      `        <ram:DueDateDateTime><udt:DateTimeString format="102">${fmtDate102(s.payment_due)}</udt:DateTimeString></ram:DueDateDateTime>\n` +
      `      </ram:SpecifiedTradePaymentTerms>`;

  const monetarySummationXml =
    `      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>\n` +
    `        <ram:LineTotalAmount>${fmtAmount(lineTotalAmount)}</ram:LineTotalAmount>\n` +
    (deductionAmount > 0
      ? `        <ram:AllowanceTotalAmount>${fmtAmount(deductionAmount)}</ram:AllowanceTotalAmount>\n`
      : "") +
    `        <ram:TaxBasisTotalAmount>${fmtAmount(netAmount)}</ram:TaxBasisTotalAmount>\n` +
    `        <ram:TaxTotalAmount currencyID="EUR">${fmtAmount(vatAmount)}</ram:TaxTotalAmount>\n` +
    `        <ram:GrandTotalAmount>${fmtAmount(grossAmount)}</ram:GrandTotalAmount>\n` +
    `        <ram:DuePayableAmount>${fmtAmount(grossAmount)}</ram:DuePayableAmount>\n` +
    `      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>`;

  // BG-3 (InvoiceReferencedDocument): zwingend bei Stornogutschrift (261), zusätzlich bei Korrektur.
  const refDoc = isCancellation ? s.cancels : s.replaces;
  const referencedDocXml = refDoc
    ? `\n      <ram:InvoiceReferencedDocument>\n` +
      `        <ram:IssuerAssignedID>${esc(refDoc.number)}</ram:IssuerAssignedID>\n` +
      `        <ram:FormattedIssueDateTime>\n` +
      `          <qdt:DateTimeString format="102">${fmtDate102(refDoc.issue_date)}</qdt:DateTimeString>\n` +
      `        </ram:FormattedIssueDateTime>\n` +
      `      </ram:InvoiceReferencedDocument>`
    : "";

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rsm:CrossIndustryInvoice` +
    ` xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"` +
    ` xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"` +
    ` xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"` +
    ` xmlns:xs="http://www.w3.org/2001/XMLSchema"` +
    ` xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">\n` +
    `  <rsm:ExchangedDocumentContext>\n` +
    `    <ram:GuidelineSpecifiedDocumentContextParameter>\n` +
    `      <ram:ID>${EN16931_GUIDELINE}</ram:ID>\n` +
    `    </ram:GuidelineSpecifiedDocumentContextParameter>\n` +
    `  </rsm:ExchangedDocumentContext>\n` +
    `  <rsm:ExchangedDocument>\n` +
    `    <ram:ID>${esc(number)}</ram:ID>\n` +
    `    <ram:TypeCode>${typeCode}</ram:TypeCode>\n` +
    `    <ram:IssueDateTime>\n` +
    `      <udt:DateTimeString format="102">${issueDate102}</udt:DateTimeString>\n` +
    `    </ram:IssueDateTime>\n` +
    `${notesXml}\n` +
    `  </rsm:ExchangedDocument>\n` +
    `  <rsm:SupplyChainTradeTransaction>\n` +
    `${linesXml}\n` +
    `    <ram:ApplicableHeaderTradeAgreement>\n` +
    `      <ram:SellerTradeParty>\n` +
    `${sellerParts.join("\n")}\n` +
    `      </ram:SellerTradeParty>\n` +
    `      <ram:BuyerTradeParty>\n` +
    `${buyerParts.join("\n")}\n` +
    `      </ram:BuyerTradeParty>\n` +
    `    </ram:ApplicableHeaderTradeAgreement>\n` +
    `    <ram:ApplicableHeaderTradeDelivery>\n` +
    `      <ram:ActualDeliverySupplyChainEvent>\n` +
    `        <ram:OccurrenceDateTime>\n` +
    `          <udt:DateTimeString format="102">${fmtDate102(s.period_to)}</udt:DateTimeString>\n` +
    `        </ram:OccurrenceDateTime>\n` +
    `      </ram:ActualDeliverySupplyChainEvent>\n` +
    `    </ram:ApplicableHeaderTradeDelivery>\n` +
    `    <ram:ApplicableHeaderTradeSettlement>\n` +
    `      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>\n` +
    `${paymentMeansXml}\n` +
    `${taxBreakdownXml}\n` +
    `${billingPeriodXml}${allowanceXml}${paymentTermsXml}\n` +
    `${monetarySummationXml}${referencedDocXml}\n` +
    `    </ram:ApplicableHeaderTradeSettlement>\n` +
    `  </rsm:SupplyChainTradeTransaction>\n` +
    `</rsm:CrossIndustryInvoice>\n`
  );
}
