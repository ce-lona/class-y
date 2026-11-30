"use client";

import { useMemo, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { matchesSearch } from "@/components/list-toolbar";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { PILL_ACTIVE } from "@/lib/pillStyles";

export interface TrainerOption {
  id: string;
  name: string;
  email?: string | null;
  /** Zusatz rechts, z. B. Anzahl überfälliger Kurse. */
  hint?: string | null;
}

/**
 * Trainer:in-Filter als Dropdown mit Suche. `value` = Trainer-ID oder null (alle).
 * Tastatur: Tippen filtert, Pfeiltasten wählen, Enter übernimmt, Escape schließt.
 */
export interface FilterComboboxLabels {
  label: string;
  all: string;
  search: string;
  empty: string;
  clear: string;
}

export function TrainerFilterCombobox({
  options,
  value,
  onChange,
  className,
  labels,
  testId = "trainer-filter",
}: {
  options: TrainerOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  className?: string;
  /** Andere Texte, z. B. für den Personen-Filter im Verlauf. */
  labels?: FilterComboboxLabels;
  testId?: string;
}) {
  const L: FilterComboboxLabels = labels ?? {
    label: t.courses.trainerFilterLabel,
    all: t.courses.trainerFilterAll,
    search: t.courses.trainerFilterSearch,
    empty: t.courses.trainerFilterEmpty,
    clear: t.courses.trainerFilterClear,
  };
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.id === value) ?? null;
  const filtered = useMemo(
    () => options.filter((o) => matchesSearch(query, o.name, o.email)),
    [options, query]
  );

  function pick(id: string | null) {
    onChange(id);
    setOpen(false);
    setQuery("");
    setActive(0);
  }

  return (
    <div className={cn("inline-flex items-center", className)}>
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <Popover.Trigger
          data-testid={testId}
          aria-label={L.label}
          className={cn(
            "inline-flex h-8 max-w-64 items-center gap-1.5 rounded-full border px-3 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
            selected
              ? PILL_ACTIVE
              : "border-border bg-card text-foreground/80 hover:border-muted-foreground"
          )}
        >
          <span className="truncate">{selected ? selected.name : L.all}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-70" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6} align="start" className="isolate z-50">
            <Popover.Popup
              initialFocus={inputRef}
              className="w-72 origin-(--transform-origin) rounded-lg bg-popover p-2 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95"
            >
              <div className="flex items-center gap-2 rounded-md border border-input px-2.5">
                <Search className="size-4 shrink-0 text-muted-foreground" />
                <input
                  ref={inputRef}
                  id={`${testId}-search`}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActive((i) => Math.min(i + 1, filtered.length - 1));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActive((i) => Math.max(i - 1, 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      if (filtered[active]) pick(filtered[active].id);
                    }
                  }}
                  placeholder={L.search}
                  aria-label={L.search}
                  className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
              </div>
              <ul role="listbox" aria-label={L.label} className="mt-1.5 max-h-72 overflow-y-auto">
                {!query && (
                  <li>
                    <button
                      type="button"
                      role="option"
                      aria-selected={value === null}
                      onClick={() => pick(null)}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted"
                    >
                      <Check className={cn("size-4", value === null ? "opacity-100" : "opacity-0")} />
                      {L.all}
                    </button>
                  </li>
                )}
                {filtered.map((o, i) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={o.id === value}
                      onClick={() => pick(o.id)}
                      onMouseEnter={() => setActive(i)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm",
                        i === active && query ? "bg-muted" : "hover:bg-muted"
                      )}
                    >
                      <Check className={cn("size-4 shrink-0", o.id === value ? "opacity-100" : "opacity-0")} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{o.name}</span>
                        {o.email && o.email !== o.name && (
                          <span className="block truncate text-xs text-muted-foreground">{o.email}</span>
                        )}
                      </span>
                      {o.hint && <span className="shrink-0 text-xs font-bold text-warning tabular-nums">{o.hint}</span>}
                    </button>
                  </li>
                ))}
                {filtered.length === 0 && (
                  <li className="px-2.5 py-3 text-center text-sm text-muted-foreground">
                    {L.empty}
                  </li>
                )}
              </ul>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {selected && (
        <button
          type="button"
          onClick={() => pick(null)}
          aria-label={L.clear}
          className="ml-1 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
