"use client";

import { useIsPlatformAdmin } from "@/hooks/useRoles";
import { useMyCompanies, useMyCompany } from "@/hooks/useCompanyAdmins";
import { useCompanyStore } from "@/store/companyStore";
import { useMyContracts } from "@/hooks/useContracts";
import { useViewSession } from "@/hooks/useViewAs";

export type WorkspaceRole = "trainer" | "admin" | "platform";
/** Rolle für Rundgang und Handbuch: Admin-Bereich unterscheidet Admin, Koordination und Buchhaltung. */
export type HelpRole = "trainer" | "admin" | "coordinator" | "bookkeeper" | "platform";

/**
 * Bereich (Trainer, Admin/Studio-Admin, Plattform) aus den vorhandenen Rollen. Es gibt keinen
 * Umschalter mehr: Plattform-Admins sehen Plattform- und Company-Tabs zusammen und wählen die
 * Company oben aus, Company-/Studio-Admins nur bei mehreren Companies. Wer zusätzlich eine aktive
 * Vereinbarung hat, bekommt in der Sidebar einen eigenen Abschnitt „Trainer:in“
 * (showTrainerSection); den vollen Trainer-Bereich mit Bottom-Bar gibt es nur ohne Admin- und
 * Plattform-Rolle.
 * Gemeinsame Quelle für Navigation, Hilfe-Bereich und Rundgang.
 */
export function useWorkspace() {
  const { data: isPlatformAdmin, isLoading: platformLoading } = useIsPlatformAdmin();
  const { data: myCompany, isLoading: companyLoading } = useMyCompany();
  const { data: myCompanies } = useMyCompanies();
  const selectCompany = useCompanyStore((state) => state.selectCompany);
  const { data: myContracts, isLoading: contractsLoading } = useMyContracts();
  const { data: viewSession } = useViewSession(Boolean(isPlatformAdmin));

  const hasActiveContract = (myContracts ?? []).some((c) => c.status === "active");
  const hasPlatformRole = Boolean(isPlatformAdmin);
  // „Als Person ansehen“: Plattform-Admins sehen die Bereiche der Person (nur lesend). Firmen,
  // Rollen und Vereinbarungen kommen dann von der Datenbank für die angesehene Person, der
  // Bereich folgt deren Rollen statt der eigenen Plattform-Rolle.
  const viewingPerson = hasPlatformRole && Boolean(viewSession?.viewed_user_id);
  const platformLayout = hasPlatformRole && !viewingPerson;
  const hasAdminRole = Boolean(myCompany);
  const isCoordinator = myCompany?.role === "coordinator";
  // Buchhaltung: im Admin-Bereich nur „Abrechnung“, rein lesend (Rechte prüft die Datenbank).
  const isBookkeeper = myCompany?.role === "bookkeeper";
  const showTrainerArea =
    !hasAdminRole && !platformLayout && (hasActiveContract || viewingPerson);
  // Admin/Plattform mit eigener aktiver Vereinbarung: Trainer-Abschnitt in der Sidebar.
  const showTrainerSection = hasActiveContract && (hasAdminRole || platformLayout);
  const hasNoRole = !viewingPerson && !hasAdminRole && !hasPlatformRole && !hasActiveContract;

  const activeRole: WorkspaceRole = platformLayout
    ? "platform"
    : hasAdminRole
      ? "admin"
      : "trainer";

  const helpRole: HelpRole | null = hasNoRole
    ? null
    : activeRole === "admin" && isCoordinator
      ? "coordinator"
      : activeRole === "admin" && isBookkeeper
        ? "bookkeeper"
        : activeRole;

  return {
    activeRole,
    helpRole,
    hasActiveContract,
    hasAdminRole,
    hasPlatformRole,
    hasNoRole,
    showTrainerArea,
    showTrainerSection,
    viewingPerson,
    isCoordinator,
    isBookkeeper,
    myCompany,
    myCompanies: myCompanies ?? [],
    selectCompany,
    isLoading: platformLoading || companyLoading || contractsLoading,
  };
}
