"use client";

import { forwardRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Seitenkopf, der beim Scrollen oben stehen bleibt (Titel, Filter, Suche). Gedacht für Seiten, auf
 * die Links mit Sprung zu einem Abschnitt führen, damit man sieht, wo man ist. Gleicht das Padding
 * des Admin-Layouts (px-4/sm:px-8, py-6) aus, damit der Hintergrund bis an die Ränder reicht.
 */
export const StickyPageHeader = forwardRef<HTMLDivElement, { children: ReactNode; className?: string }>(
  function StickyPageHeader({ children, className }, ref) {
    return (
      <div
        ref={ref}
        className={cn(
          "sticky top-0 z-20 -mx-4 -mt-6 space-y-4 border-b border-transparent bg-background px-4 pt-6 pb-3 sm:-mx-8 sm:px-8",
          className,
        )}
      >
        {children}
      </div>
    );
  },
);
