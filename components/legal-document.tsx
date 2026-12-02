import { readFile } from "node:fs/promises";
import path from "node:path";
import { LegalMarkdown } from "@/components/legal-markdown";

/**
 * Rendert einen Rechtstext aus docs/legal/*.md. Die Markdown-Dateien sind die einzige
 * Quelle (sie werden auch anwaltlich geprüft), die Seiten zeigen sie nur an.
 */
export type LegalDocName = "impressum" | "datenschutz" | "agb" | "avv-vorlage";

export async function LegalDocument({ name }: { name: LegalDocName }) {
  const source = await readFile(path.join(process.cwd(), "docs", "legal", `${name}.md`), "utf8");
  return <LegalMarkdown source={source} />;
}
