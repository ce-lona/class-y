// Nummernkreise als Vorlagen mit Platzhaltern. Gleiche Regeln wie die SQL-Funktionen
// number_template_render / number_template_problem (Migration 20261201235900).

export type NumberTemplateRole = "base" | "follow" | "platform";

export type NumberTemplateProblem =
  | "empty"
  | "too_long"
  | "unknown_placeholder"
  | "invalid_characters"
  | "follow_needs_number"
  | "follow_only_number"
  | "follow_placeholder"
  | "needs_year"
  | "platform_no_counter"
  | "platform_needs_code"
  | "platform_needs_month"
  | "needs_counter"
  | "abrnr_needs_month"
  | "same_as_cancellation"
  | "duplicate"
  | "code_missing";

const KNOWN = /\{(YYYY|YY|MM|FK|ABRNR|NUMMER|V|NR(:[1-9])?|N(:[1-9])?)\}/g;

export interface TemplateValues {
  month?: string; // "2026-12"
  fk?: string | null;
  nr?: number;
  abrnr?: string;
  nummer?: string;
  n?: number;
}

export function renderNumberTemplate(tpl: string, v: TemplateValues = {}): string {
  const [year, month] = (v.month ?? "2026-12").split("-");
  const pad = (value: number, digits?: string) => String(value).padStart(Number(digits ?? 1), "0");
  return tpl
    .replaceAll("{YYYY}", year)
    .replaceAll("{YY}", year.slice(2))
    .replaceAll("{MM}", month)
    .replaceAll("{FK}", v.fk || "?")
    .replaceAll("{ABRNR}", v.abrnr ?? "12")
    .replaceAll("{NUMMER}", v.nummer ?? "?")
    .replaceAll("{V}", String((v.n ?? 1) + 1))
    .replace(/\{NR(?::([1-9]))?\}/g, (_, d) => pad(v.nr ?? 1, d))
    .replace(/\{N(?::([1-9]))?\}/g, (_, d) => pad(v.n ?? 1, d));
}

export function numberTemplateProblem(raw: string, role: NumberTemplateRole): NumberTemplateProblem | null {
  const tpl = raw.trim();
  if (!tpl) return "empty";
  if (tpl.length > 60) return "too_long";
  const rest = tpl.replace(KNOWN, "");
  if (/[{}]/.test(rest)) return "unknown_placeholder";
  if (!/^[A-Za-z0-9/_.-]*$/.test(rest)) return "invalid_characters";
  if (role === "follow") {
    if (!tpl.includes("{NUMMER}")) return "follow_needs_number";
    if (/\{(NR|ABRNR|FK)/.test(tpl)) return "follow_only_number";
    return null;
  }
  if (/\{(NUMMER|V|N(:[1-9])?)\}/.test(tpl)) return "follow_placeholder";
  if (!tpl.includes("{YY")) return "needs_year";
  if (role === "platform") {
    if (/\{(NR|ABRNR)/.test(tpl)) return "platform_no_counter";
    if (!tpl.includes("{FK}")) return "platform_needs_code";
    if (!tpl.includes("{MM}")) return "platform_needs_month";
    return null;
  }
  if (!/\{(NR|ABRNR)/.test(tpl)) return "needs_counter";
  if (tpl.includes("{ABRNR}") && !tpl.includes("{MM}")) return "abrnr_needs_month";
  return null;
}

/** Ohne {N}/{V} bekäme ein zweiter Storno dieselbe Nummer; class-y hängt dann -2, -3 an. */
export function followWithoutCounter(tpl: string): boolean {
  return tpl.includes("{NUMMER}") && !/\{(N(:[1-9])?|V)\}/.test(tpl);
}

export function counterRestarts(tpl: string): "month" | "year" | null {
  if (!tpl.includes("{NR")) return null;
  return tpl.includes("{MM}") ? "month" : "year";
}

export type IssueDateMode = "last" | "first" | "created";

/** Ausstellungsdatum für einen Leistungsmonat ("2026-11") als ISO-Datum. */
export function issueDateFor(mode: IssueDateMode, month: string, created: string): string {
  const [y, m] = month.split("-").map(Number);
  if (mode === "last") return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  if (mode === "first") return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return created;
}

export const COMPANY_NUMBER_DEFAULTS = {
  number_tpl_credit: "G-{YYYY}-{MM}-{NR:4}",
  number_tpl_coordination: "GK-{YYYY}-{MM}-{NR:4}",
  number_tpl_statement: "TN-{YYYY}-{MM}-{NR:4}",
  number_tpl_cancellation: "{NUMMER}-S{N}",
  number_tpl_correction: "{NUMMER}-{N:2}",
} as const;
