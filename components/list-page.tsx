"use client";

import {
  Children,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Popover } from "@base-ui/react/popover";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchInput, matchesSearch } from "@/components/list-toolbar";
import { TagDot } from "@/components/status-tag";
import {
  applyFilters,
  applyPreset,
  columnOptions,
  isFiltered,
  optionLabel,
  pillStates,
  type FilterColumn,
  type FilterPreset,
  type FilterState,
  type PillState,
} from "@/lib/listFilters";
import { fillTemplate } from "@/lib/format";
import { PILL_ACTIVE, PILL_ACTIVE_COUNT } from "@/lib/pillStyles";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/*
 * Einheitliches Listen-Schema (design/prototypes/listen-schema.html):
 *   1. Kopf: Titel + ein Satz links, Hauptaktion oder Zeitraum rechts (ListHeader)
 *   2. Gelbe Prüf-Card „Zu prüfen“, nur wenn etwas offen ist (ReviewCard, ReviewRow)
 *   3. Filterleiste: Filter-Icon, Shortcut-Pills mit Anzahl, Zusatzaktionen, Suche zuletzt (FilterBar),
 *      darunter Chips für aktive Spaltenfilter (ActiveFilterChips)
 *   4. Liste als weiße Card mit grauer Kopfzeile, Zahlen rechtsbündig, keine Gruppenzeilen (ListTable)
 * Alles steht in einem zentrierten Container, dessen Breite sich nach den Spalten der Seite richtet.
 */

const WIDTH = {
  1000: "max-w-[1000px]",
  1040: "max-w-[1040px]",
  1120: "max-w-[1120px]",
  1200: "max-w-[1200px]",
  /** Abrechnung › Freelancer (drei Spalten). */
  1600: "max-w-[1600px]",
} as const;

export type ListWidth = keyof typeof WIDTH;

export function ListPage({
  width,
  children,
  className,
}: {
  width: ListWidth;
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("mx-auto w-full min-w-0 space-y-5", WIDTH[width], className)}>{children}</div>;
}

