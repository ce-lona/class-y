"use client";

import { useState } from "react";
import { Check, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popconfirm } from "@/components/ui/popconfirm";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useCourseTypeGroups, useDeleteCourseTypeGroup, useSaveCourseTypeGroup } from "@/hooks/useCourseTypeGroups";
import { GROUP_COLORS, groupErrorCode, type CourseTypeGroup } from "@/lib/courseTypeGroups";
import { isCourseTypeApproved } from "@/lib/courseTypes";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const G = t.formats.groups;

export function GroupDot({ color, className }: { color: string | null | undefined; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-2 shrink-0 rounded-full", className)}
      style={{ background: color ?? "var(--muted-foreground)" }}
    />
  );
}

interface Draft {
  id: string | null;
  name: string;
  color: string;
  courseTypeIds: string[];
}

/**
 * Einstellungen › Kurse › Formatgruppen: Firmen-Admins fassen Kursformate zu Gruppen zusammen.
 * Kurskoordination sieht die Gruppen nur.
 */
export function CourseTypeGroupsCard({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const { data: groups, isLoading } = useCourseTypeGroups(companyId);
  const { data: courseTypes } = useCourseTypes(companyId, { approvedOnly: true });
  const save = useSaveCourseTypeGroup(companyId);
  const remove = useDeleteCourseTypeGroup(companyId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  const typeName = new Map((courseTypes ?? []).map((ct) => [ct.id, ct.name]));

  function openNew() {
    setError(null);
    setDraft({
      id: null,
      name: "",
      color: GROUP_COLORS[(groups?.length ?? 0) % GROUP_COLORS.length],
      courseTypeIds: [],
    });
  }

  function openEdit(g: CourseTypeGroup) {
    setError(null);
    setDraft({ id: g.id, name: g.name, color: g.color ?? GROUP_COLORS[0], courseTypeIds: g.course_type_ids });
  }

  async function submit() {
    if (!draft) return;
    if (!draft.name.trim()) {
      setError(G.nameRequired);
      return;
    }
    setError(null);
    try {
      await save.mutateAsync({ id: draft.id, name: draft.name, color: draft.color, courseTypeIds: draft.courseTypeIds });
      setDraft(null);
    } catch (e) {
      console.error(e);
      setError(groupErrorCode(e).includes("group_name_taken") ? G.nameTaken : G.error);
    }
  }

  if (!canEdit && !isLoading && (groups ?? []).length === 0) return null;

  const editor = draft && (
    <div className="space-y-3 border-b border-border bg-muted/30 px-4 py-4" data-testid="course-type-group-editor">
      <p className="text-sm font-semibold">{draft.id ? G.editTitle : G.newTitle}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-48 flex-1 space-y-1 text-xs font-semibold">
          <span>{G.name}</span>
          <Input
            value={draft.name}
            maxLength={60}
            placeholder={G.namePlaceholder}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            aria-label={G.name}
          />
        </label>
        <div className="space-y-1">
          <span className="text-xs font-semibold">{G.color}</span>
          <div className="flex gap-1.5" role="radiogroup" aria-label={G.color}>
            {GROUP_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={draft.color === c}
                aria-label={c}
                onClick={() => setDraft({ ...draft, color: c })}
                className={cn(
                  "grid size-7 place-items-center rounded-full border-2",
                  draft.color === c ? "border-foreground" : "border-transparent",
                )}
              >
                <span className="size-4 rounded-full" style={{ background: c }} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-semibold">
          {G.formats} <span className="font-normal text-muted-foreground">· {G.formatsHint}</span>
        </p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={G.formats}>
          {(courseTypes ?? []).filter(isCourseTypeApproved).map((ct) => {
            const on = draft.courseTypeIds.includes(ct.id);
            return (
              <button
                key={ct.id}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setDraft({
                    ...draft,
                    courseTypeIds: on ? draft.courseTypeIds.filter((x) => x !== ct.id) : [...draft.courseTypeIds, ct.id],
                  })
                }
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px] font-semibold",
                  on ? "border-primary-200 bg-accent text-accent-foreground" : "border-border text-muted-foreground hover:border-muted-foreground",
                )}
              >
                {on && <Check className="size-3" strokeWidth={2.6} />}
                {ct.name}
              </button>
            );
          })}
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={() => void submit()} disabled={save.isPending}>
          {draft.id ? G.save : G.create}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setDraft(null)}>
          {G.cancel}
        </Button>
        {draft.id && (
          <Popconfirm
            trigger={
              <Button type="button" size="sm" variant="ghost" className="ml-auto text-destructive">
                {G.delete}
              </Button>
            }
            title={G.deleteTitle}
            hint={G.deleteHint}
            actionLabel={G.delete}
            onConfirm={() => remove.mutate(draft.id!, { onSuccess: () => setDraft(null) })}
          />
        )}
      </div>
    </div>
  );

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="course-type-groups">
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <h2 className="font-heading text-base font-bold">{G.title}</h2>
        {groups && <span className="text-xs text-muted-foreground">{groups.length}</span>}
        {canEdit && (
          <Button type="button" size="sm" className="ml-auto gap-1" onClick={openNew}>
            <Plus className="size-4" />
            {G.add}
          </Button>
        )}
      </div>
      {draft && !draft.id && editor}
      {isLoading ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{t.common.loading}</p>
      ) : (groups ?? []).length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground">{G.empty}</p>
      ) : (
        <div className="divide-y divide-border">
          {(groups ?? []).map((g) => (
            <div key={g.id}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
                <span className="flex w-36 shrink-0 items-center gap-2 text-sm font-bold">
                  <GroupDot color={g.color} />
                  <span className="truncate">{g.name}</span>
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                  {g.course_type_ids
                    .map((id) => typeName.get(id))
                    .filter((n): n is string => !!n)
                    .sort((a, b) => a.localeCompare(b))
                    .map((n) => (
                      <span key={n} className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                        {n}
                      </span>
                    ))}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    onClick={() => (draft?.id === g.id ? setDraft(null) : openEdit(g))}
                    aria-label={`${g.name} ${G.edit}`}
                  >
                    <Pencil className="size-3" />
                    {G.edit}
                  </button>
                )}
              </div>
              {draft?.id === g.id && editor}
            </div>
          ))}
        </div>
      )}
      <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">{G.note}</p>
    </section>
  );
}
