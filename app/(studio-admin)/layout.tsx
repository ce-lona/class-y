"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Building2 } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useMyCompany } from "@/hooks/useCompanyAdmins";
import { isBookkeeperPath } from "@/lib/billingAccess";
import { t } from "@/i18n";

export default function StudioAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const { session, isLoading: sessionLoading } = useAuthStore();
  const { data: company, isLoading: companyLoading } = useMyCompany();
  // Buchhaltung darf im Admin-Bereich nur die Abrechnung öffnen (Rechte prüft die Datenbank,
  // hier nur die passende Seite).
  const bookkeeperRedirect = company?.role === "bookkeeper" && !isBookkeeperPath(pathname);

  useEffect(() => {
    if (!sessionLoading && !session) {
      router.replace("/login");
    }
  }, [sessionLoading, session, router]);

  useEffect(() => {
    if (bookkeeperRedirect) router.replace("/billing");
  }, [bookkeeperRedirect, router]);

  if (sessionLoading || companyLoading || bookkeeperRedirect) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  if (!company) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-card p-8 text-center">
          <div className="flex size-11 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
            <Building2 className="size-5" />
          </div>
          <p className="text-sm text-muted-foreground">{t.studioAdmin.noCompany}</p>
        </div>
      </div>
    );
  }

  return <div className="w-full min-w-0 max-w-[1480px] flex-1 px-4 pt-6 pb-24 sm:px-8 md:pb-6">{children}</div>;
}
