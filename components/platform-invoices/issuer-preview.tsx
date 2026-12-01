import { PaperLines, PreviewFrame } from "@/components/forms/document-preview";
import { renderNumberTemplate } from "@/lib/numberTemplates";
import { formatIban } from "@/lib/creditNotes";
import { fillTemplate } from "@/lib/format";
import { t } from "@/i18n";

const P = t.forms.preview;

export interface IssuerPreviewValues {
  name: string;
  business_name: string;
  street?: string;
  house_number?: string;
  postal_code?: string;
  city?: string;
  email: string;
  phone: string;
  website: string;
  tax_number: string;
  vat_id: string;
  small_business: boolean;
  account_holder: string;
  iban: string;
  bank_name: string;
  number_prefix: string;
  number_template?: string;
  payment_days: unknown;
}

/** Live-Vorschau des Rechnungskopfs, so wie ihn lib/platformInvoicePdf.ts setzt (vereinfacht). */
export function IssuerPreview({ v }: { v: IssuerPreviewValues }) {
  const s = (x: string | undefined) => (x ?? "").trim();
  const street = [s(v.street), s(v.house_number)].filter(Boolean).join(" ");
  const city = [s(v.postal_code), s(v.city)].filter(Boolean).join(" ");
  const contact = [s(v.email), s(v.phone), s(v.website)].filter(Boolean).join(" · ");
  const now = new Date();
  const number = renderNumberTemplate(s(v.number_template) || "CY-{FK}-{YYYY}-{MM}", {
    month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
    fk: "BFCN",
  });
  const taxParts = [
    s(v.tax_number) ? fillTemplate(P.taxNumber, { value: s(v.tax_number) }) : null,
    s(v.vat_id) ? fillTemplate(P.vatId, { value: s(v.vat_id) }) : null,
  ].filter(Boolean);
  const tax = taxParts.length > 0 ? taxParts.join(" · ") : null;
  const missing = (field: string) => (
    <span className="text-destructive">{fillTemplate(P.missing, { field })}</span>
  );

  return (
    <PreviewFrame title={P.title}>
      <div className="font-heading text-[13px] font-extrabold">{s(v.business_name) || s(v.name) || "–"}</div>
      <div>
        {s(v.business_name) && s(v.name) && <div>{s(v.name)}</div>}
        {street ? <div>{street}</div> : missing(t.companies.street)}
        {city && <div>{city}</div>}
      </div>
      <div className="mt-2 mb-2.5 border-b border-neutral-200 pb-1.5 text-[9.5px] text-neutral-500">
        {contact || " "}
      </div>
      <div>
        {P.sampleRecipient.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div className="mt-3.5 mb-1 font-heading text-xs font-bold">
        {P.invoice} {number}
      </div>
      <PaperLines />
      <div className="mt-2">
        <div>{v.small_business ? P.smallBusiness : P.vat}</div>
        <div>{fillTemplate(P.paymentDays, { days: String(Number(v.payment_days) || 0) })}</div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-1.5 border-t border-neutral-200 pt-1.5 text-[9px] text-neutral-500">
        <div>{tax ?? missing(t.platformInvoices.issuerTaxNumber)}</div>
        <div>
          {s(v.iban) ? (
            <>
              <div>{s(v.account_holder) || s(v.name)}</div>
              <div className="whitespace-nowrap tabular-nums">{formatIban(v.iban)}</div>
              {s(v.bank_name) && <div>{s(v.bank_name)}</div>}
            </>
          ) : (
            missing("IBAN")
          )}
        </div>
      </div>
    </PreviewFrame>
  );
}
