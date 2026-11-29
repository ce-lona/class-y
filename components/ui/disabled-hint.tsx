"use client";

import * as React from "react";
import { createPortal } from "react-dom";

type Place = { left: number; top: number; below: boolean };

const GAP = 8;
const EDGE = 8;
export const TOUCH_MS = 4000;

const noopSubscribe = () => () => {};

/**
 * Zeigt den Grund für einen gesperrten Button: beim Überfahren und bei Tastaturfokus als Tooltip,
 * auf Touch-Geräten beim Antippen für ein paar Sekunden. Gesperrte Buttons bleiben dafür
 * fokussierbar (aria-disabled), sonst lösen sie weder Hover noch Tap aus.
 */
export function useDisabledHint(reason: string | null) {
  const id = React.useId();
  const anchor = React.useRef<HTMLElement | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [place, setPlace] = React.useState<Place | null>(null);
  const mounted = React.useSyncExternalStore(noopSubscribe, () => true, () => false);

  const close = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPlace(null);
  }, []);

  const open = React.useCallback((el: HTMLElement | null, autoCloseMs?: number) => {
    if (!el) return;
    anchor.current = el;
    const r = el.getBoundingClientRect();
    const below = r.top < 64;
    setPlace({ left: r.left + r.width / 2, top: below ? r.bottom + GAP : r.top - GAP, below });
    if (timer.current) clearTimeout(timer.current);
    timer.current = autoCloseMs ? setTimeout(() => setPlace(null), autoCloseMs) : null;
  }, []);

  React.useEffect(() => {
    if (!place) return;
    const onMove = () => close();
    const onDown = (e: PointerEvent) => {
      if (anchor.current && !anchor.current.contains(e.target as Node)) close();
    };
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [place, close]);

  React.useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const triggerProps = reason
    ? {
        "aria-describedby": id,
        onMouseEnter: (e: React.MouseEvent<HTMLElement>) => open(e.currentTarget),
        onMouseLeave: () => close(),
        onFocus: (e: React.FocusEvent<HTMLElement>) => {
          if (e.currentTarget.matches(":focus-visible")) open(e.currentTarget);
        },
        onBlur: () => close(),
        onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
          if (e.pointerType !== "mouse") open(e.currentTarget, TOUCH_MS);
        },
      }
    : null;

  const bubble =
    reason && mounted
      ? createPortal(
          <DisabledHintBubble id={id} reason={reason} place={place} />,
          document.body
        )
      : null;

  return { triggerProps, bubble, open, close };
}

function DisabledHintBubble({ id, reason, place }: { id: string; reason: string; place: Place | null }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [shift, setShift] = React.useState(0);

  React.useLayoutEffect(() => {
    if (!place || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    let dx = 0;
    if (r.left < EDGE) dx = EDGE - r.left;
    else if (r.right > vw - EDGE) dx = vw - EDGE - r.right;
    setShift(dx);
  }, [place]);

  return (
    <div
      ref={ref}
      id={id}
      role="tooltip"
      data-slot="disabled-hint"
      hidden={!place}
      style={
        place
          ? {
              left: place.left + shift,
              top: place.top,
              transform: `translate(-50%, ${place.below ? "0" : "-100%"})`,
            }
          : undefined
      }
      className="pointer-events-none fixed z-[100] w-max max-w-[min(18rem,calc(100vw-1rem))] rounded-lg bg-foreground px-2.5 py-1.5 text-left text-xs leading-snug font-medium whitespace-normal text-background shadow-lg"
    >
      {reason}
    </div>
  );
}
