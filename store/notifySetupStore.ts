import { create } from "zustand";

/** Einrichtungsassistent Benachrichtigungen: aus dem Profil oder einmalig nach dem Login. */
interface NotifySetupState {
  open: boolean;
  /** true = direkt bei den Schritten beginnen (aus dem Profil), sonst mit dem Startbildschirm. */
  direct: boolean;
  start: (direct?: boolean) => void;
  close: () => void;
}

export const useNotifySetupStore = create<NotifySetupState>((set) => ({
  open: false,
  direct: false,
  start: (direct = false) => set({ open: true, direct }),
  close: () => set({ open: false, direct: false }),
}));
