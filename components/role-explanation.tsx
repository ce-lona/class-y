"use client";

import { Check, Minus } from "lucide-react";
import { useStudioAdminPermissions } from "@/hooks/useStudioAdminPermissions";
import {
  DEFAULT_STUDIO_ADMIN_PERMISSIONS,
  type PermissionLevel,
  type StudioAdminPermissions,
} from "@/lib/studioAdminPermissions";
import type { TeamRole } from "@/lib/team";
import { cn } from "@/lib/utils";
import { t } from "@/i18n/de";

const r = t.roles;

/** Kurzbeschreibung einer Rolle (eine Zeile, z. B. unter der Rollenwahl). */
export function roleSummary(role: TeamRole): string {
  return r[role].summary;
}

function levelText(level: PermissionLevel): string {
  return level === "allowed"
    ? r.coordinator.levelAllowed
    : level === "approval"
      ? r.coordinator.levelApproval
      : r.coordinator.levelDenied;
}

/** Einstellbare Rechte der Kurskoordination mit der aktuellen Stufe der Company. */
function coordinatorConfigurable(p: StudioAdminPermissions): { label: string; level: PermissionLevel }[] {
  const c = r.coordinator.configurable;
  return [
    { label: c.courseTypes, level: p.course_types },
    { label: c.contracts, level: p.contracts },
    { label: c.endContracts, level: p.contracts === "allowed" ? "allowed" : "denied" },
    { label: c.billing, level: p.billing },
  ];
}

function Bullet({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  const Icon = ok ? Check : Minus;
  return (
    <li className="flex gap-1.5">
      <Icon className={cn("mt-0.5 size-3.5 shrink-0", ok ? "text-success" : "text-muted-foreground")} />
      <span>{children}</span>
    </li>
  );
}

/**
 * Was eine Rolle darf und was nicht. Bei der Kurskoordination stehen zusätzlich die Rechte,
 * die Admins unter Einstellungen festgelegt haben (mit der aktuellen Stufe dieser Company).
 */
export function RoleExplanation({
  role,
  companyId,
  className,
}: {
  role: TeamRole;
  /** Für die aktuellen Rechte der Kurskoordination. */
  companyId?: string;
  className?: string;
}) {
  const { data: permissions } = useStudioAdminPermissions(role === "coordinator" ? companyId : undefined);
  const info = r[role];
  const configurable =
    role === "coordinator" ? coordinatorConfigurable(permissions ?? DEFAULT_STUDIO_ADMIN_PERMISSIONS) : [];
  const can = [...info.can, ...configurable.filter((c) => c.level !== "denied").map((c) =>
    c.level === "approval" ? `${c.label} (${levelText(c.level)})` : c.label,
  )];
  const cannot = [...info.cannot, ...configurable.filter((c) => c.level === "denied").map((c) => c.label)];

  return (
    <div className={cn("space-y-1.5 text-[13px]", className)}>
      <ul className="space-y-0.5" aria-label={r.canTitle}>
        {can.map((line) => (
          <Bullet key={line} ok>
            {line}
          </Bullet>
        ))}
      </ul>
      {cannot.length > 0 && (
        <ul className="space-y-0.5 text-muted-foreground" aria-label={r.cannotTitle}>
          {cannot.map((line) => (
            <Bullet key={line} ok={false}>
              {line}
            </Bullet>
          ))}
        </ul>
      )}
    </div>
  );
}
