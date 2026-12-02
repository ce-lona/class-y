"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuthStore } from "@/store/authStore";
import { useWorkspace } from "@/hooks/useWorkspace";
import { t } from "@/i18n";

/**
 * Blendet admin-interne Rechtstexte (z. B. AVV-Vorlage) für Trainer:innen, Kurskoordination,
 * Buchhaltung und nicht angemeldete Personen aus.
 */
export function LegalAdminGate({ children }: { children: ReactNode }) {
  const { session, isLoading: sessionLoading } = useAuthStore();
  const { hasPlatformRole, myCompanies, isLoading: workspaceLoading } = useWorkspace();

  if (sessionLoading || (session && workspaceLoading)) {
    return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  }

  const allowed =
    !!session && (hasPlatformRole || myCompanies.some((company) => company.role === "company_admin"));

  if (!allowed) {
    return (
      <div className="space-y-4 rounded-xl border border-border bg-card p-6">
        <p className="text-sm text-muted-foreground">{t.legal.adminOnly}</p>
        <Link href="/" className="inline-block text-sm font-semibold text-primary hover:underline">
          {t.legal.backHome}
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}
