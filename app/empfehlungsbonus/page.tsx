import type { Metadata } from "next";
import { ReferralPage } from "@/components/referral/referral-page";
import { de } from "@/i18n/de";

export const metadata: Metadata = {
  title: `${de.referral.pageTitle} · class-y`,
  description: "100 € für jede Empfehlung eines neuen Studios, das class-y nutzt: Ablauf und Teilnahmebedingungen.",
  alternates: { canonical: "/empfehlungsbonus" },
};

export default function EmpfehlungsbonusPage() {
  return <ReferralPage />;
}
