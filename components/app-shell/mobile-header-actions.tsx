"use client";

import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Platzhalter rechts in der mobilen Kopfzeile (von der App-Shell per Ref gesetzt). */
export const MobileHeaderActionsContext = createContext<HTMLElement | null>(null);

/**
 * Seitenspezifische Icon-Buttons rechts in der mobilen Kopfzeile (z. B. Liste | Kalender,
 * Monats-Export). Ohne mobile Kopfzeile (Desktop-Rollen) rendert nichts.
 */
export function MobileHeaderActions({ children }: { children: ReactNode }) {
  const target = useContext(MobileHeaderActionsContext);
  return target ? createPortal(children, target) : null;
}

/** Ob die mobile Kopfzeile mit Seitentitel da ist (dann entfällt die H1 der Seite auf dem Handy). */
export function useHasMobileHeader(): boolean {
  return useContext(MobileHeaderActionsContext) !== null;
}
