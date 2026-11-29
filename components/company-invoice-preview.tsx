import { PaperLines, PreviewFrame } from "@/components/forms/document-preview";
import type { Company } from "@/lib/companies";
import { fillTemplate } from "@/lib/format";
import { t } from "@/i18n/de";

const P = t.forms.preview;

/**
 * Vorschau für Company-Admins: so steht die Firma als Empfängerin auf der class-y-Rechnung
 * (Name = Firmierung, sonst Firmenname, siehe platform_invoice_recipient()).
 */
export function CompanyInvoicePreview({
  company,
  values,
}: {
  company: Pick<Company, "name" | "street" | "house_number" | "postal_code" | "city" | "country">;
  values: { legal_name?: string; vat_id?: string; studio_code?: string; invoice_email?: string };
}) {
  const s = (x: string | null | undefined) => (x ?? "").trim();
  const street = [s(company.street), s(company.house_number)].filter(Boolean).join(" ");
  const city = [s(company.postal_code), s(company.city)].filter(Boolean).join(" ");
  const country = company.country && company.country !== "DE" ? company.country : "";
  const meta = [
    s(values.studio_code) && fillTemplate(P.customerCode, { value: s(values.studio_code).toUpperCase() }),
    s(values.vat_id) && fillTemplate(P.vatId, { value: s(values.vat_id).replace(/\s+/g, "").toUpperCase() }),
  ].filter(Boolean);

  return (
    <PreviewFrame title={P.companyTitle} note={<>{P.companyHint} {P.companyCreditNote}</>}>
      <div className="mb-2.5 border-b border-neutral-200 pb-1.5 text-[9.5px] text-neutral-500">class-y · …</div>
      <div className="text-[12px]">
        <div className="font-semibold">{s(values.legal_name) || company.name}</div>
        {street || city ? (
          <>
            {street && <div>{street}</div>}
            {city && <div>{city}</div>}
            {country && <div>{country}</div>}
          </>
        ) : (
          <div className="text-destructive">{P.companyAddressMissing}</div>
        )}
      </div>
      {meta.length > 0 && (
        <div className="mt-2.5 space-y-0.5 text-[10px] text-neutral-500">
          {meta.map((m) => (
            <div key={m as string}>{m}</div>
          ))}
        </div>
      )}
      <div className="mt-3.5 mb-1 font-heading text-xs font-bold">{P.invoice} CY-{new Date().getFullYear()}-0001</div>
      <PaperLines />
      {s(values.invoice_email) && <div className="mt-3 text-[9.5px] text-neutral-500">→ {s(values.invoice_email)}</div>}
    </PreviewFrame>
  );
}
