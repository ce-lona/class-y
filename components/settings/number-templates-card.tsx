"use client";

import { useQuery } from "@tanstack/react-query";
import { exampleText, NumberTemplateEditor, type NumberTemplateField } from "@/components/number-template-editor";
import { useSaveBillingSettings } from "@/hooks/useCreditNotes";
import type { BillingSettings, BillingSettingsInput } from "@/lib/creditNotes";
import { renderNumberTemplate } from "@/lib/numberTemplates";
import { createClient } from "@/lib/supabase/client";
import { t } from "@/i18n";

const T = t.billingSettings;

type TplKey =
  | "number_tpl_credit"
  | "number_tpl_coordination"
  | "number_tpl_statement"
  | "number_tpl_cancellation"
  | "number_tpl_correction";

function useCompanyCode(companyId: string) {
  return useQuery({
    queryKey: ["company-studio-code", companyId],
    queryFn: async () => {
      const { data, error } = await createClient().from("companies").select("studio_code").eq("id", companyId).maybeSingle();
      if (error) throw error;
      return ((data as { studio_code: string | null } | null)?.studio_code ?? "").trim().toUpperCase() || null;
    },
  });
}

/** Einstellungen › Abrechnung › Nummernkreise (Vorlagen mit Platzhaltern). */
export function NumberTemplatesCard({
  companyId,
  settings,
  settingsInput,
  canEdit,
  showCoordination,
}: {
  companyId: string;
  settings: BillingSettings;
  settingsInput: (s: BillingSettings) => BillingSettingsInput;
  canEdit: boolean;
  showCoordination: boolean;
}) {
  const save = useSaveBillingSettings(companyId);
  const { data: code } = useCompanyCode(companyId);
  const month = new Date().toISOString().slice(0, 7);
  const base = (tpl: string, nr: number, abrnr: string) => renderNumberTemplate(tpl, { month, fk: code, nr, abrnr });

  const fields: NumberTemplateField[] = [
    {
      key: "number_tpl_credit",
      label: T.numbersCredit,
      role: "base",
      example: (d) => exampleText(`${base(d.number_tpl_credit, 1, "12")}, ${base(d.number_tpl_credit, 2, "14")}`),
      extraProblem: (d) => (d.number_tpl_credit.includes("{FK}") && !code ? "code_missing" : null),
    },
  ];
  if (showCoordination) {
    fields.push({
      key: "number_tpl_coordination",
      label: T.numbersCoordination,
      role: "base",
      example: (d) => exampleText(base(d.number_tpl_coordination, 1, "18")),
      extraProblem: (d) =>
        d.number_tpl_coordination.includes("{FK}") && !code
          ? "code_missing"
          : d.number_tpl_coordination.trim() === d.number_tpl_credit.trim() && d.number_tpl_credit.includes("{ABRNR}")
            ? "duplicate"
            : null,
    });
  }
  if (settings.employee_statements) {
    fields.push({
      key: "number_tpl_statement",
      label: T.numbersStatement,
      role: "base",
      example: (d) => exampleText(base(d.number_tpl_statement, 1, "33")),
      extraProblem: (d) =>
        d.number_tpl_statement.includes("{FK}") && !code
          ? "code_missing"
          : d.number_tpl_statement.trim() === d.number_tpl_credit.trim()
            ? "duplicate"
            : null,
    });
  }
  const original = (d: Record<string, string>) => base(d.number_tpl_credit, 1, "12");
  fields.push(
    {
      key: "number_tpl_cancellation",
      label: T.numbersCancellation,
      role: "follow",
      example: (d) =>
        exampleText(
          renderNumberTemplate(d.number_tpl_cancellation, { month, nummer: original(d), n: 1 }),
          renderNumberTemplate(d.number_tpl_cancellation, { month, nummer: original(d), n: 2 }),
        ),
    },
    {
      key: "number_tpl_correction",
      label: T.numbersCorrection,
      role: "follow",
      example: (d) =>
        exampleText(
          renderNumberTemplate(d.number_tpl_correction, { month, nummer: original(d), n: 1 }),
          renderNumberTemplate(d.number_tpl_correction, { month, nummer: original(d), n: 2 }),
        ),
      extraProblem: (d) =>
        d.number_tpl_correction.trim() === d.number_tpl_cancellation.trim() ? "same_as_cancellation" : null,
    },
  );

  const values: Record<TplKey, string> = {
    number_tpl_credit: settings.number_tpl_credit,
    number_tpl_coordination: settings.number_tpl_coordination,
    number_tpl_statement: settings.number_tpl_statement,
    number_tpl_cancellation: settings.number_tpl_cancellation,
    number_tpl_correction: settings.number_tpl_correction,
  };

  return (
    <section data-testid="billing-numbers">
      <div className="mb-1.5 px-0.5 text-xs font-semibold text-muted-foreground">{T.numbersSection}</div>
      <NumberTemplateEditor
        testId="billing-numbers-editor"
        placeholders={["YYYY", "YY", "MM", "FK", "NR4", "ABRNR", "NUMMER", "N", "N2", "V"]}
        fields={fields}
        values={values}
        canEdit={canEdit}
        saving={save.isPending}
        onSave={async (d) => {
          await save.mutateAsync({ ...settingsInput(settings), ...(d as Partial<Record<TplKey, string>>) });
        }}
        before={
          <div className="flex items-center gap-3 border-t border-border px-4 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">
                {T.numbersCode} <span className="font-mono text-xs font-normal text-muted-foreground">{"{FK}"}</span>
              </div>
              <div className={code ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>
                {code ? T.numbersCodeHint : T.numbersCodeMissing}
              </div>
            </div>
            <span className="font-mono text-sm font-bold">{code ?? "—"}</span>
          </div>
        }
        after={<p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">{T.numbersValidFrom}</p>}
      />
    </section>
  );
}
