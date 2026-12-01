"use client";

import { useEffect } from "react";
import { TOUCH_MS, useDisabledHint } from "@/components/ui/disabled-hint";
import { t } from "@/i18n";

/** Muss zu den Button-Regeln für main[data-readonly] in app/globals.css passen. */
const BLOCKED =
  '[data-slot="button"]:is([data-variant="default"], [data-variant="destructive"]):not([data-ro-allow]), [data-ro-block], form button[type="submit"]:not([data-ro-allow])';

/**
 * „Als Firmen-Admin ansehen“ / „Als Person ansehen“: gesperrte Aktions-Buttons zeigen beim Überfahren, Fokus oder Antippen,
 * warum sie nicht gehen, und der Klick wird abgefangen.
 */
export function ReadOnlyHint({ message = t.viewAs.blocked }: { message?: string }) {
  const { bubble, open, close } = useDisabledHint(message);

  useEffect(() => {
    const main = document.querySelector<HTMLElement>("main[data-readonly]");
    if (!main) return;
    const blocked = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>(BLOCKED) ?? null;

    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = blocked(e);
      if (el) open(el);
    };
    const onOut = (e: PointerEvent) => {
      const el = blocked(e);
      if (el && !el.contains(e.relatedTarget as Node | null)) close();
    };
    const onFocus = (e: FocusEvent) => {
      const el = blocked(e);
      if (el && el.matches(":focus-visible")) open(el);
    };
    const onClick = (e: MouseEvent) => {
      const el = blocked(e);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      open(el, TOUCH_MS);
    };

    main.addEventListener("pointerover", onOver);
    main.addEventListener("pointerout", onOut);
    main.addEventListener("focusin", onFocus);
    main.addEventListener("focusout", close);
    main.addEventListener("click", onClick, true);
    return () => {
      main.removeEventListener("pointerover", onOver);
      main.removeEventListener("pointerout", onOut);
      main.removeEventListener("focusin", onFocus);
      main.removeEventListener("focusout", close);
      main.removeEventListener("click", onClick, true);
    };
  }, [open, close]);

  return bubble;
}
