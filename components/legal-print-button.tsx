"use client";

import { ArrowLeft, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

/** Druck-/PDF-Knopf und Zurück-Link in der Kopfzeile der Rechtstexte (im Druck ausgeblendet). */
export function LegalHeaderActions() {
  const router = useRouter();
  return (
    <div className="flex items-center gap-2 print:hidden">
      <Button type="button" variant="ghost" size="sm" onClick={() => router.back()}>
        <ArrowLeft className="size-4" />
        <span>{t.legal.backToApp}</span>
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
        <Printer className="size-4" />
        <span>{t.legal.print}</span>
      </Button>
    </div>
  );
}
