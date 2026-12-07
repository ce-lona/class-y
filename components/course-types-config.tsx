"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { Pencil, Plus, Star, Tag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NoSearchResults, SearchInput, matchesSearch } from "@/components/list-toolbar";
import {
  useCourseTypes,
  useCreateCourseType,
  useDeleteCourseType,
  useDeleteCourseTypeAsStudioAdmin,
  useReviewCourseType,
  useSaveCourseTypeAsStudioAdmin,
  useUpdateCourseType,
} from "@/hooks/useCourseTypes";
import { isCourseTypeApproved, type CourseType } from "@/lib/courseTypes";
import { useCourseTypeGroups } from "@/hooks/useCourseTypeGroups";
import { GroupDot } from "@/components/course-type-groups-card";
import type { Studio } from "@/lib/studios";
import { courseTypeSchema } from "@/lib/validators";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.courseTypes;

/** Vorschläge, solange die Firma noch keine Kurstypen mit Formaten hat. */
const FALLBACK_DURATIONS = [30, 45, 60];

/**
 * admin: Company-Admin, alles; studioAdmin: Kurstypen der eigenen Studios (ggf. mit Bestätigung);
 * readOnly: nur ansehen.
 */
export type CourseTypesMode = "admin" | "studioAdmin" | "readOnly";

interface Draft {
  /** null = neuer Kurstyp. */
  id: string | null;
  name: string;
  durations: number[];
  defaultDuration: number | null;
  studioIds: string[];
}

function formatDurations(ct: Pick<CourseType, "durations" | "default_duration_min">) {
  return (
    <>
      {ct.durations.map((d, i) => (
        <span key={d}>
          {i > 0 && " · "}
          {d === ct.default_duration_min && ct.durations.length > 1 ? (
            <b className="font-semibold text-foreground">{d}</b>
          ) : (
            d
          )}
        </span>
      ))}{" "}
      {T.minutesUnit}
    </>
  );
}

