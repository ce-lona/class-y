/**
 * Spaltenfilter mit Mehrfachauswahl und Shortcut-Pills für Listenseiten (Listen-Schema, siehe
 * design/prototypes/listen-schema.html). Reine Logik ohne React; der Zustand ist je Spalte die Liste
 * der gewählten Werte (leer = kein Filter). Die Daten liegen schon im Client, gefiltert wird hier.
 *
 * - Eine Zeile passt, wenn sie in jeder Spalte mit Auswahl mindestens einen gewählten Wert hat
 *   (eine Zeile kann mehrere Werte haben, z. B. mehrere Rollen).
 * - Pills sind Shortcuts: sie setzen eine Kombination von Spaltenfiltern auf einmal. „Alle“ leert
 *   die Spalten, die eine Pill berührt. Eine Pill ist aktiv, wenn der Zustand genau passt; ihre Zahl
 *   berücksichtigt die übrigen Filter.
 */

export type TagColor = "sage" | "petrol" | "sky" | "lavender" | "rose" | "sand" | "coral" | "gray";

export type FilterState = Record<string, readonly string[]>;

export interface FilterOption {
  value: string;
  label: string;
  color?: TagColor;
}

export interface FilterColumn<R> {
  key: string;
  label: string;
  /** Werte der Zeile in dieser Spalte (mehrere möglich). */
  values: (row: R) => readonly string[];
  /** Feste Reihenfolge, Beschriftung und Farbe; ohne Angabe: Wert = Beschriftung, sortiert. */
  options?: readonly FilterOption[];
}

export interface FilterPreset {
  id: string;
  label: string;
  color?: TagColor;
  set: FilterState;
  /** Pill nur zeigen, wenn sie Treffer hat (z. B. seltene Status). */
  hideEmpty?: boolean;
}

export interface OptionWithCount extends FilterOption {
  count: number;
  selected: boolean;
}

const selected = (state: FilterState, key: string) => state[key] ?? [];

export function rowPasses<R>(row: R, columns: readonly FilterColumn<R>[], state: FilterState, skip?: string): boolean {
  return columns.every((c) => {
    if (c.key === skip) return true;
    const want = selected(state, c.key);
    if (want.length === 0) return true;
    return c.values(row).some((v) => want.includes(v));
  });
}

export function applyFilters<R>(rows: readonly R[], columns: readonly FilterColumn<R>[], state: FilterState): R[] {
  return rows.filter((r) => rowPasses(r, columns, state));
}

export function isFiltered(state: FilterState): boolean {
  return Object.values(state).some((v) => v.length > 0);
}

/** Spalten, die mindestens eine Pill setzt. */
export function presetColumns(presets: readonly FilterPreset[]): string[] {
  return [...new Set(presets.flatMap((p) => Object.keys(p.set)))];
}

/** Zustand nach Klick auf eine Pill (`null` = „Alle“): nur die Pill-Spalten werden ersetzt. */
export function applyPreset(presets: readonly FilterPreset[], state: FilterState, id: string | null): FilterState {
  const preset = id ? presets.find((p) => p.id === id) : undefined;
  const next: Record<string, readonly string[]> = { ...state };
  for (const key of presetColumns(presets)) next[key] = preset?.set[key] ?? [];
  return next;
}

function sameValues(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((v) => b.includes(v));
}

export interface PillState {
  id: string | null;
  label: string;
  color?: TagColor;
  count: number;
  active: boolean;
}

/** „Alle“ plus eine Pill je Preset, mit Anzahl unter den übrigen Filtern. */
export function pillStates<R>(
  rows: readonly R[],
  columns: readonly FilterColumn<R>[],
  presets: readonly FilterPreset[],
  state: FilterState,
  allLabel: string,
): PillState[] {
  const pcols = presetColumns(presets);
  const others = columns.filter((c) => !pcols.includes(c.key));
  const base = rows.filter((r) => rowPasses(r, others, state));
  const hit = (r: R, set: FilterState) =>
    Object.entries(set).every(([key, want]) => {
      const col = columns.find((c) => c.key === key);
      return !col || want.length === 0 || col.values(r).some((v) => want.includes(v));
    });
  const all: PillState = {
    id: null,
    label: allLabel,
    count: base.length,
    active: pcols.every((k) => selected(state, k).length === 0),
  };
  const pills: PillState[] = [];
  for (const p of presets) {
    const pill: PillState = {
      id: p.id,
      label: p.label,
      color: p.color,
      count: base.filter((r) => hit(r, p.set)).length,
      active: pcols.every((k) => sameValues(selected(state, k), p.set[k] ?? [])),
    };
    if (!p.hideEmpty || pill.count > 0 || pill.active) pills.push(pill);
  }
  return [all, ...pills];
}

/** Werte einer Spalte für das Filter-Popover: nur vorkommende, Anzahl unter den übrigen Filtern. */
export function columnOptions<R>(
  rows: readonly R[],
  columns: readonly FilterColumn<R>[],
  key: string,
  state: FilterState,
): OptionWithCount[] {
  const col = columns.find((c) => c.key === key);
  if (!col) return [];
  const present = new Set(rows.flatMap((r) => col.values(r)));
  const want = selected(state, key);
  // Gewählte Werte bleiben sichtbar, auch wenn sie gerade nicht vorkommen.
  for (const v of want) present.add(v);
  const base = rows.filter((r) => rowPasses(r, columns, state, key));
  const count = (v: string) => base.filter((r) => col.values(r).includes(v)).length;
  const opts: FilterOption[] = col.options
    ? col.options.filter((o) => present.has(o.value))
    : [...present]
        .sort((a, b) => a.localeCompare(b, "de", { numeric: true, sensitivity: "base" }))
        .map((v) => ({ value: v, label: v }));
  return opts.map((o) => ({ ...o, count: count(o.value), selected: want.includes(o.value) }));
}

/** Beschriftung eines Werts (für Chips). */
export function optionLabel<R>(column: FilterColumn<R>, value: string): string {
  return column.options?.find((o) => o.value === value)?.label ?? value;
}
