"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoleExplanation, roleSummary } from "@/components/role-explanation";
import { useChangeTeamMemberRole } from "@/hooks/useTeam";
import { ASSIGNABLE_ROLES, type AssignableRole, type TeamMember, type TeamRole } from "@/lib/team";
import { useAuthStore } from "@/store/authStore";
import { cn } from "@/lib/utils";
import { coordinationOffered } from "@/lib/coordinators";
import { t } from "@/i18n";

const roleLabel: Record<TeamRole, string> = {
  company_admin: t.team.roleAdmin,
  coordinator: t.team.roleStudioAdmin,
  bookkeeper: t.team.roleBookkeeper,
  trainer: t.team.roleTrainer,
};

type RoleErrorKey = keyof typeof t.team.changeRoleErrors;

function roleErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? "");
  const key = Object.keys(t.team.changeRoleErrors).find((k) => k !== "generic" && message.includes(k)) as
    | RoleErrorKey
    | undefined;
  return t.team.changeRoleErrors[key ?? "generic"];
}

/**
 * Rolle und Rechte einer Person im Personen-Panel: Erklärung der aktuellen Rolle und (für
 * Company-Admins) Rolle ändern bzw. Trainer:innen eine weitere Rolle geben. Verschickt keine
 * E-Mail; die Regeln (letzter Admin, keine Selbst-Eskalation) prüft die Datenbank.
 */
export function TeamRoleSection({
  member,
  companyId,
  studios,
  heldRoles,
  adminCount,
  canManage,
  onChanged,
}: {
  member: TeamMember;
  companyId: string;
  studios: { id: string; name: string }[];
  /** Alle Rollen, die die Person in dieser Company hat (eine Person kann mehrere haben). */
  heldRoles: TeamRole[];
  adminCount: number;
  canManage: boolean;
  onChanged: (message: string) => void;
}) {
  const myId = useAuthStore((state) => state.session?.user.id);
  const change = useChangeTeamMemberRole(companyId);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<AssignableRole | null>(null);
  const [studioIds, setStudioIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const isSelf = member.user_id === myId;
  const fromRole: AssignableRole | null = member.role === "trainer" ? null : member.role;
  const lastAdmin = member.role === "company_admin" && adminCount <= 1;
  // Selbst nur herabstufen (Company-Admin → andere Rolle), nie eine Rolle dazunehmen.
  const selfBlocked = isSelf && member.role !== "company_admin";
  // Kurskoordination nur in Firmen mit mehreren Studios anbieten.
  const options = ASSIGNABLE_ROLES.filter(
    (role) =>
      role !== member.role &&
      !heldRoles.includes(role) &&
      (role !== "coordinator" || coordinationOffered(studios.length))
  );
  const changeable = canManage && !lastAdmin && !selfBlocked && options.length > 0;
  const needsStudioChoice = target === "coordinator" && studios.length > 1;

  function pick(role: AssignableRole) {
    setError(null);
    setTarget(role);
    setStudioIds(role === "coordinator" && studios.length === 1 ? [studios[0].id] : []);
  }

  async function save() {
    if (!target) return;
    if (needsStudioChoice && studioIds.length === 0) {
      setError(t.team.changeRoleErrors.studios_required);
      return;
    }
    if (isSelf && fromRole === "company_admin" && !window.confirm(t.team.changeRoleSelfConfirm)) {
      return;
    }
    setError(null);
    try {
      await change.mutateAsync({ userId: member.user_id, fromRole, toRole: target, studioIds });
      setOpen(false);
      setTarget(null);
      onChanged(t.team.changeRoleSaved);
    } catch (e) {
      console.error(e);
      setError(roleErrorMessage(e));
    }
  }

  return (
    <div className="space-y-2.5">
      <div>
        <p className="text-sm font-semibold">{roleLabel[member.role]}</p>
        <p className="text-[13px] text-muted-foreground">{roleSummary(member.role)}</p>
        <RoleExplanation role={member.role} companyId={companyId} className="mt-1.5" />
      </div>

      {canManage && lastAdmin && <p className="text-[13px] text-muted-foreground">{t.team.lastAdminHint}</p>}

      {changeable && !open && (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          {fromRole ? t.team.changeRole : t.team.addRole}
        </Button>
      )}

      {changeable && open && (
        <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3">
          <p className="text-[13px] text-muted-foreground">
            {fromRole ? t.team.changeRoleHint : `${t.team.addRoleHint} ${t.team.changeRoleHint}`}
          </p>
          <div role="radiogroup" aria-label={fromRole ? t.team.changeRole : t.team.addRole} className="space-y-2">
            {options.map((role) => {
              const selected = target === role;
              const disabled = role === "coordinator" && studios.length === 0;
              return (
                <div
                  key={role}
                  className={cn(
                    "rounded-[10px] border bg-card",
                    selected ? "border-primary ring-1 ring-primary ring-inset" : "border-border",
                  )}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={disabled}
                    onClick={() => pick(role)}
                    className="flex w-full flex-col items-start px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="text-sm font-bold">{roleLabel[role]}</span>
                    <span className="text-[13px] text-muted-foreground">
                      {disabled ? t.coordinators.noStudiosYet : roleSummary(role)}
                    </span>
                  </button>
                  {selected && (
                    <div className="mx-3 mb-2.5 space-y-2 border-t border-border/60 pt-2">
                      <RoleExplanation role={role} companyId={companyId} />
                      {needsStudioChoice && (
                        <div className="space-y-1.5">
                          <p className="text-xs font-bold">{t.coordinators.selectStudiosLabel}</p>
                          {studios.map((studio) => (
                            <label key={studio.id} className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                              <input
                                type="checkbox"
                                checked={studioIds.includes(studio.id)}
                                onChange={() => {
                                  setError(null);
                                  setStudioIds((prev) =>
                                    prev.includes(studio.id) ? prev.filter((id) => id !== studio.id) : [...prev, studio.id],
                                  );
                                }}
                                className="size-3.5 rounded accent-primary"
                              />
                              <span>{studio.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2 pt-1">
            <Button size="sm" onClick={save} disabled={!target || change.isPending} disabledReason={!target ? t.hints.roleNotChosen : null} className="gap-1.5">
              <Check className="size-3.5" />
              {t.team.changeRoleSave}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setOpen(false);
                setTarget(null);
                setError(null);
              }}
            >
              {t.common.cancel}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
