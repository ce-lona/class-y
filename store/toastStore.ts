import { create } from "zustand";

/** Hinweis unten rechts (Handy: oben unter der Kopfzeile). */
export interface Toast {
  id: string;
  title: string;
  body?: string;
  /** Klick auf den Hinweis öffnet diese Seite. */
  href?: string;
  action?: { label: string; onClick: () => void };
}

interface ToastState {
  toasts: Toast[];
  push: (toast: Omit<Toast, "id"> & { id?: string }) => void;
  dismiss: (id: string) => void;
}

/** Höchstens drei gleichzeitig, der älteste fällt zuerst heraus. */
export const MAX_TOASTS = 3;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (toast) =>
    set((s) => {
      const id = toast.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const rest = s.toasts.filter((x) => x.id !== id);
      return { toasts: [...rest, { ...toast, id }].slice(-MAX_TOASTS) };
    }),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));
