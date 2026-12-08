import { createClient } from "@/lib/supabase/client";
import type { BillingPurpose, BillingSkipReason } from "@/lib/creditNotes";

/**
 * Abrechnung → Überweisung: Sammelüberweisung (SEPA-XML pain.001.001.09) und CSV aus den
 * Freelancer-Gutschriften eines Monats. class-y überweist selbst kein Geld.
 *
 * Regeln
 *   * Vor Ablauf der Prüffrist nur bereits freigegebene Gutschriften, danach alle.
 *   * Ausgeschlossen: Korrekturwunsch offen, übersprungen (keine Gutschrift), IBAN fehlt.
 *   * Stornos einer bereits bezahlten Gutschrift werden mit neuen Gutschriften derselben Person
 *     verrechnet; es gibt keine negativen Posten. Ohne neue Gutschrift wartet der Storno auf die
 *     nächste Datei. Stornos unbezahlter Gutschriften spielen keine Rolle.
 *   * Offene Verrechnungsposten aus Vormonaten (Storno einer bezahlten Gutschrift + neue Gutschrift,
 *     `from_month`) liefert get_payment_documents im neuesten Abrechnungsmonat mit. Sie zählen wie
 *     Posten des Monats: eine positive Differenz wird überwiesen (auch ohne neue Gutschrift), eine
 *     negative nur mit einer positiven Gutschrift verrechnet, sonst wartet sie weiter.
 *   * Bezahlte Posten erscheinen als „Bezahlt“ und nicht mehr in der Datei.
 */

export interface PaymentDocument {
  id: string;
  trainer_id: string;
  trainer_name: string | null;
  kind: "credit_note" | "cancellation";
  purpose: BillingPurpose;
  number: string | null;
  status: string;
  issue_date: string;
  review_due: string | null;
  gross: number;
  iban: string | null;
  cancels_id: string | null;
  cancels_paid: boolean;
  paid_at: string | null;
  open_corrections: number;
  /** Monat des Belegs, wenn er als offener Verrechnungsposten aus einem Vormonat kommt. */
  from_month: string | null;
}

export interface SkippedPerson {
  trainer_id: string;
  trainer_name: string;
  skip_reasons: BillingSkipReason[];
}

export type PaymentState = "included" | "netted" | "paid" | "excluded";
export type PaymentExclusion =
  | "in_review"
  | "correction_requested"
  | "iban_missing"
  | "skipped"
  | "carried_over";

export interface PaymentItem {
  key: string;
  documentId: string | null;
  trainerId: string;
  name: string;
  iban: string | null;
  number: string | null;
  kind: "credit_note" | "cancellation" | "skipped";
  purpose: BillingPurpose;
  amount: number;
  state: PaymentState;
  reason: PaymentExclusion | null;
  /** Datum zum Grund (Ende der Prüffrist) bzw. Gründe der Übersprungenen. */
  reviewDue: string | null;
  skipReasons: BillingSkipReason[];
  /** Monat des Belegs bei Posten aus Vormonaten, sonst null. */
  fromMonth: string | null;
}

/** Summe der Posten einer Person aus einem Vormonat, die in diese Überweisung eingehen. */
export interface PaymentCarryIn {
  trainerId: string;
  name: string;
  month: string;
  amount: number;
}

export interface PaymentTransfer {
  trainerId: string;
  name: string;
  iban: string;
  /** Zweck der Überweisung; null, wenn Zwecke zusammengefasst werden mussten. */
  purpose: BillingPurpose | null;
  amount: number;
  /** Gutschriften und verrechnete Stornos dieser Überweisung. */
  numbers: string[];
  offsetNumbers: string[];
  documentIds: string[];
}

export interface PaymentRun {
  items: PaymentItem[];
  transfers: PaymentTransfer[];
  /** Aus Vormonaten in diese Überweisung übernommen (je Person und Monat; + Korrektur, − Überzahlung). */
  carryIn: PaymentCarryIn[];
  total: number;
  /** Personen mit Überweisung (eine Person kann zwei Überweisungen haben). */
  recipientCount: number;
  excludedCount: number;
  paidCount: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

export async function getPaymentDocuments(companyId: string, month: string): Promise<PaymentDocument[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_payment_documents", {
    target_company_id: companyId,
    p_month: `${month.slice(0, 7)}-01`,
  });
  if (error) throw error;
  return ((data ?? []) as PaymentDocument[]).map((d) => ({ ...d, gross: Number(d.gross), from_month: d.from_month ?? null }));
}

