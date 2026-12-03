"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Settings } from "lucide-react";
import { Logo } from "@/components/logo";
import { LandingPage } from "@/components/landing/landing-page";
import { buttonVariants } from "@/components/ui/button";
import { useAuthStore } from "@/store/authStore";
import { useIsPlatformAdmin } from "@/hooks/useRoles";
import { useMyCompanies, useMyCompany } from "@/hooks/useCompanyAdmins";
import { PLATFORM_OVERVIEW_THRESHOLD } from "@/components/app-shell/company-switcher";
import { useMyContracts } from "@/hooks/useContracts";
import { useViewedPerson } from "@/hooks/useViewAs";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

type HomePageProps = {
  /** Vom Server: Supabase-Anmelde-Cookie vorhanden. Ohne Cookie rendert schon das Server-HTML die
   *  Startseite (für Suchmaschinen und Link-Vorschauen) statt „Lädt…“. */
  hasAuthCookie: boolean;
};

export function HomePage({ hasAuthCookie }: HomePageProps) {
  const router = useRouter();
  const { session, isLoading: sessionLoading } = useAuthStore();
  const { data: isPlatformAdmin, isLoading: platformAdminLoading } = useIsPlatformAdmin();
  const { data: company, isLoading: companyLoading } = useMyCompany();
  const { data: companies } = useMyCompanies();
  const { data: myContracts, isLoading: contractsLoading } = useMyContracts();
  // „Als Person ansehen“: Startseite der angesehenen Person statt der Plattform-Übersicht.
  const viewingPerson = useViewedPerson() !== null;

  const hasActiveTrainerContract = (myContracts ?? []).some((c) => c.status === "active");
  const roleLoading =
    sessionLoading ||
    (!!session && (platformAdminLoading || companyLoading || contractsLoading));

  useEffect(() => {
    if (roleLoading) return;
    // Plattform-Admins starten ab 20 Companies (oder ohne Company) in der Plattform-Übersicht.
    if (isPlatformAdmin && !viewingPerson && (!company || (companies?.length ?? 0) >= PLATFORM_OVERVIEW_THRESHOLD)) {
      router.replace("/companies");
    } else if (company && hasActiveTrainerContract && window.matchMedia("(max-width: 767px)").matches) {
      // Admin mit eigener Vereinbarung startet auf dem Handy im Start-Tab (Admin-Ansicht am Desktop).
      router.replace("/home");
    } else if (company) {
      router.replace(company.role === "bookkeeper" ? "/billing" : "/overview");
    } else if (hasActiveTrainerContract || viewingPerson) {
      // Trainer:innen starten auf Desktop und Handy in der Übersicht (/home, am Handy Tab „Start“).
      router.replace("/home");
    }
  }, [roleLoading, isPlatformAdmin, viewingPerson, company, companies, hasActiveTrainerContract, router]);

  if ((sessionLoading && hasAuthCookie) || (session && roleLoading)) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  if (session) {
    // Eingeloggt als Trainer:in ohne eigenen Kurs-Bereich (folgt in Schritt 2c) —
    // direkter Einstieg zu Stammdaten & Vertragsangeboten.
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-8 text-center shadow-xs">
          <div className="text-3xl">
            <Logo aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-heading text-xl font-extrabold">
              {t.landing.trainerWelcomeTitle}
            </h1>
            <p className="text-sm text-muted-foreground">{session.user.email}</p>
          </div>
          <p className="text-sm text-muted-foreground">{t.landing.trainerWelcomeText}</p>
          <Link href="/profile" className={cn(buttonVariants({ size: "lg" }), "w-full gap-2")}>
            <Settings className="size-4" />
            <span>{t.landing.openSettings}</span>
          </Link>
        </div>
      </div>
    );
  }

  return <LandingPage />;
}
