import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { LegalAdminGate } from "@/components/legal-admin-gate";
import { PersonalizedAvv } from "@/components/legal/personalized-avv";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: `${t.legal.avv} · class-y`,
  robots: { index: false, follow: false },
};

export default async function AvvPage() {
  const source = await readFile(path.join(process.cwd(), "docs", "legal", "avv-vorlage.md"), "utf8");
  return (
    <LegalAdminGate>
      <PersonalizedAvv source={source} />
    </LegalAdminGate>
  );
}
