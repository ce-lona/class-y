"use client";

import { useEffect } from "react";

/**
 * Warnt vor dem Verlassen mit ungespeicherten Änderungen, solange `active` gilt: Tab schließen/neu
 * laden (beforeunload, Browser-Text), Klicks auf interne Links und Klicks auf geschützte
 * Navigations-Buttons (`data-unsaved-guard`, z. B. Einstellungs-Tabs).
 * Der App Router hat keine Navigations-Events; Klicks fangen wir deshalb in der Capture-Phase ab.
 */
export function useUnsavedChangesWarning(active: boolean, message: string) {
  useEffect(() => {
    if (!active) return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target as Element | null;
      const guarded = target?.closest?.("[data-unsaved-guard]");
      if (guarded) {
        if (!window.confirm(message)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      const link = target?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Sprung-Anker auf derselben Seite verlassen nichts.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [active, message]);
}
