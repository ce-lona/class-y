"use client";

import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useUnsavedChangesWarning } from "@/hooks/useUnsavedChangesWarning";
import {
  counterRestarts,
  followWithoutCounter,
  numberTemplateProblem,
  type NumberTemplateProblem,
  type NumberTemplateRole,
} from "@/lib/numberTemplates";
import { fillTemplate as fill } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.billingSettings;

export type PlaceholderKey = keyof typeof T.placeholders;

const TOKENS: Record<PlaceholderKey, string> = {
  YYYY: "{YYYY}",
  YY: "{YY}",
  MM: "{MM}",
  FK: "{FK}",
  NR4: "{NR:4}",
  ABRNR: "{ABRNR}",
  NUMMER: "{NUMMER}",
  N: "{N}",
  N2: "{N:2}",
  V: "{V}",
};

export interface NumberTemplateField {
  key: string;
  label: string;
  role: NumberTemplateRole;
  /** Beispiel aus den aktuellen Entwürfen (alle Felder). */
  example: (drafts: Record<string, string>) => string;
  /** Zusätzliche Prüfung über mehrere Felder (z. B. gleich wie Storno). */
  extraProblem?: (drafts: Record<string, string>) => NumberTemplateProblem | null;
}

/**
 * Kompakte Nummernkreis-Felder: Platzhalter als Klick-Chips, je Belegart ein Textfeld,
 * darunter ein Beispiel aus dem aktuellen Input oder der Fehler in Rot.
 */
export function NumberTemplateEditor({
  placeholders,
  fields,
  values,
  canEdit,
  readOnlyReason,
  saving,
  onSave,
  before,
  after,
  testId,
}: {
  placeholders: PlaceholderKey[];
  fields: NumberTemplateField[];
  values: Record<string, string>;
  canEdit: boolean;
  readOnlyReason?: string;
  saving: boolean;
  onSave: (drafts: Record<string, string>) => Promise<void>;
  before?: ReactNode;
  after?: ReactNode;
  testId?: string;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>(values);
  const [synced, setSynced] = useState(values);
  const [message, setMessage] = useState<string | null>(null);
  const active = useRef<string>(fields[0]?.key ?? "");
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  if (JSON.stringify(synced) !== JSON.stringify(values)) {
    setSynced(values);
    setDrafts(values);
  }

  const dirty = fields.some((f) => (drafts[f.key] ?? "") !== (values[f.key] ?? ""));
  useUnsavedChangesWarning(dirty, T.numbersUnsaved);

  const problems = Object.fromEntries(
    fields.map((f) => [f.key, numberTemplateProblem(drafts[f.key] ?? "", f.role) ?? f.extraProblem?.(drafts) ?? null]),
  ) as Record<string, NumberTemplateProblem | null>;
  const hasErrors = Object.values(problems).some(Boolean);
  const reason = !canEdit ? (readOnlyReason ?? T.readOnly) : !dirty ? T.numbersNoChanges : hasErrors ? T.numbersFixFirst : null;

  function insert(token: string) {
    const key = active.current;
    const el = inputs.current[key];
    if (!el || !canEdit) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const next = el.value.slice(0, start) + token + el.value.slice(end);
    setDrafts((d) => ({ ...d, [key]: next }));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  async function save() {
    setMessage(null);
    try {
      await onSave(Object.fromEntries(fields.map((f) => [f.key, (drafts[f.key] ?? "").trim()])));
      setMessage(T.saved);
    } catch {
      setMessage(T.saveError);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card" data-testid={testId}>
      <div className="px-4 py-2.5 text-xs leading-relaxed text-muted-foreground">
        {T.numbersIntro}{" "}
        {placeholders.map((p) => (
          <button
            key={p}
            type="button"
            disabled={!canEdit}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insert(TOKENS[p])}
            className="my-0.5 mr-1 inline-flex cursor-pointer items-center gap-1 rounded-full bg-muted px-2 py-0.5 disabled:cursor-default"
          >
            <b className="font-mono text-[11.5px] text-primary">{TOKENS[p]}</b>
            <span>{T.placeholders[p]}</span>
          </button>
        ))}
      </div>
      {before}
      {fields.map((f) => {
        const value = drafts[f.key] ?? "";
        const problem = problems[f.key];
        const restart = f.role === "base" ? counterRestarts(value) : null;
        const warn = !problem && f.role === "follow" && followWithoutCounter(value);
        return (
          <div
            key={f.key}
            className="grid grid-cols-1 gap-1 border-t border-border px-4 py-2 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-3"
          >
            <label htmlFor={`numtpl-${f.key}`} className="pt-1 text-sm font-semibold">
              {f.label}
            </label>
            <div className="min-w-0">
              <input
                id={`numtpl-${f.key}`}
                ref={(el) => {
                  inputs.current[f.key] = el;
                }}
                value={value}
                disabled={!canEdit}
                spellCheck={false}
                maxLength={60}
                aria-invalid={!!problem}
                onFocus={() => (active.current = f.key)}
                onChange={(e) => setDrafts((d) => ({ ...d, [f.key]: e.target.value }))}
                className={cn(
                  "h-8 w-full rounded-lg border border-input bg-card px-2 font-mono text-[13px] outline-none focus:border-ring focus:ring-3 focus:ring-ring/50 disabled:text-muted-foreground",
                  problem && "border-destructive",
                )}
              />
              <p className="mt-0.5 text-xs text-muted-foreground" data-testid={`numtpl-${f.key}-hint`}>
                {problem ? (
                  <span className="text-destructive">{T.numberProblems[problem]}</span>
                ) : (
                  <>
                    <span className="font-mono font-semibold text-foreground">{f.example(drafts)}</span>
                    {restart && <> · {restart === "month" ? T.numbersRestartMonth : T.numbersRestartYear}</>}
                    {warn && <span className="block text-warning">{T.numbersFollowNoCounter}</span>}
                  </>
                )}
              </p>
            </div>
          </div>
        );
      })}
      {after}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2.5">
        <span className="mr-auto text-xs text-muted-foreground">{message ?? (dirty ? T.numbersUnsaved : "")}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!dirty || !canEdit}
          disabledReason={!canEdit ? (readOnlyReason ?? T.readOnly) : T.numbersNoChanges}
          onClick={() => {
            setDrafts(values);
            setMessage(null);
          }}
        >
          {T.numbersDiscard}
        </Button>
        <Button type="button" size="sm" disabled={!!reason || saving} disabledReason={reason} onClick={() => void save()}>
          {T.numbersSave}
        </Button>
      </div>
    </div>
  );
}

/** „z. B. X“ bzw. „z. B. X, beim 2. Mal Y“. */
export function exampleText(first: string, second?: string): string {
  return second ? fill(T.numbersExampleTwice, { first, second }) : fill(T.numbersExample, { example: first });
}
