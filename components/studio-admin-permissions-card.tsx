"use client";

import { useState } from "react";
import { Check, ShieldCheck } from "lucide-react";
import {
  useSetStudioAdminPermissions,
  useStudioAdminPermissions,
} from "@/hooks/useStudioAdminPermissions";
import { useTransientSaveState } from "@/hooks/useTransientSaveState";
import type { PermissionLevel, StudioAdminPermissions } from "@/lib/studioAdminPermissions";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const levelLabels: Record<PermissionLevel, string> = {
  allowed: t.roleModel.levelAllowed,
  approval: t.roleModel.levelApproval,
  denied: t.roleModel.levelDenied,
};

function LevelPicker<L extends PermissionLevel>({
  name,
  value,
  levels,
  disabled,
  onChange,
}: {
  name: string;
  value: L;
  levels: readonly L[];
  disabled: boolean;
  onChange: (next: L) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className="inline-flex shrink-0 flex-wrap gap-0.5 rounded-[9px] border border-border bg-muted p-[2px]"
    >
      {levels.map((level) => {
        const selected = value === level;
        return (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => {
              if (!selected) onChange(level);
            }}
            className={cn(
              "rounded-[7px] px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-default",
              selected
                ? "bg-card text-foreground shadow-sm ring-1 ring-border"
                : "text-muted-foreground enabled:hover:text-foreground",
            )}
          >
            {levelLabels[level]}
          </button>
        );
      })}
    </div>
  );
}

/** Einstellungen → Firma: Company-Admins legen fest, was Kurskoordinator:innen dürfen (speichert direkt). */
export function StudioAdminPermissionsCard({
  companyId,
  canEdit,
}: {
  companyId: string;
  canEdit: boolean;
}) {
  const { data: saved, isLoading } = useStudioAdminPermissions(companyId);
  const save = useSetStudioAdminPermissions(companyId);
  const [optimistic, setOptimistic] = useState<StudioAdminPermissions | null>(null);
  const feedback = useTransientSaveState();

  if (isLoading || !saved) {
    return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  }

  const current = optimistic ?? saved;

  async function applyChange(patch: Partial<StudioAdminPermissions>) {
    if (!canEdit) return;
    const next: StudioAdminPermissions = { ...current, ...patch };
    setOptimistic(next);
    feedback.markPending();
    try {
      await save.mutateAsync(next);
      setOptimistic(null);
      feedback.markSaved();
    } catch (error) {
      console.error(error);
      setOptimistic(null);
      feedback.markError(t.roleModel.permissionsError);
    }
  }

  const rows = [
    {
      key: "course_types" as const,
      label: t.roleModel.permCourseTypes,
      hint: t.roleModel.permCourseTypesHint,
    },
    {
      key: "contracts" as const,
      label: t.roleModel.permContracts,
      hint: t.roleModel.permContractsHint,
    },
  ];

  return (
    <div className="space-y-4" data-testid="studio-admin-permissions">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 font-heading text-lg font-bold">
            <ShieldCheck className="size-5 text-primary" />
            <span>{t.roleModel.permissionsTitle}</span>
          </h2>
          {feedback.state.status === "error" ? (
            <span className="text-xs text-destructive">{feedback.state.message}</span>
          ) : feedback.state.status === "saved" ? (
            <span
              key={feedback.state.seq}
              title={t.roleModel.permissionsSaved}
              aria-label={t.roleModel.permissionsSaved}
              className="inline-flex items-center rounded-full bg-success-bg px-1.5 py-0.5 text-success animate-in fade-in duration-150"
            >
              <Check className="size-3" />
            </span>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">
          {canEdit ? t.roleModel.permissionsHint : t.roleModel.permissionsReadOnly}
        </p>
      </div>

      <div className="divide-y divide-border rounded-xl border border-border">
        {rows.map((row) => (
          <div
            key={row.key}
            className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold">{row.label}</p>
              <p className="text-xs text-muted-foreground">{row.hint}</p>
            </div>
            <LevelPicker
              name={row.label}
              value={current[row.key]}
              levels={["allowed", "approval", "denied"] as const}
              disabled={!canEdit || save.isPending}
              onChange={(next) => void applyChange({ [row.key]: next })}
            />
          </div>
        ))}
        <div className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{t.roleModel.permBilling}</p>
            <p className="text-xs text-muted-foreground">{t.roleModel.permBillingHint}</p>
          </div>
          <LevelPicker
            name={t.roleModel.permBilling}
            value={current.billing}
            levels={["allowed", "denied"] as const}
            disabled={!canEdit || save.isPending}
            onChange={(next) => void applyChange({ billing: next })}
          />
        </div>
      </div>
    </div>
  );
}
