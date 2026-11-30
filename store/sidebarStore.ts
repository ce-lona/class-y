import { create } from "zustand";

const STORAGE_KEY = "class-y:sidebar-collapsed";
const SECTIONS_KEY = "class-y:sidebar-closed-sections";

function readStored(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function readClosedSections(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SECTIONS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

interface SidebarState {
  /** Von Hand eingeklappt (64 px). Unter 900 px ist die Sidebar immer eingeklappt. */
  collapsed: boolean;
  toggle: () => void;
  /** Zugeklappte Rollen-Abschnitte (Plattform, Firma, Trainer:in), pro Browser gemerkt. */
  closedSections: string[];
  toggleSection: (id: string) => void;
}

export const useSidebarStore = create<SidebarState>((set, get) => ({
  collapsed: readStored(),
  toggle: () => {
    const next = !get().collapsed;
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    set({ collapsed: next });
  },
  closedSections: readClosedSections(),
  toggleSection: (id) => {
    const current = get().closedSections;
    const next = current.includes(id) ? current.filter((s) => s !== id) : [...current, id];
    try {
      window.localStorage.setItem(SECTIONS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    set({ closedSections: next });
  },
}));
