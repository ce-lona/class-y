"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Bottom-Sheet fürs Handy: von unten, Griff oben, Titel mit Schließen, scrollbarer Inhalt und
 * optionaler fester Fuß (z. B. Speichern). Ab md als schmales Modal in der Mitte.
 * `tall` füllt fast den ganzen Bildschirm (z. B. Kontaktformular).
 */
export function BottomSheet({
  open,
  onClose,
  title,
  headerExtra,
  children,
  footer,
  tall = false,
  centered = false,
  className,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Rechts neben dem Titel vor dem Schließen-Knopf (z. B. Stift zum Bearbeiten). */
  headerExtra?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  tall?: boolean;
  /** Immer als Modal in der Mitte (z. B. Datumsauswahl über einem Sheet). */
  centered?: boolean;
  className?: string;
  testId?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
      <div className="fixed inset-0 bg-neutral-950/30" aria-hidden="true" onClick={onClose} />
      <div
        className={cn(
          "fixed flex flex-col bg-card shadow-xl motion-safe:animate-in",
          centered
            ? "top-1/2 left-1/2 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl"
            : [
                "inset-x-0 bottom-0 rounded-t-[22px] motion-safe:slide-in-from-bottom-8",
                "md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-full md:max-w-md md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl",
              ],
          tall ? "h-[88dvh] md:h-[70dvh]" : "max-h-[88dvh]",
          className,
        )}
      >
        {!centered && <div className="mx-auto mt-2 mb-1 h-[5px] w-10 rounded-full bg-border md:hidden" aria-hidden="true" />}
        <div className="flex items-center justify-between gap-3 border-b border-border py-2.5 pr-3 pl-5">
          <h2 className="min-w-0 truncate font-heading text-lg font-bold">{title}</h2>
          <div className="flex shrink-0 items-center gap-1">
            {headerExtra}
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t.common.close}>
              <X className="size-4" />
            </Button>
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex gap-2 border-t border-border px-5 pt-3 pb-[max(env(safe-area-inset-bottom),16px)]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