export async function markDocumentsPaid(companyId: string, documentIds: string[]): Promise<number> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("mark_billing_documents_paid", {
    target_company_id: companyId,
    p_document_ids: documentIds,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

/** Verlauf: SEPA-Datei bzw. CSV wurde erstellt (die Datei selbst entsteht im Browser). */
export async function logPaymentExport(
  companyId: string,
  month: string,
  format: "sepa" | "csv",
  count: number,
  total: number,
  executionDate?: string,
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("log_billing_payment_export", {
    target_company_id: companyId,
    p_month: `${month.slice(0, 7)}-01`,
    p_format: format,
    p_count: count,
    p_total: total,
    p_execution_date: executionDate ?? null,
  });
  if (error) throw error;
}

const CURRENT_CREDIT = new Set(["open", "approved", "auto_approved", "correction_requested"]);

/**
 * Teilt die Posten einer Person in eine Überweisung je Zweck (Kurse, Kurskoordination „-K“), damit
 * jede Gutschrift mit eigenem Betrag und eigener Nummer auf dem Konto ankommt. Ein Storno zählt zum
 * Zweck seiner Gutschrift. Bliebe ein Teil bei 0 € oder darunter, geht alles in einer Überweisung.
 */
function splitByPurpose(
  credits: PaymentItem[],
  offsets: PaymentItem[],
): { purpose: BillingPurpose | null; credits: PaymentItem[]; offsets: PaymentItem[] }[] {
  const purposes = [...new Set(credits.map((c) => c.purpose))];
  if (purposes.length < 2) return [{ purpose: purposes[0] ?? null, credits, offsets }];
  const parts = PURPOSE_ORDER.filter((p) => purposes.includes(p)).map((purpose) => ({
    purpose,
    credits: credits.filter((c) => c.purpose === purpose),
    offsets: offsets.filter((o) => o.purpose === purpose),
  }));
  const allPlaced = parts.reduce((n, p) => n + p.offsets.length, 0) === offsets.length;
  const allPositive = parts.every((p) => cents([...p.credits, ...p.offsets].reduce((acc, i) => acc + i.amount, 0)) > 0);
  return allPlaced && allPositive ? parts : [{ purpose: null, credits, offsets }];
}

const PURPOSE_ORDER: BillingPurpose[] = ["courses", "coordination"];

/**
 * Entscheidet je Beleg, ob er in die Datei kommt, und bildet die Überweisungen: je Person und Zweck
 * eine (Kurs-Gutschrift und Kurskoordinations-Gutschrift „-K“ getrennt), verrechnet wird je Person.
 */
export function buildPaymentRun(
  documents: PaymentDocument[],
  skipped: SkippedPerson[],
  today: string,
): PaymentRun {
  const items: PaymentItem[] = [];
  const base = (d: PaymentDocument): Omit<PaymentItem, "state" | "reason" | "amount"> => ({
    key: d.id,
    documentId: d.id,
    trainerId: d.trainer_id,
    name: d.trainer_name ?? "",
    iban: d.iban,
    number: d.number,
    kind: d.kind,
    purpose: d.purpose,
    reviewDue: d.review_due,
    skipReasons: [],
    fromMonth: d.from_month ?? null,
  });

  // Kandidaten je Person: Gutschriften (+) und zu verrechnende Stornos (−).
  const candidates = new Map<string, { credits: PaymentItem[]; offsets: PaymentItem[] }>();
  const bucket = (trainerId: string) => {
    let b = candidates.get(trainerId);
    if (!b) {
      b = { credits: [], offsets: [] };
      candidates.set(trainerId, b);
    }
    return b;
  };

  for (const d of documents) {
    if (d.kind === "credit_note") {
      if (!CURRENT_CREDIT.has(d.status)) continue;
      if (d.paid_at) {
        items.push({ ...base(d), amount: d.gross, state: "paid", reason: null });
      } else if (d.status === "correction_requested" || d.open_corrections > 0) {
        items.push({ ...base(d), amount: d.gross, state: "excluded", reason: "correction_requested" });
      } else if (d.status === "open" && (!d.review_due || d.review_due >= today)) {
        items.push({ ...base(d), amount: d.gross, state: "excluded", reason: "in_review" });
      } else if (!d.iban) {
        items.push({ ...base(d), amount: d.gross, state: "excluded", reason: "iban_missing" });
      } else {
        const item: PaymentItem = { ...base(d), amount: d.gross, state: "included", reason: null };
        items.push(item);
        bucket(d.trainer_id).credits.push(item);
      }
    } else if (d.cancels_paid) {
      if (d.paid_at) {
        items.push({ ...base(d), amount: d.gross, state: "paid", reason: null });
      } else {
        const item: PaymentItem = { ...base(d), amount: d.gross, state: "netted", reason: null };
        items.push(item);
        bucket(d.trainer_id).offsets.push(item);
      }
    }
  }

  const transfers: PaymentTransfer[] = [];
  const carryIn: PaymentCarryIn[] = [];
  for (const [trainerId, { credits, offsets }] of candidates) {
    const sum = cents([...credits, ...offsets].reduce((acc, i) => acc + i.amount, 0));
    if (credits.length === 0 || sum <= 0) {
      // Keine negativen Posten: alles wartet auf die nächste Gutschrift.
      for (const i of [...credits, ...offsets]) {
        i.state = "excluded";
        i.reason = "carried_over";
      }
      continue;
    }
    for (const part of splitByPurpose(credits, offsets)) {
      transfers.push({
        trainerId,
        name: credits[0].name,
        iban: credits[0].iban ?? "",
        purpose: part.purpose,
        amount: cents([...part.credits, ...part.offsets].reduce((acc, i) => acc + i.amount, 0)),
        numbers: part.credits.map((c) => c.number ?? "").filter(Boolean),
        offsetNumbers: part.offsets.map((o) => o.number ?? "").filter(Boolean),
        documentIds: [...part.credits, ...part.offsets].map((i) => i.documentId!),
      });
    }
    const earlier = new Map<string, number>();
    for (const i of [...credits, ...offsets]) {
      if (i.fromMonth) earlier.set(i.fromMonth, (earlier.get(i.fromMonth) ?? 0) + i.amount);
    }
    for (const [month, amount] of earlier) {
      carryIn.push({ trainerId, name: credits[0].name, month, amount: cents(amount) });
    }
  }

  for (const s of skipped) {
    items.push({
      key: `skipped:${s.trainer_id}`,
      documentId: null,
      trainerId: s.trainer_id,
      name: s.trainer_name,
      iban: null,
      number: null,
      kind: "skipped",
      purpose: "courses",
      amount: 0,
      state: "excluded",
      reason: s.skip_reasons.includes("iban_missing") ? "iban_missing" : "skipped",
      reviewDue: null,
      skipReasons: s.skip_reasons,
      fromMonth: null,
    });
  }

  items.sort((a, b) => a.name.localeCompare(b.name, "de") || a.key.localeCompare(b.key));
  transfers.sort((a, b) => a.name.localeCompare(b.name, "de"));
  carryIn.sort((a, b) => a.name.localeCompare(b.name, "de") || a.month.localeCompare(b.month));
  return {
    items,
    transfers,
    carryIn,
    total: cents(transfers.reduce((acc, t) => acc + t.amount, 0)),
    recipientCount: new Set(transfers.map((t) => t.trainerId)).size,
    excludedCount: items.filter((i) => i.state === "excluded").length,
    paidCount: items.filter((i) => i.state === "paid").length,
  };
}

// ─────────────────────────────────────────────────────────────────
// Dateien
// ─────────────────────────────────────────────────────────────────

/** Zeichensatz der SEPA-Überweisung (Umlaute umschreiben, Unbekanntes durch Leerzeichen). */
export function sepaText(value: string, max: number): string {
  const map: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss", "&": "+" };
  const text = value
    .replace(/[äöüÄÖÜß&]/g, (c) => map[c])
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9/?:().,'+ -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, max).trim();
}

function xml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;");
}

const amountDot = (n: number) => cents(n).toFixed(2);

export interface PaymentFileInput {
  transfers: PaymentTransfer[];
  payerName: string;
  payerIban: string;
  payerBic: string | null;
  executionDate: string;
  /** Verwendungszweck je Überweisung (fertig formuliert, wird gekürzt). */
  reference: (transfer: PaymentTransfer) => string;
  now?: Date;
}

/** SEPA-Sammelüberweisung im Format pain.001.001.09. */
export function buildSepaXml(input: PaymentFileInput): string {
  const now = input.now ?? new Date();
  const stamp = now.toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const msgId = `CLASSY-${stamp}`;
  const created = now.toISOString().slice(0, 19);
  const total = amountDot(input.transfers.reduce((acc, t) => acc + t.amount, 0));
  const n = input.transfers.length;
  const payer = sepaText(input.payerName, 70);
  const agent = input.payerBic
    ? `<FinInstnId><BICFI>${xml(input.payerBic)}</BICFI></FinInstnId>`
    : `<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>`;

  const tx = input.transfers
    .map(
      (t, i) => `      <CdtTrfTxInf>
        <PmtId><EndToEndId>${xml(`${msgId}-${i + 1}`.slice(0, 35))}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="EUR">${amountDot(t.amount)}</InstdAmt></Amt>
        <Cdtr><Nm>${xml(sepaText(t.name, 70))}</Nm></Cdtr>
        <CdtrAcct><Id><IBAN>${xml(t.iban.replace(/\s+/g, "").toUpperCase())}</IBAN></Id></CdtrAcct>
        <RmtInf><Ustrd>${xml(sepaText(input.reference(t), 140))}</Ustrd></RmtInf>
      </CdtTrfTxInf>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${msgId}</MsgId>
      <CreDtTm>${created}</CreDtTm>
      <NbOfTxs>${n}</NbOfTxs>
      <CtrlSum>${total}</CtrlSum>
      <InitgPty><Nm>${xml(payer)}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${msgId}-1</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>${n}</NbOfTxs>
      <CtrlSum>${total}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf>
      <ReqdExctnDt><Dt>${input.executionDate}</Dt></ReqdExctnDt>
      <Dbtr><Nm>${xml(payer)}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${xml(input.payerIban.replace(/\s+/g, "").toUpperCase())}</IBAN></Id></DbtrAcct>
      <DbtrAgt>${agent}</DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
${tx}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>
`;
}

/** Zeilen für die CSV „Online-Banking“: Empfänger, IBAN, Betrag, Verwendungszweck. */
export function paymentCsvRows(
  transfers: PaymentTransfer[],
  reference: (transfer: PaymentTransfer) => string,
): string[][] {
  return transfers.map((t) => [
    t.name,
    t.iban.replace(/\s+/g, "").toUpperCase(),
    cents(t.amount).toFixed(2).replace(".", ","),
    reference(t).slice(0, 140),
  ]);
}

/**
 * Zeilen für die Qonto-Sammelüberweisung (Vorlage: beneficiary_name,iban,amount,currency,reference;
 * Komma als Trenner, Punkt als Dezimalzeichen, keine Sonderzeichen, Verwendungszweck max. 140).
 */
export const QONTO_CSV_HEADER = ["beneficiary_name", "iban", "amount", "currency", "reference"];

export function paymentQontoCsvRows(
  transfers: PaymentTransfer[],
  reference: (transfer: PaymentTransfer) => string,
): string[][] {
  return transfers.map((t) => [
    sepaText(t.name, 70),
    t.iban.replace(/\s+/g, "").toUpperCase(),
    amountDot(t.amount),
    "EUR",
    sepaText(reference(t), 140),
  ]);
}

/** Nächster Bankarbeitstag nach heute (ohne Feiertage), als YYYY-MM-DD. */
export function nextBusinessDay(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
