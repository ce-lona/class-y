"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { Clock } from "lucide-react";
import { fieldClass, popupClass } from "@/components/ui/date-input";
import { cn } from "@/lib/utils";
import { t } from "@/i18n/de";

/*
 * Eigenes Uhrzeitfeld statt <input type="time">: Das native Feld zeigt in einem englischen
 * Browser „06:00 PM“. Dieses Feld ist immer 24 Stunden („18:00“).
 */

function toTime(h: number, m: number): string | null {
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * „18:00“, „18.00“, „8:05“, „1800“ → „HH:MM“. Mit `loose` (beim Verlassen des
 * Felds) zählt auch eine reine Stunde („18“ → „18:00“). Sonst null.
 */
export function parseTimeInput(text: string, loose = false): string | null {
  const s = text.trim();
  let m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(s);
  if (m) return toTime(Number(m[1]), Number(m[2]));
  m = /^(\d{2})(\d{2})$/.exec(s);
  if (m) return toTime(Number(m[1]), Number(m[2]));
  if (loose) {
    m = /^(\d{1,2})$/.exec(s);
    if (m) return toTime(Number(m[1]), 0);
  }
  return null;
}

const STEPS = Array.from({ length: 96 }, (_, i) => toTime(Math.floor(i / 4), (i % 4) * 15)!);

type TimeInputProps = Omit<
  React.ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "onChange"
> & {
  /** „HH:MM“ (Sekunden werden ignoriert) oder „“. */
  value: string;
  /** Liefert „HH:MM“ oder „“, solange die Eingabe leer/unvollständig ist. */
  onChange: (time: string) => void;
};

/** Uhrzeit im 24-Stunden-Format: tippen („18:00“, „1800“) oder aus der Liste (15-Minuten-Schritte) wählen. */
export function TimeInput({ value, onChange, className, onBlur, disabled, ...props }: TimeInputProps) {
  const normalized = value ? (parseTimeInput(value) ?? value) : "";
  const [text, setText] = React.useState(normalized);
  const [open, setOpen] = React.useState(false);
  const lastEmitted = React.useRef(normalized);

  React.useEffect(() => {
    if (normalized !== lastEmitted.current) {
      lastEmitted.current = normalized;
      setText(normalized);
    }
  }, [normalized]);

  function emit(time: string) {
    lastEmitted.current = time;
    if (time !== normalized) onChange(time);
  }

  // Beim Öffnen die gewählte (oder nächstliegende) Zeit fokussieren und in die Mitte scrollen.
  const listRef = React.useRef<HTMLDivElement>(null);
  function focusSelected(): HTMLElement | null {
    const list = listRef.current;
    if (!list) return null;
    const target = normalized || "08:00";
    const idx = Math.max(0, STEPS.findIndex((s) => s >= target));
    const el = list.children[idx] as HTMLElement | undefined;
    if (!el) return null;
    list.scrollTop = el.offsetTop - list.clientHeight / 2 + el.clientHeight / 2;
    el.focus({ preventScroll: true });
    return el;
  }

  return (
    <div className={cn("relative", className)}>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={t.dateInput.timePlaceholder}
        value={text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          emit(parseTimeInput(e.target.value) ?? "");
        }}
        onBlur={(e) => {
          const time = parseTimeInput(text, true);
          if (time) {
            setText(time);
            emit(time);
          }
          onBlur?.(e);
        }}
        className={cn(fieldClass, "py-1.5 pr-10 pl-3 tabular-nums placeholder:text-muted-foreground")}
        {...props}
      />
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          aria-label={t.dateInput.pickTime}
          disabled={disabled}
          className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-r-lg text-muted-foreground hover:text-foreground data-[popup-open]:text-foreground"
        >
          <Clock className="size-4" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6} align="end" className="isolate z-50">
            <Popover.Popup initialFocus={focusSelected} className={cn(popupClass, "w-32 p-1")}>
              <div ref={listRef} className="relative max-h-60 overflow-y-auto">
                {STEPS.map((step) => {
                  const active = step === normalized;
                  return (
                    <button
                      key={step}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setText(step);
                        emit(step);
                        setOpen(false);
                      }}
                      className={cn(
                        "block h-8 w-full rounded-md px-3 text-left text-sm tabular-nums transition-colors",
                        active ? "bg-primary font-semibold text-primary-foreground" : "hover:bg-muted",
                      )}
                    >
                      {step}
                    </button>
                  );
                })}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
