import { isValidIban, normalizeIban } from "@/lib/creditNotes";

/**
 * Bankleitzahl → BIC und Bankname für deutsche IBANs.
 *
 * Die Daten stammen aus der Bankleitzahlendatei der Deutschen Bundesbank und liegen als statische
 * JSON-Datei im Repo (lib/data/bank-codes-de.json). Die IBAN verlässt dafür nie den Browser.
 * Aktualisieren: scripts/update-bank-codes.mjs (Bundesbank veröffentlicht die Datei quartalsweise).
 */
export interface BankInfo {
  bic: string;
  name: string;
}

type BankTable = Record<string, [bic: string, name: string]>;

let table: Promise<BankTable> | null = null;

/** Lädt die Tabelle erst beim ersten Bedarf (eigener Chunk, ca. 200 KB). */
function loadTable(): Promise<BankTable> {
  table ??= import("@/lib/data/bank-codes-de.json").then((m) => m.default as unknown as BankTable);
  return table;
}

export type IbanCheck =
  | { kind: "empty" }
  | { kind: "incomplete"; remaining: number }
  | { kind: "invalid" }
  | { kind: "valid"; country: string; bank: BankInfo | null };

const DE_LENGTH = 22;

/** Prüft die IBAN (Länge, Prüfziffer) und sucht bei deutschen IBANs die Bank heraus. */
export async function checkIban(value: string): Promise<IbanCheck> {
  const iban = normalizeIban(value);
  if (!iban) return { kind: "empty" };
  if (iban.startsWith("DE") && iban.length < DE_LENGTH) {
    return { kind: "incomplete", remaining: DE_LENGTH - iban.length };
  }
  if (!isValidIban(iban)) {
    // Ausländische IBANs haben unterschiedliche Längen: kurz = noch nicht fertig getippt.
    return iban.length < 15 ? { kind: "incomplete", remaining: 15 - iban.length } : { kind: "invalid" };
  }
  const country = iban.slice(0, 2);
  if (country !== "DE") return { kind: "valid", country, bank: null };
  const entry = (await loadTable())[iban.slice(4, 12)];
  return { kind: "valid", country, bank: entry ? { bic: entry[0], name: entry[1] } : null };
}

/** Formatiert beim Tippen in Vierergruppen, ohne Leerzeichen zu verdoppeln. */
export function formatIbanInput(value: string): string {
  return value
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 34)
    .replace(/(.{4})/g, "$1 ")
    .trim();
}