function describePendingChange(courseType: CourseType, studios: Studio[]): string | null {
  const change = courseType.pending_change;
  if (!change) return null;
  if ("delete" in change) return t.roleModel.courseTypeDeletePending;
  const studioNames = change.studio_ids
    .map((id) => studios.find((s) => s.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  const durations = (change.durations ?? [change.default_duration_min]).join(" · ");
  const summary = `${change.name}, ${durations} ${T.minutesUnit}${
    studioNames.length > 0 ? `, ${studioNames.join(", ")}` : ""
  }`;
  return t.roleModel.courseTypeChangePending.replace("{change}", summary);
}

function Chip({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function CourseTypeEditor({
  draft,
  setDraft,
  suggestions,
  studios,
  isStudioAdmin,
  error,
  saving,
  onSave,
  onCancel,
  onDelete,
  deleting,
  style,
}: {
  draft: Draft;
  setDraft: (next: Draft) => void;
  suggestions: number[];
  studios: Studio[];
  isStudioAdmin: boolean;
  error: string | null;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  onDelete: (() => void) | null;
  deleting: boolean;
  style?: CSSProperties;
}) {
  const [custom, setCustom] = useState("");
  const chips = [...new Set([...suggestions, ...draft.durations])].sort((a, b) => a - b);
  const multiDefault = draft.durations.length > 1;

  // An/aus; eine aktive Dauer noch mal antippen macht sie zum Standard, den Standard antippen schaltet ihn ab.
  function tapDuration(min: number) {
    const on = draft.durations.includes(min);
    if (!on) {
      const durations = [...draft.durations, min].sort((a, b) => a - b);
      setDraft({ ...draft, durations, defaultDuration: draft.defaultDuration ?? min });
    } else if (draft.defaultDuration !== min && draft.durations.length > 1) {
      setDraft({ ...draft, defaultDuration: min });
    } else {
      const durations = draft.durations.filter((d) => d !== min);
      setDraft({
        ...draft,
        durations,
        defaultDuration: draft.defaultDuration === min ? (durations[0] ?? null) : draft.defaultDuration,
      });
    }
  }

  function addCustom() {
    const min = Number(custom.trim());
    if (!Number.isInteger(min) || min < 5 || min > 480) return;
    setCustom("");
    if (draft.durations.includes(min)) return;
    const durations = [...draft.durations, min].sort((a, b) => a - b);
    setDraft({ ...draft, durations, defaultDuration: draft.defaultDuration ?? min });
  }

  function tapStudio(id: string | null) {
    if (id === null) return setDraft({ ...draft, studioIds: [] });
    setDraft({
      ...draft,
      studioIds: draft.studioIds.includes(id)
        ? draft.studioIds.filter((s) => s !== id)
        : [...draft.studioIds, id],
    });
  }

  const showStudios = studios.length > 1 || (isStudioAdmin && studios.length > 0);

  return (
    <div
      style={style}
      data-testid="course-type-editor"
      className="relative col-span-full -my-px flex flex-col gap-3 border-y border-border bg-muted/60 px-4 py-3 [order:var(--o1)] sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:[order:var(--o2)] lg:[order:var(--o3)]"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <Input
        aria-label={T.name}
        placeholder={T.name}
        value={draft.name}
        autoFocus
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onSave();
          }
        }}
        className="h-8 font-semibold sm:w-56"
      />

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={T.durations}>
        <span className="mr-1 text-xs font-semibold text-muted-foreground">{T.durations}</span>
        {chips.map((min) => {
          const on = draft.durations.includes(min);
          const isDefault = on && multiDefault && draft.defaultDuration === min;
          return (
            <Chip key={min} active={on} onClick={() => tapDuration(min)} title={T.durationChipHint}>
              {min} {T.minutesUnit}
              {isDefault && <Star aria-label={T.defaultDuration} className="size-3 fill-current" />}
            </Chip>
          );
        })}
        <input
          aria-label={T.customDuration}
          placeholder={T.customDurationPlaceholder}
          inputMode="numeric"
          value={custom}
          onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
          onBlur={addCustom}
          className="h-7 w-16 rounded-full border border-dashed border-input bg-transparent px-2.5 text-xs outline-none focus-visible:border-ring"
        />
      </div>

      {showStudios && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={T.studios}>
          <span className="mr-1 text-xs font-semibold text-muted-foreground">{T.studios}</span>
          {!isStudioAdmin && (
            <Chip active={draft.studioIds.length === 0} onClick={() => tapStudio(null)}>
              {T.allStudiosShort}
            </Chip>
          )}
          {studios.map((s) => (
            <Chip key={s.id} active={draft.studioIds.includes(s.id)} onClick={() => tapStudio(s.id)}>
              {s.name}
            </Chip>
          ))}
        </div>
      )}

      {error && <p className="basis-full text-xs text-destructive">{error}</p>}

      <div className="flex items-center gap-2 sm:ml-auto">
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            disabled={deleting}
            className="mr-auto text-xs font-medium text-muted-foreground hover:text-destructive sm:mr-2"
          >
            {T.delete}
          </button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          {t.common.cancel}
        </Button>
        <Button type="button" size="sm" onClick={onSave} disabled={saving}>
          {draft.id ? t.common.save : T.create}
        </Button>
      </div>
    </div>
  );
}

