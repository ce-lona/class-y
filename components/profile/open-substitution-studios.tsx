"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ChoicePills } from "@/components/choice-pills";
import { useTrainerStudios } from "@/hooks/useCourseSessions";
import { useOpenSubstitutionPrefs, useSetOpenSubstitutionStudios } from "@/hooks/useSubstitutions";
import { useViewedPerson } from "@/hooks/useViewAs";
import { fillTemplate } from "@/lib/format";
import { t } from "@/i18n";

const P = t.profileCards;

/**
 * Profil › Benachrichtigungen: aus welchen Studios offene Vertretungen erscheinen. Ohne Auswahl
 * alle; die übrigen werden in „Meine Kurse“ automatisch ausgeblendet (dort „ausgeblendete zeigen“).
 * Gruppiert nach Firma; erscheint erst ab zwei Studios.
 */
export function OpenSubstitutionStudiosRow() {
  const { data: studios } = useTrainerStudios();
  const { data: prefs } = useOpenSubstitutionPrefs();
  const save = useSetOpenSubstitutionStudios();
  const viewed = useViewedPerson();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"all" | "some">("all");
  const [picked, setPicked] = useState<string[]>([]);

  const list = studios ?? [];
  if (list.length < 2) return null;
  const chosen = (prefs?.studioIds ?? []).filter((id) => list.some((s) => s.studio_id === id));
  const summary =
    chosen.length === 0 || chosen.length === list.length
      ? P.openSubsAll
      : fillTemplate(P.openSubsSome, { count: chosen.length, total: list.length });
  const companies = Array.from(new Map(list.map((s) => [s.company_id, s.company_name])).entries());

  function start() {
    setMode(chosen.length > 0 && chosen.length < list.length ? "some" : "all");
    setPicked(chosen.length > 0 ? chosen : list.map((s) => s.studio_id));
    setOpen(true);
  }

  async function onSave() {
    const ids = mode === "all" || picked.length === list.length ? [] : picked;
    try {
      await save.mutateAsync(ids);
      setOpen(false);
    } catch (e) {
      console.error(e);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={Boolean(viewed)}
        className="flex w-full items-center gap-3 px-4 py-2.5 text-left disabled:opacity-60"
        data-testid="open-subs-studios-row"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{P.openSubsTitle}</span>
          <span className="block truncate text-xs text-muted-foreground">{summary}</span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={P.openSubsTitle}
        testId="open-subs-studios-sheet"
        footer={
          <Button
            type="button"
            className="flex-1"
            disabled={save.isPending || (mode === "some" && picked.length === 0)}
            disabledReason={mode === "some" && picked.length === 0 ? P.openSubsPickOne : null}
            onClick={onSave}
          >
            {t.common.save}
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">{P.openSubsHint}</p>
        <ChoicePills
          label={P.openSubsTitle}
          value={mode}
          onChange={setMode}
          stretch
          options={[
            { value: "all", label: P.openSubsAllStudios },
            { value: "some", label: P.openSubsOnlyPicked },
          ]}
        />
        {mode === "some" &&
          companies.map(([companyId, companyName]) => (
            <fieldset key={companyId} className="space-y-1">
              {companies.length > 1 && (
                <legend className="mb-1 text-xs font-bold tracking-wide text-muted-foreground uppercase">{companyName}</legend>
              )}
              <div className="divide-y divide-border rounded-xl border border-border">
                {list
                  .filter((s) => s.company_id === companyId)
                  .map((s) => (
                    <label key={s.studio_id} className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 text-sm font-semibold">
                      <span className="min-w-0 flex-1 truncate">{s.studio_name}</span>
                      <input
                        type="checkbox"
                        className="size-[18px] accent-primary"
                        checked={picked.includes(s.studio_id)}
                        onChange={(e) =>
                          setPicked((p) => (e.target.checked ? [...p, s.studio_id] : p.filter((id) => id !== s.studio_id)))
                        }
                      />
                    </label>
                  ))}
              </div>
            </fieldset>
          ))}
        {save.isError && <p className="text-sm text-destructive">{t.common.error}</p>}
      </BottomSheet>
    </>
  );
}
