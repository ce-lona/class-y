"use client";

import { useEffect } from "react";
import { ArrowLeft, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

/** Druck-/PDF-Knopf und Zurück-Link in der Kopfzeile der Rechtstexte (im Druck ausgeblendet). */
export function LegalHeaderActions() {
  const router = useRouter();

  // `?print=1` (z. B. PDF-Knopf in der Dokumente-Card): Druckdialog öffnen, sobald der Text da ist.
  // Die AVV rendert erst nach dem Admin-Check, deshalb kurz auf die Überschrift warten.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("print") !== "1") return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (document.querySelector("main h1") || tries > 25) {
        window.clearInterval(timer);
        if (tries <= 25) window.print();
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, []);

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