export function CourseTypesConfig({
  companyId,
  studios,
  mode,
}: {
  companyId: string;
  studios: Studio[];
  mode: CourseTypesMode;
}) {
  const { data: courseTypes, isLoading } = useCourseTypes(companyId);
  const { data: groups } = useCourseTypeGroups(companyId);
  const createCourseType = useCreateCourseType(companyId);
  const updateCourseType = useUpdateCourseType(companyId);
  const deleteCourseType = useDeleteCourseType(companyId);
  const saveAsStudioAdmin = useSaveCourseTypeAsStudioAdmin(companyId);
  const deleteAsStudioAdmin = useDeleteCourseTypeAsStudioAdmin(companyId);
  const review = useReviewCourseType(companyId);
  const isStudioAdmin = mode === "studioAdmin";
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Schnellauswahl: alle Dauern, die die Firma schon in Kurstypen nutzt.
  const suggestions = useMemo(() => {
    const used = new Set((courseTypes ?? []).flatMap((ct) => ct.durations));
    return used.size > 0 ? [...used].sort((a, b) => a - b) : FALLBACK_DURATIONS;
  }, [courseTypes]);

  function canEditType(ct: CourseType) {
    if (mode === "admin") return true;
    // Studio-Admins bearbeiten nur Kurstypen, die ausschließlich ihren Studios zugeordnet sind.
    return (
      isStudioAdmin &&
      ct.studio_ids.length > 0 &&
      ct.studio_ids.every((id) => studios.some((s) => s.id === id))
    );
  }

  function open(ct: CourseType) {
    setError(null);
    setNotice(null);
    setDraft({
      id: ct.id,
      name: ct.name,
      durations: ct.durations,
      defaultDuration: ct.default_duration_min,
      studioIds: ct.studio_ids,
    });
  }

  function openNew() {
    setError(null);
    setNotice(null);
    setDraft({
      id: null,
      name: "",
      durations: [],
      defaultDuration: null,
      studioIds: isStudioAdmin && studios.length === 1 ? [studios[0].id] : [],
    });
  }

  async function save() {
    if (!draft) return;
    setError(null);
    const parsed = courseTypeSchema.safeParse({
      name: draft.name,
      durations: draft.durations,
      default_duration_min: draft.defaultDuration ?? 0,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? T.updateError);
      return;
    }
    const values = parsed.data;
    if (isStudioAdmin && draft.studioIds.length === 0) {
      setError(t.roleModel.courseTypeOwnStudiosOnly);
      return;
    }
    try {
      if (isStudioAdmin) {
        const result = await saveAsStudioAdmin.mutateAsync({
          id: draft.id,
          name: values.name,
          default_duration_min: values.default_duration_min,
          durations: values.durations,
          studio_ids: draft.studioIds,
        });
        if (result.pending) setNotice(t.roleModel.courseTypeProposed);
      } else if (draft.id) {
        await updateCourseType.mutateAsync({
          id: draft.id,
          name: values.name,
          default_duration_min: values.default_duration_min,
          durations: values.durations,
          studio_ids: draft.studioIds,
        });
      } else {
        await createCourseType.mutateAsync({
          name: values.name,
          default_duration_min: values.default_duration_min,
          durations: values.durations,
          studio_ids: draft.studioIds,
        });
      }
      setDraft(null);
    } catch (err) {
      console.error(err);
      setError(draft.id ? T.updateError : T.createError);
    }
  }

  async function remove() {
    if (!draft?.id) return;
    setError(null);
    try {
      if (isStudioAdmin) {
        const deleted = await deleteAsStudioAdmin.mutateAsync(draft.id);
        if (!deleted) setNotice(t.roleModel.courseTypeProposed);
      } else {
        await deleteCourseType.mutateAsync(draft.id);
      }
      setDraft(null);
    } catch (err) {
      console.error(err);
      setError(T.deleteError);
    }
  }

  const visible = (courseTypes ?? []).filter((ct) => matchesSearch(search, ct.name));
  const n = visible.length;
  const editingIndex = draft?.id ? visible.findIndex((ct) => ct.id === draft.id) : -1;

  const editor = (style?: CSSProperties) =>
    draft && (
      <CourseTypeEditor
        key={draft.id ?? "new"}
        draft={draft}
        setDraft={setDraft}
        suggestions={suggestions}
        studios={studios}
        isStudioAdmin={isStudioAdmin}
        error={error}
        saving={
          createCourseType.isPending || updateCourseType.isPending || saveAsStudioAdmin.isPending
        }
        onSave={() => void save()}
        onCancel={() => {
          setDraft(null);
          setError(null);
        }}
        onDelete={draft.id ? () => void remove() : null}
        deleting={deleteCourseType.isPending || deleteAsStudioAdmin.isPending}
        style={style}
      />
    );

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-3">
        <h2 className="font-heading text-base font-bold">{T.title}</h2>
        {courseTypes && <span className="text-xs text-muted-foreground">{courseTypes.length}</span>}
        <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
          {courseTypes && courseTypes.length > 0 && (
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={T.searchPlaceholder}
              className="flex-1 sm:w-56 sm:flex-none"
            />
          )}
          {mode !== "readOnly" && (
            <Button type="button" onClick={openNew} className="shrink-0 gap-1">
              <Plus className="size-4" />
              <span>{T.new}</span>
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <p className="border-b border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground">{notice}</p>
      )}
      {error && !draft && (
        <p className="border-b border-border bg-destructive-bg px-4 py-2.5 text-sm text-destructive">{error}</p>
      )}

      {draft && !draft.id && editor()}

      {isLoading ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{t.common.loading}</p>
      ) : n > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((ct, i) => {
            const editable = canEditType(ct);
            const selected = draft?.id === ct.id;
            const pending = !isCourseTypeApproved(ct) || Boolean(ct.pending_change);
            const pendingText = describePendingChange(ct, studios);
            const studioNames = ct.studio_ids
              .map((id) => studios.find((s) => s.id === id)?.name)
              .filter((name): name is string => Boolean(name));
            // Mehrspaltig: die letzte Reihe bekommt keinen Rand unten.
            const lastRow = (cols: number) => i >= n - (n % cols || cols);
            return (
              <div
                key={ct.id}
                style={{ "--o1": 2 * i, "--o2": 2 * i, "--o3": 2 * i } as CSSProperties}
                className={cn(
                  "[order:var(--o1)] sm:[order:var(--o2)] lg:[order:var(--o3)]",
                  "border-b border-border",
                  i === n - 1 && "border-b-0",
                  lastRow(2) ? "sm:border-b-0" : "sm:border-b",
                  lastRow(3) ? "lg:border-b-0" : "lg:border-b",
                  i % 2 === 1 ? "sm:border-l" : "sm:border-l-0",
                  i % 3 === 0 ? "lg:border-l-0" : "lg:border-l",
                )}
              >
                <div
                  role={editable ? "button" : undefined}
                  tabIndex={editable ? 0 : undefined}
                  aria-label={editable ? `${ct.name} ${T.edit}` : undefined}
                  onClick={editable ? () => (selected ? setDraft(null) : open(ct)) : undefined}
                  onKeyDown={
                    editable
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            if (selected) setDraft(null);
                            else open(ct);
                          }
                        }
                      : undefined
                  }
                  className={cn(
                    "group flex min-h-11 items-center gap-3 px-4 py-2 text-sm",
                    editable && "cursor-pointer hover:bg-muted/60",
                    selected && "bg-primary-50 dark:bg-primary-900/30",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate font-semibold">{ct.name}</span>
                  {(groups ?? []).some((g) => g.course_type_ids.includes(ct.id)) && (
                    <span
                      className="flex shrink-0 items-center gap-1"
                      title={(groups ?? [])
                        .filter((g) => g.course_type_ids.includes(ct.id))
                        .map((g) => g.name)
                        .join(", ")}
                      aria-label={`${t.formats.groups.columnGroups}: ${(groups ?? [])
                        .filter((g) => g.course_type_ids.includes(ct.id))
                        .map((g) => g.name)
                        .join(", ")}`}
                    >
                      {(groups ?? [])
                        .filter((g) => g.course_type_ids.includes(ct.id))
                        .map((g) => (
                          <GroupDot key={g.id} color={g.color} />
                        ))}
                    </span>
                  )}
                  {pending && (
                    <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300">
                      {t.roleModel.awaitingApproval}
                    </Badge>
                  )}
                  {studios.length > 1 && (
                    <span className="hidden max-w-[40%] truncate text-xs text-muted-foreground sm:inline">
                      {studioNames.length === 0 ? T.studioBadgeAll : studioNames.join(", ")}
                    </span>
                  )}
                  <span className="shrink-0 text-muted-foreground tabular-nums">{formatDurations(ct)}</span>
                  {editable && (
                    <Pencil className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 max-sm:opacity-60" />
                  )}
                </div>
                {pending && (pendingText || mode === "admin") && (
                  <div className="flex flex-wrap items-center gap-2 px-4 pb-2.5">
                    {pendingText && <p className="text-xs text-muted-foreground">{pendingText}</p>}
                    {mode === "admin" && (
                      <div className="ml-auto flex gap-2">
                        <Button
                          type="button"
                          size="xs"
                          disabled={review.isPending}
                          onClick={() => review.mutate({ id: ct.id, approve: true })}
                          data-testid={`approve-course-type-${ct.id}`}
                        >
                          {t.roleModel.approve}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={review.isPending}
                          onClick={() => review.mutate({ id: ct.id, approve: false })}
                        >
                          {t.roleModel.reject}
                        </Button>
                      </div>
                    )}
                    {review.isError && <p className="basis-full text-xs text-destructive">{t.roleModel.approveError}</p>}
                  </div>
                )}
              </div>
            );
          })}
          {editingIndex >= 0 &&
            editor({
              "--o1": 2 * editingIndex + 1,
              // Bearbeiten öffnet unter der Reihe des Kurstyps, je nach Spaltenzahl.
              "--o2": 2 * Math.min(Math.floor(editingIndex / 2) * 2 + 1, n - 1) + 1,
              "--o3": 2 * Math.min(Math.floor(editingIndex / 3) * 3 + 2, n - 1) + 1,
            } as CSSProperties)}
        </div>
      ) : courseTypes && courseTypes.length > 0 ? (
        <NoSearchResults onReset={() => setSearch("")} />
      ) : (
        !draft && (
          <div className="flex flex-col items-center gap-2 p-8 text-center">
            <Tag className="size-5 text-muted-foreground" />
            <p className="font-medium">{T.empty}</p>
            <p className="max-w-md text-sm text-muted-foreground">{T.emptyHint}</p>
          </div>
        )
      )}
    </section>
  );
}