export function ListHeader({
  title,
  subtitle,
  actions,
  titleExtra,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Rechts: Hauptaktion oder Zeitraumwahl. */
  actions?: ReactNode;
  /** Direkt neben dem Titel (z. B. eine Anzahl). */
  titleExtra?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
      <div className="min-w-64 flex-1 basis-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{title}</h1>
          {titleExtra}
        </div>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ---------------------------------------------------------- Lange Listen */

/** Lange Listen zeigen zuerst so viele Zeilen … */
export const COLLAPSED_ROWS = 10;
/** … außer es wären nur so wenige mehr: dann gleich alle (kein „1 weitere“). */
const COLLAPSE_SLACK = 2;

/**
 * Kürzt lange Listen auf die ersten {@link COLLAPSED_ROWS} Einträge (bei höchstens 12 stehen alle da).
 * `expanded` (z. B. aktive Suche oder ein Filter ≠ Alle) zeigt alle Treffer, ohne den Auf-/Zu-Zustand
 * zu ändern. Den Knopf darunter liefert {@link CollapseToggle}.
 */
export function useCollapsedList<T>(items: readonly T[], { expanded = false }: { expanded?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const collapsible = !expanded && items.length > COLLAPSED_ROWS + COLLAPSE_SLACK;
  return {
    visible: collapsible && !open ? items.slice(0, COLLAPSED_ROWS) : items,
    collapsible,
    open,
    total: items.length,
    toggle: () => setOpen((v) => !v),
  };
}

export type CollapsedList = Pick<ReturnType<typeof useCollapsedList>, "collapsible" | "open" | "total" | "toggle">;

/** Zeile unter einer gekürzten Liste: „Alle N anzeigen“ bzw. „Weniger anzeigen“. */
export function CollapseToggle({ list, testId = "collapse-toggle" }: { list: CollapsedList; testId?: string }) {
  if (!list.collapsible) return null;
  return (
    <div className="flex justify-center border-t border-border p-1">
      <ReviewButton onClick={list.toggle} aria-expanded={list.open} data-testid={testId}>
        {list.open ? <ChevronUp /> : <ChevronDown />}
        {list.open ? t.listSchema.showLess : fillTemplate(t.listSchema.showAll, { count: list.total })}
      </ReviewButton>
    </div>
  );
}

/* ---------------------------------------------------------------- Prüf-Card */

/** Text-Knopf in der Prüf-Card (Nebenaktion grau, Hauptaktion in Primärfarbe). */
export function ReviewButton({
  primary,
  className,
  ...props
}: ComponentProps<typeof Button> & { primary?: boolean }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        "h-7 px-2 text-[13.5px]",
        primary ? "text-primary hover:bg-accent hover:text-primary" : "text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** Gleicher Look für Links und mailto-Anker. */
export function reviewLinkClass(primary?: boolean) {
  return cn(
    "inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[13.5px] font-semibold whitespace-nowrap transition-colors [&_svg]:size-3.5",
    primary ? "text-primary hover:bg-accent" : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );
}

/**
 * Gelbe Karte „N … sind noch zu prüfen“: Kopf mit Grund und Sammelaktion, darunter höchstens
 * `preview` Zeilen, der Rest hinter „Alle N anzeigen“. Bei aktiver Suche stehen alle Treffer offen.
 * Wird nicht gerendert, wenn keine Zeilen da sind.
 */
export function ReviewCard({
  title,
  reason,
  actions,
  message,
  children,
  preview = 3,
  expanded: forceExpanded = false,
  testId,
  id,
}: {
  title: ReactNode;
  reason?: ReactNode;
  /** Sammelaktion rechts im Kopf. */
  actions?: ReactNode;
  /** Rückmeldung nach einer Aktion (steht im Kopf). */
  message?: ReactNode;
  /** ReviewRow-Elemente. */
  children: ReactNode;
  preview?: number;
  /** z. B. während einer Suche: alle Zeilen zeigen. */
  expanded?: boolean;
  testId?: string;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const rows = Children.toArray(children);
  if (rows.length === 0) return null;
  const showAll = open || forceExpanded;
  return (
    <section
      id={id}
      className="scroll-mt-4 overflow-hidden rounded-xl border border-warning/30 bg-card"
      data-testid={testId}
      aria-label={typeof title === "string" ? title : undefined}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-warning/30 bg-warning-bg px-4 py-2.5">
        <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden="true" />
        <h2 className="font-heading text-[15px] font-bold">{title}</h2>
        {reason && <span className="text-[13px] text-muted-foreground">{reason}</span>}
        {message && <span className="text-[13px] text-muted-foreground">· {message}</span>}
        {actions && <div className="ml-auto flex flex-wrap items-center gap-1">{actions}</div>}
      </div>
      {/* Ab md teilen sich alle Zeilen ein Raster (subgrid), damit Was/Wer/Hinweis untereinander stehen. */}
      <div className="-mb-px md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,0.8fr)_minmax(0,1.7fr)_auto] md:gap-x-3.5">
        {rows.map((row, i) => (
          <div key={i} className={cn(!showAll && i >= preview ? "hidden" : "md:contents")}>
            {row}
          </div>
        ))}
      </div>
      {rows.length > preview && !forceExpanded && (
        <div className="flex justify-center p-1">
          <ReviewButton onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? <ChevronUp /> : <ChevronDown />}
            {open ? t.listSchema.showLess : fillTemplate(t.listSchema.showAll, { count: rows.length })}
          </ReviewButton>
        </div>
      )}
    </section>
  );
}

/**
 * Zeile der Prüf-Card: Was · Wer · Hinweis · Aktionen rechts, 44px hoch. `onOpen` macht die ganze
 * Zeile klickbar (z. B. Personen-Panel); Knöpfe in `actions` lösen das nicht aus.
 */
export function ReviewRow({
  what,
  who,
  hint,
  actions,
  below,
  onOpen,
  testId,
  className,
}: {
  what: ReactNode;
  who?: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  /** Zusatzzeile unter der Zeile (z. B. Eingabefeld für einen Ablehnungsgrund). */
  below?: ReactNode;
  onOpen?: () => void;
  testId?: string;
  className?: string;
}) {
  const clickable = !!onOpen;
  return (
    <div
      data-testid={testId}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={
        clickable
          ? (e: KeyboardEvent<HTMLDivElement>) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpen();
              }
            }
          : undefined
      }
      className={cn(
        "border-b border-border/60 px-4 text-sm outline-none md:col-span-full md:grid md:grid-cols-subgrid",
        clickable && "cursor-pointer hover:bg-muted/40 focus-visible:bg-muted/40",
        className,
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1 py-2 md:col-span-full md:min-h-[43px] md:grid-cols-subgrid md:py-1">
        <div className="min-w-0 truncate">{what}</div>
        <div className="min-w-0 truncate max-md:order-3 max-md:col-span-2">{who}</div>
        <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap max-md:order-4 max-md:col-span-2">
          {hint}
        </div>
        <div
          className="flex shrink-0 items-center justify-end gap-0.5 max-md:order-2"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {actions}
        </div>
      </div>
      {below && (
        <div className="pb-2 md:col-span-full" onClick={(e) => e.stopPropagation()}>
          {below}
        </div>
      )}
    </div>
  );
}

/** Zweiter, grauer Teil hinter dem Was der Prüf-Zeile („ · Mo 23.11. 18:00 · Studio“). */
export function ReviewMeta({ children }: { children: ReactNode }) {
  return <span className="text-[13px] text-muted-foreground"> · {children}</span>;
}

/* ---------------------------------------------------------------- Filter */

export function useListFilters<R>({
  rows,
  columns,
  presets = [],
  initial,
}: {
  rows: readonly R[];
  columns: readonly FilterColumn<R>[];
  presets?: readonly FilterPreset[];
  initial?: FilterState | (() => FilterState);
}) {
  const [state, setState] = useState<FilterState>(initial ?? {});
  return {
    rows,
    columns,
    state,
    filtered: applyFilters(rows, columns, state),
    pills: pillStates(rows, columns, presets, state, t.listSchema.all),
    active: isFiltered(state),
    setColumn: (key: string, values: readonly string[]) => setState((s) => ({ ...s, [key]: values })),
    selectPill: (id: string | null) => setState((s) => applyPreset(presets, s, id)),
    clear: () => setState({}),
    options: (key: string) => columnOptions(rows, columns, key, state),
  };
}

export type ListFilters<R> = ReturnType<typeof useListFilters<R>>;

export function FunnelIcon({ className, filled }: { className?: string; filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinejoin="round"
      className={className}
    >
      <path d="M3 5h18l-7 8.5V19l-4 2v-7.5z" />
    </svg>
  );
}

/** Pill im Listen-Schema: kleiner (3px 10px, 13.5px), mit Punkt und Anzahl. */
export function FilterPill({
  pill,
  onClick,
}: {
  pill: Pick<PillState, "label" | "count" | "active" | "color">;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pill.active}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[13.5px] font-semibold whitespace-nowrap transition-colors",
        pill.active ? PILL_ACTIVE : "border-border bg-card text-foreground/80 hover:border-muted-foreground",
      )}
    >
      {pill.color && <TagDot color={pill.color} />}
      <span>{pill.label}</span>
      <span className={cn("font-semibold tabular-nums", pill.active ? PILL_ACTIVE_COUNT : "text-muted-foreground")}>
        {pill.count}
      </span>
    </button>
  );
}

/**
 * Filterleiste: Filter-Icon ganz links als Markierung, dann Pills, rechts Zusatzaktionen und
 * die Suche (immer zuletzt). `children` = Pills; mit `list` werden die Shortcut-Pills gezeichnet.
 */
export function FilterBar<R>({
  list,
  pillsLabel = t.listSchema.shortcutsLabel,
  children,
  extras,
  search,
  onSearch,
  searchPlaceholder,
}: {
  list?: ListFilters<R>;
  pillsLabel?: string;
  children?: ReactNode;
  extras?: ReactNode;
  search?: string;
  onSearch?: (value: string) => void;
  searchPlaceholder?: string;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <div role="group" aria-label={pillsLabel} className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex h-8 w-7 shrink-0 items-center justify-center text-muted-foreground" title={t.listSchema.filter}>
            <FunnelIcon className="size-[18px]" />
          </span>
          {list?.pills.map((p) => <FilterPill key={p.id ?? "all"} pill={p} onClick={() => list.selectPill(p.id)} />)}
          {children}
        </div>
        <span className="hidden flex-1 sm:block" />
        {extras && <div className="flex items-center gap-1.5">{extras}</div>}
        {onSearch && (
          <SearchInput
            value={search ?? ""}
            onChange={onSearch}
            placeholder={searchPlaceholder}
            className="max-sm:mt-1 sm:w-[270px]"
          />
        )}
      </div>
      {list && <ActiveFilterChips list={list} />}
    </div>
  );
}

/** Breite des Suchfelds in der einzeiligen Filterleiste: höchstens 240px, mindestens 180px. */
const COMPACT_SEARCH_MIN = 180;
/** Filter-Icon (16px) und die beiden Abstände (je 6px) neben Pills und Suchfeld. */
const COMPACT_BAR_CHROME = 16 + 6 + 6;

/**
 * Einzeilige Filterleiste für schmale Spalten (z. B. Abrechnung › Erstellt): Filter-Icon, Pills links,
 * Suchfeld rechts. Reicht die Breite des Containers (nicht des Fensters) nicht für Pills und ein
 * mindestens 180px breites Suchfeld, steht rechts nur die Lupe; sie öffnet das Suchfeld an Stelle
 * der Pills. `children` = Pills.
 */
export function CompactFilterBar({
  pillsLabel = t.listSchema.shortcutsLabel,
  children,
  search,
  onSearch,
  searchPlaceholder,
  pillsTestId,
  searchTestId,
  searchOpenTestId,
}: {
  pillsLabel?: string;
  children: ReactNode;
  search: string;
  onSearch: (value: string) => void;
  searchPlaceholder?: string;
  pillsTestId?: string;
  searchTestId?: string;
  searchOpenTestId?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const pillsRef = useRef<HTMLDivElement>(null);
  // Zuletzt gemessene Breite der Pills; bleibt erhalten, solange das Suchfeld sie verdeckt.
  const pillsWidth = useRef(0);
  const [fits, setFits] = useState(true);
  const [open, setOpen] = useState(false);

  const measure = useCallback(() => {
    const box = boxRef.current;
    if (!box) return;
    if (pillsRef.current) pillsWidth.current = pillsRef.current.scrollWidth;
    setFits(box.clientWidth >= pillsWidth.current + COMPACT_BAR_CHROME + COMPACT_SEARCH_MIN);
  }, []);

  // Nach jedem Rendern: Pills können sich geändert haben (Anzahl, aktive Pill).
  useLayoutEffect(measure);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [measure]);

  // Wird die Suche von außen geleert (z. B. beim Wechsel des Filters), schließt das Feld wieder,
  // außer man tippt gerade darin.
  useEffect(() => {
    if (!search && !boxRef.current?.contains(document.activeElement)) setOpen(false);
  }, [search]);

  function close() {
    onSearch("");
    setOpen(false);
  }

  const showField = !fits && (open || search !== "");

  return (
    <div ref={boxRef} className="flex min-h-8 items-center gap-1.5">
      {showField ? (
        <>
          <SearchInput
            small
            autoFocus={open}
            value={search}
            onChange={onSearch}
            onEscape={close}
            placeholder={searchPlaceholder}
            className="min-w-0 flex-1 sm:w-auto"
            testId={searchTestId}
          />
          <button
            type="button"
            title={t.listSchema.searchClose}
            aria-label={t.listSchema.searchClose}
            onClick={close}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </>
      ) : (
        <>
          <FunnelIcon className="size-4 shrink-0 text-muted-foreground" />
          <div
            ref={pillsRef}
            role="group"
            aria-label={pillsLabel}
            className={cn(
              "flex gap-1.5",
              fits ? "shrink-0" : "min-w-0 shrink overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            )}
            data-testid={pillsTestId}
          >
            {children}
          </div>
          {fits ? (
            <SearchInput
              small
              value={search}
              onChange={onSearch}
              onEscape={() => onSearch("")}
              placeholder={searchPlaceholder}
              className="ml-auto w-60 min-w-[180px] shrink sm:w-60"
              testId={searchTestId}
            />
          ) : (
            <button
              type="button"
              title={t.listSchema.searchOpen}
              aria-label={t.listSchema.searchOpen}
              onClick={() => setOpen(true)}
              data-testid={searchOpenTestId}
              className="ml-auto inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Search className="size-4" />
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Chips der aktiven Spaltenfilter mit × und „Alle Filter entfernen“. */
export function ActiveFilterChips<R>({ list }: { list: ListFilters<R> }) {
  const active = list.columns.filter((c) => (list.state[c.key] ?? []).length > 0);
  if (active.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={t.listSchema.activeFilters} data-testid="filter-chips">
      {active.map((c) => (
        <span
          key={c.key}
          className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-accent py-0.5 pr-1 pl-2.5 text-[13px] font-semibold text-accent-foreground"
        >
          <span className="truncate">
            {c.label}:{" "}
            <span className="font-medium text-foreground/80">
              {(list.state[c.key] ?? []).map((v) => optionLabel(c, v)).join(", ")}
            </span>
          </span>
          <button
            type="button"
            onClick={() => list.setColumn(c.key, [])}
            aria-label={fillTemplate(t.listSchema.removeFilter, { column: c.label })}
            title={fillTemplate(t.listSchema.removeFilter, { column: c.label })}
            className="grid size-5 place-items-center rounded hover:bg-primary/10"
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={list.clear}
        className="ml-1 text-[13px] text-muted-foreground hover:text-foreground hover:underline"
      >
        {t.listSchema.clearAll}
      </button>
    </div>
  );
}

/**
 * Filter-Symbol im Spaltenkopf: Popover mit Suche, Checkbox je vorkommendem Wert (mit Anzahl unter
 * den übrigen Filtern) und „Alle / Keine / Fertig“. Änderungen gelten sofort.
 */
export function ColumnFilter<R>({ list, column }: { list: ListFilters<R>; column: string }) {
  const col = list.columns.find((c) => c.key === column);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Lokale Auswahl, damit „Alle“ alles anhakt, ohne einen Filter zu setzen (wie im Prototyp).
  const [checked, setChecked] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  if (!col) return null;
  const current = list.state[column] ?? [];
  const activeFilter = current.length > 0;
  const options = list.options(column);
  const visible = options.filter((o) => matchesSearch(query, o.label));
  const label = fillTemplate(t.listSchema.filterColumn, { column: col.label });

  function toggle(value: string, on: boolean) {
    const next = on ? [...checked, value] : checked.filter((v) => v !== value);
    setChecked(next);
    list.setColumn(column, next);
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setChecked([...current]);
        else setQuery("");
      }}
    >
      <Popover.Trigger
        aria-label={label}
        title={label}
        data-testid={`column-filter-${column}`}
        className={cn(
          "inline-flex size-6 items-center justify-center rounded-[5px] align-middle transition-colors",
          activeFilter
            ? "bg-accent text-accent-foreground"
            : "text-muted-foreground/60 hover:bg-muted hover:text-foreground",
        )}
      >
        <FunnelIcon className="size-[13px]" filled={activeFilter} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="isolate z-50">
          <Popover.Popup
            initialFocus={inputRef}
            className="w-64 origin-(--transform-origin) rounded-[10px] bg-popover p-2 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95"
            data-testid={`column-filter-popup-${column}`}
          >
            <div className="mb-1.5 flex items-center gap-2 rounded-md border border-input px-2.5">
              <Search className="size-3.5 shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={fillTemplate(t.listSchema.searchColumn, { column: col.label })}
                aria-label={fillTemplate(t.listSchema.searchColumn, { column: col.label })}
                className="h-8 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <div className="max-h-64 overflow-y-auto">
              {visible.length === 0 ? (
                <p className="px-2 py-3 text-center text-muted-foreground">{t.listSchema.noOptions}</p>
              ) : (
                visible.map((o) => (
                  <label
                    key={o.value}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 hover:bg-muted"
                  >
                    <input
                      type="checkbox"
                      data-ro-allow
                      checked={checked.includes(o.value)}
                      onChange={(e) => toggle(o.value, e.target.checked)}
                      className="size-[15px] accent-primary"
                    />
                    {o.color && <TagDot color={o.color} />}
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{o.count}</span>
                  </label>
                ))
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-3 border-t border-border/60 px-1.5 pt-2 pb-0.5 text-[13px] font-semibold">
              <button
                type="button"
                className="text-foreground/80 hover:text-foreground"
                onClick={() => {
                  setChecked(options.map((o) => o.value));
                  list.setColumn(column, []);
                }}
              >
                {t.listSchema.selectAll}
              </button>
              <button
                type="button"
                className="text-foreground/80 hover:text-foreground"
                onClick={() => {
                  setChecked([]);
                  list.setColumn(column, []);
                }}
              >
                {t.listSchema.selectNone}
              </button>
              <button type="button" className="ml-auto text-primary hover:underline" onClick={() => setOpen(false)}>
                {t.listSchema.done}
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* ---------------------------------------------------------------- Liste */

/** Weiße Card mit Tabelle; auf schmalen Bildschirmen horizontal scrollbar. */
export function ListTable({
  children,
  minWidth = 640,
  testId,
  className,
  layout = "fixed",
}: {
  children: ReactNode;
  /** Mindestbreite der Tabelle in px, darunter scrollt die Card. */
  minWidth?: number;
  testId?: string;
  className?: string;
  /**
   * „fixed“: Breiten aus der colgroup. „auto“: jede Spalte so breit wie ihr Inhalt; eine Spalte
   * mit `ListCell fill` bekommt den Rest und kürzt ihren Text.
   */
  layout?: "fixed" | "auto";
}) {
  return (
    <div className={cn("relative overflow-x-auto rounded-xl border border-border bg-card", className)} data-testid={testId}>
      <table
        className={cn("w-full border-collapse text-sm", layout === "fixed" ? "table-fixed" : "table-auto")}
        style={{ minWidth }}
      >
        {children}
      </table>
    </div>
  );
}

/** Kopfzelle: graue Kleinschrift, optional mit Spaltenfilter. */
export function ListTh({
  children,
  align = "left",
  filter,
  className,
  srOnly,
}: {
  children?: ReactNode;
  align?: "left" | "right";
  filter?: ReactNode;
  className?: string;
  srOnly?: boolean;
}) {
  return (
    <th
      className={cn(
        "h-11 border-b border-border px-4 text-[13px] font-semibold whitespace-nowrap text-muted-foreground",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
    >
      {srOnly ? (
        <span className="sr-only">{children}</span>
      ) : (
        <span className={cn("inline-flex items-center gap-1", align === "right" && "flex-row-reverse")}>
          <span>{children}</span>
          {filter}
        </span>
      )}
    </th>
  );
}

/** Listenzeile, immer 53px hoch. */
export function ListRow({
  children,
  onOpen,
  className,
  testId,
  selected,
  muted,
}: {
  children: ReactNode;
  onOpen?: () => void;
  className?: string;
  testId?: string;
  selected?: boolean;
  muted?: boolean;
}) {
  return (
    <tr
      data-testid={testId}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={
        onOpen
          ? (e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpen();
              }
            }
          : undefined
      }
      className={cn(
        "h-[53px] border-b border-border/60 outline-none last:border-b-0",
        onOpen && "cursor-pointer hover:bg-muted/40 focus-visible:bg-muted/40",
        selected && "bg-accent/70",
        muted && "text-muted-foreground",
        className,
      )}
    >
      {children}
    </tr>
  );
}

export function ListCell({
  children,
  align = "left",
  className,
  title,
  stop,
  fill,
}: {
  children?: ReactNode;
  align?: "left" | "right";
  className?: string;
  title?: string;
  /** Klicks in der Zelle öffnen die Zeile nicht (Knöpfe, Checkboxen). */
  stop?: boolean;
  /** Nur bei `ListTable layout="auto"`: Zelle nimmt den Restplatz, Inhalt wird gekürzt statt die Spalte zu verbreitern. */
  fill?: boolean;
}) {
  return (
    <td
      title={title}
      onClick={stop ? (e) => e.stopPropagation() : undefined}
      className={cn(
        "overflow-hidden px-4 py-0 align-middle text-ellipsis whitespace-nowrap",
        fill && "w-full max-w-0",
        align === "right" && "text-right tabular-nums",
        className,
      )}
    >
      {children}
    </td>
  );
}

/** Leerzustand in der Card: „Keine Einträge für diese Filter · Filter zurücksetzen“. */
export function ListEmptyRow({
  colSpan,
  onReset,
  children,
}: {
  colSpan: number;
  /** Ohne Reset (z. B. ohne Filter) nur der Text aus `children`. */
  onReset?: () => void;
  children?: ReactNode;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-8 text-center text-sm text-muted-foreground" data-empty>
        {children ?? t.listSchema.emptyFiltered}
        {onReset && (
          <>
            {" · "}
            <button type="button" onClick={onReset} className="font-semibold text-primary hover:underline">
              {t.listSchema.resetFilters}
            </button>
          </>
        )}
      </td>
    </tr>
  );
}

/** Runder Avatar mit Initialen in Listen (30px) und Prüf-Zeilen (24px). */
export function ListAvatar({
  initials,
  small,
  className,
}: {
  initials: string;
  small?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full bg-muted font-heading font-extrabold text-foreground/80",
        small ? "size-6 text-[10px]" : "size-[30px] text-[11px]",
        className,
      )}
    >
      {initials}
    </span>
  );
}
