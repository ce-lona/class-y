"use client";

import { Minus, Plus, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStudioColleagues } from "@/hooks/useCourseSessions";
import type { ParticipantsMode } from "@/lib/courseSettings";
import { t } from "@/i18n";

/** Teilnehmerzahl als Text (leer = keine Angabe) → Zahl oder null. */
export function parseParticipants(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 999 ? n : null;
}

/** Prüft die Eingabe gegen die Company-Einstellung. Gibt einen Fehlertext zurück oder null. */
export function participantsError(mode: ParticipantsMode, value: string): string | null {
  if (mode === "off") return null;
  if (value.trim() === "") return mode === "required" ? t.trainer.participantsRequired : null;
  return parseParticipants(value) === null ? t.trainer.participantsInvalid : null;
}

/** Feld „Teilnehmer:innen“ je nach Company-Einstellung (aus, optional, Pflicht). */
export function ParticipantsField({
  id,
  mode,
  value,
  onChange,
  inverted = false,
  labelIcon,
}: {
  /** Icon vor der Beschriftung (z. B. im Admin-Formular). */
  labelIcon?: React.ReactNode;
  id: string;
  mode: ParticipantsMode;
  value: string;
  onChange: (next: string) => void;
  /** Auf farbigem Hintergrund (z. B. „Nächster Kurs“-Karte). */
  inverted?: boolean;
}) {
  if (mode === "off") return null;
  const current = parseParticipants(value);

  function step(delta: number) {
    const next = Math.min(999, Math.max(0, (current ?? 0) + delta));
    onChange(String(next));
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className={inverted ? "text-primary-foreground" : undefined}>
        {labelIcon}
        {t.trainer.participantsLabel}
        {mode === "optional" && (
          <span className={inverted ? "font-normal text-primary-foreground/80" : "font-normal text-muted-foreground"}>
            {" "}
            ({t.trainer.optional})
          </span>
        )}
      </Label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={t.trainer.participantsLess}
          onClick={() => step(-1)}
          className="inline-flex size-10 items-center justify-center rounded-lg border border-border bg-card text-foreground"
        >
          <Minus className="size-4" />
        </button>
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={999}
          value={value}
          placeholder="–"
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-24 text-center text-base font-bold text-foreground"
        />
        <button
          type="button"
          aria-label={t.trainer.participantsMore}
          onClick={() => step(1)}
          className="inline-flex size-10 items-center justify-center rounded-lg border border-border bg-card text-foreground"
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

const NOBODY = "__nobody";

/** Optional: Kolleg:in, die den Kurs mitgegeben hat (Team Teach). */
export function TeamTeachField({
  id,
  companyId,
  studioId,
  selfId,
  value,
  onChange,
  hint,
}: {
  id: string;
  companyId: string;
  studioId: string;
  selfId: string | undefined;
  value: string;
  onChange: (next: string) => void;
  /** Ersetzt den Standard-Hinweis, z. B. wenn die Kolleg:in aus dem Kursplan vorgeschlagen ist. */
  hint?: string;
}) {
  const { data: colleagues } = useStudioColleagues(companyId, studioId);
  const options = (colleagues ?? []).filter((c) => c.trainer_id !== selfId);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="flex items-center gap-1.5">
        <Users className="size-3.5 text-primary" />
        <span>{t.trainer.teamTeachLabel}</span>
        <span className="font-normal text-muted-foreground">({t.trainer.optional})</span>
      </Label>
      <Select value={value || NOBODY} onValueChange={(v) => onChange(!v || v === NOBODY ? "" : v)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue>
            {(v: string) =>
              v === NOBODY ? t.trainer.teamTeachNobody : (options.find((o) => o.trainer_id === v)?.display_name ?? "")
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NOBODY}>{t.trainer.teamTeachNobody}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.trainer_id} value={o.trainer_id}>
              {o.display_name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value && <p className="text-xs text-muted-foreground">{hint ?? t.trainer.teamTeachHint}</p>}
    </div>
  );
}
