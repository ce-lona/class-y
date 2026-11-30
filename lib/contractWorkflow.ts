import type { CompanyContract } from "@/lib/contracts";

/**
 * Vertragsübersicht (Team › Verträge): Wer ist als Nächstes dran, und was fehlt für die
 * Abrechnung? Reine Logik ohne React, damit Liste, Zähler und Drawer dasselbe sagen.
 *
 * Prüfpunkte je Beschäftigungsart (mit jd abgestimmt):
 * - Freiberuflich: Name, Anschrift, IBAN, Steuernummer, Zustimmung Gutschrift,
 *   Lieferantennr. (nur Hinweis, nur für Firmen-Admins sichtbar), Bestätigung
 * - Minijob/Festangestellt: Name, Anschrift, IBAN, Bestätigung
 * - Ungeklärt: erst die Beschäftigungsart klären
 * Die Bestätigung gibt es erst nach der Annahme (aktive Verträge).
 */

export type BoardGroup = "todo" | "wait" | "ready" | "archive";
export const BOARD_GROUPS: BoardGroup[] = ["todo", "wait", "ready", "archive"];

export type CheckKey =
  | "employment"
  | "name"
  | "address"
  | "iban"
  | "taxNumber"
  | "consent"
  | "supplier"
  | "confirmation";

/** ok = erfüllt, missing = fehlt (blockiert), hint = Hinweis (blockiert nicht ganz). */
export type CheckState = "ok" | "missing" | "hint";

export interface BillingCheck {
  key: CheckKey;
  state: CheckState;
}

export type NextAction = "approve" | "request" | "employment" | "confirm" | "reconfirm" | "supplier";

export type NextReason =
  | "ended"
  | "declined"
  | "approval"
  | "approvalWaiting"
  | "request"
  | "unresolved"
  | "unresolvedWaiting"
  | "offerOpen"
  | "gaps"
  | "confirm"
  | "reconfirm"
  | "supplier"
  | "ready";

export interface NextStep {
  group: BoardGroup;
  reason: NextReason;
  /** Primäraktion für die betrachtende Person; fehlt, wenn andere dran sind. */
  action?: NextAction;
}

export interface WorkflowContext {
  /** Firmen-Admin (Freigaben, Lieferantennummer). */
  isFullAdmin: boolean;
  /** Darf die Beschäftigungsart festlegen bzw. Anträge entscheiden. */
  canEditEmployment: boolean;
  /** Offener Antrag der Trainer:in auf eine andere Beschäftigungsart. */
  hasRequest: boolean;
  /** Freiberuflich ohne Lieferantennummer (nur für Firmen-Admins bekannt). */
  supplierMissing: boolean;
}

const GAP_TO_CHECK: Record<string, CheckKey> = {
  name_missing: "name",
  address_missing: "address",
  iban_missing: "iban",
  tax_number_missing: "taxNumber",
  consent_missing: "consent",
};

export function isArchived(c: Pick<CompanyContract, "status">): boolean {
  return c.status === "ended" || c.status === "declined";
}

/** Fehlende Stammdaten als Prüfpunkt-Schlüssel (unbekannte Codes fallen weg). */
export function gapChecks(gaps: readonly string[] | null | undefined): CheckKey[] {
  return (gaps ?? []).map((g) => GAP_TO_CHECK[g]).filter((k): k is CheckKey => !!k);
}

export function billingChecks(c: CompanyContract, ctx: WorkflowContext): BillingCheck[] {
  if (isArchived(c)) return [];
  if (c.employment_type == null) return [{ key: "employment", state: "missing" }];
  const missing = new Set(gapChecks(c.master_data_gaps));
  const keys: CheckKey[] =
    c.employment_type === "freelancer"
      ? ["name", "address", "iban", "taxNumber", "consent"]
      : ["name", "address", "iban"];
  const checks: BillingCheck[] = keys.map((key) => ({
    key,
    state: missing.has(key) ? "missing" : "ok",
  }));
  if (c.employment_type === "freelancer" && ctx.isFullAdmin) {
    checks.push({ key: "supplier", state: ctx.supplierMissing ? "hint" : "ok" });
  }
  if (c.status === "active") {
    checks.push({
      key: "confirmation",
      state: !c.confirmed_at ? "missing" : c.master_data_changed ? "hint" : "ok",
    });
  }
  return checks;
}

export function nextStep(c: CompanyContract, ctx: WorkflowContext): NextStep {
  if (c.status === "ended") return { group: "archive", reason: "ended" };
  if (c.status === "declined") return { group: "archive", reason: "declined" };
  if (c.approval_status === "pending_approval") {
    return ctx.isFullAdmin
      ? { group: "todo", reason: "approval", action: "approve" }
      : { group: "wait", reason: "approvalWaiting" };
  }
  if (ctx.hasRequest && ctx.canEditEmployment) {
    return { group: "todo", reason: "request", action: "request" };
  }
  if (c.employment_type == null) {
    return ctx.canEditEmployment
      ? { group: "todo", reason: "unresolved", action: "employment" }
      : { group: "wait", reason: "unresolvedWaiting" };
  }
  if (c.status === "pending") return { group: "wait", reason: "offerOpen" };
  if ((c.master_data_gaps?.length ?? 0) > 0) return { group: "wait", reason: "gaps" };
  if (!c.confirmed_at) return { group: "todo", reason: "confirm", action: "confirm" };
  if (c.master_data_changed) return { group: "todo", reason: "reconfirm", action: "reconfirm" };
  if (c.employment_type === "freelancer" && ctx.isFullAdmin && ctx.supplierMissing) {
    return { group: "todo", reason: "supplier", action: "supplier" };
  }
  return { group: "ready", reason: "ready" };
}

/** Neuester Vertrag je E-Mail (aktiv/offen vor beendet). */
export function latestContracts(contracts: CompanyContract[]): Map<string, CompanyContract> {
  const rank = { pending: 0, active: 0, ended: 1, declined: 2 } as const;
  const map = new Map<string, CompanyContract>();
  for (const c of contracts) {
    const key = c.trainer_email.toLowerCase();
    const prev = map.get(key);
    if (
      !prev ||
      rank[c.status] < rank[prev.status] ||
      (rank[c.status] === rank[prev.status] && c.valid_from > prev.valid_from)
    ) {
      map.set(key, c);
    }
  }
  return map;
}

/** Ganze Tage seit einem Zeitpunkt (für „wartet seit …“). */
export function daysSince(iso: string | null | undefined, now: Date = new Date()): number | null {
  if (!iso) return null;
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.max(0, Math.round((startOf(now) - startOf(then)) / 86_400_000));
}
