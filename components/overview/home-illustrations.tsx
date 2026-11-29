"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";

export type TimeOfDay = "morning" | "day" | "evening";

/** Tageszeit nach lokaler Uhrzeit: bis 11 Uhr Morgen, bis 17 Uhr Mittag, sonst Abend. */
export function timeOfDay(now = new Date()): TimeOfDay {
  const h = now.getHours();
  if (h >= 5 && h < 11) return "morning";
  if (h >= 11 && h < 17) return "day";
  return "evening";
}

// Farben der Illustration, hell und dunkel; als CSS-Variablen auf dem <svg>.
const sceneVars =
  "[--il-wall:#F3E7D3] [--il-floor:#E8D6BA] [--il-frame:#FFFFFF] [--il-teal:#2F7F7A] [--il-teal-2:#7FB8B2] " +
  "[--il-amber:#E9A23B] [--il-amber-2:#F6CF8A] [--il-coral:#E58A6E] [--il-leaf:#4E9A72] [--il-leaf-2:#86C29A] " +
  "[--il-pot:#C9744F] [--il-ink:#2E3B3A] [--il-white:#FFFFFF] " +
  "dark:[--il-wall:#38403D] dark:[--il-floor:#2F3532] dark:[--il-frame:#46504D] dark:[--il-teal:#5FA6A0] " +
  "dark:[--il-teal-2:#3E6F6B] dark:[--il-amber:#E0A94D] dark:[--il-amber-2:#9A7438] dark:[--il-coral:#D58067] " +
  "dark:[--il-leaf:#5FA67F] dark:[--il-leaf-2:#3F7558] dark:[--il-pot:#A9654A] dark:[--il-ink:#C9D3D0] dark:[--il-white:#EDECE8]";

const SKY: Record<TimeOfDay, { top: string; bottom: string; body: string; bodyY: number; hills: string }> = {
  morning: { top: "#FCD9B8", bottom: "#FDF0DC", body: "#F2A65A", bodyY: 62, hills: "#9CCBB7" },
  day: { top: "#BFE0EE", bottom: "#E6F4F7", body: "#F2B544", bodyY: 44, hills: "#9CCBB7" },
  evening: { top: "#20465A", bottom: "#3D6E7A", body: "#F6E7B4", bodyY: 46, hills: "#2C5A5E" },
};

/** Breite der Szene im Original (Zeichnung von x=40 bis 340). */
const SCENE_WIDTH = 340;

/**
 * Studio-Ecke mit Fenster; der Himmel zeigt Morgen, Mittag oder Abend. Rein dekorativ (aria-hidden).
 * Immer 178 hoch. Mit `width` (≠ 340) wird die Szene nicht skaliert, sondern neu verteilt: Wand und
 * Boden füllen die ganze Breite, Lampe/Pflanze/Flasche rücken nach links, Fenster/Matte/Gewichte nach rechts.
 */
export function StudioScene({ tod, width = SCENE_WIDTH, className }: { tod: TimeOfDay; width?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  const sky = SKY[tod];
  const evening = tod === "evening";
  const fill = width !== SCENE_WIDTH;
  const extra = width - 300;
  const wallX = fill ? 0 : 40;
  const left = fill ? Math.round(extra * 0.3) - 40 : 0;
  const right = fill ? Math.round(extra * 0.7) - 40 : 0;
  return (
    <svg
      viewBox={`0 0 ${width} 178`}
      width={width}
      height={178}
      className={cn(sceneVars, className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`sky-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky.top} />
          <stop offset="1" stopColor={sky.bottom} />
        </linearGradient>
        <clipPath id={`win-${id}`}>
          <rect x="180" y="18" width="104" height="104" rx="10" />
        </clipPath>
      </defs>
      <path d={`M${wallX} 178V60c0-26 20-44 46-44h${width - wallX - 46}v162z`} fill="var(--il-wall)" opacity=".75" />
      <rect x={wallX} y="150" width={width - wallX} height="28" fill="var(--il-floor)" />
      {evening && (
        <g transform={`translate(${left} 0)`}>
          <path d="M96 0v22" stroke="var(--il-ink)" strokeWidth="1.5" opacity=".5" />
          <path d="M84 36h24l-5-14h-14z" fill="var(--il-amber)" />
          <ellipse cx="96" cy="70" rx="38" ry="40" fill="#F6CF8A" opacity=".18" />
        </g>
      )}
      {/* Rechte Gruppe: Fenster, Matte, Kettlebell, Hantel */}
      <g transform={`translate(${right} 0)`}>
      <rect x="174" y="12" width="116" height="116" rx="14" fill="var(--il-frame)" />
      <g clipPath={`url(#win-${id})`}>
        <rect x="180" y="18" width="104" height="104" fill={`url(#sky-${id})`} />
        {evening ? (
          <>
            <g fill="#FFF7DA">
              <circle cx="196" cy="38" r="1.4" />
              <circle cx="236" cy="70" r="1.1" />
              <circle cx="262" cy="34" r="1.6" />
              <circle cx="214" cy="88" r="1" />
              <path d="M248 52l1.3 3 3 1.3-3 1.3-1.3 3-1.3-3-3-1.3 3-1.3z" />
            </g>
            <circle cx="226" cy={sky.bodyY} r="12" fill={sky.body} />
            <circle cx="232" cy={sky.bodyY - 4} r="11" fill={sky.top} />
          </>
        ) : (
          <>
            <circle cx="232" cy={sky.bodyY} r="19" fill={sky.body} opacity=".22" />
            <circle cx="232" cy={sky.bodyY} r="13" fill={sky.body} />
            <g fill="#FFFFFF" opacity=".9">
              <ellipse cx="203" cy="80" rx="13" ry="5" />
              <ellipse cx="212" cy="76" rx="9" ry="6" />
              <ellipse cx="258" cy="96" rx="10" ry="4" />
            </g>
          </>
        )}
        <path d="M180 112c18-14 34-16 52-8s34 4 52-6v24H180z" fill={sky.hills} />
      </g>
      <rect x="230" y="18" width="4" height="104" fill="var(--il-frame)" />
      <rect x="180" y="68" width="104" height="4" fill="var(--il-frame)" />
      {/* Yogamatte */}
      <g transform="translate(150 128)">
        <rect x="0" y="6" width="74" height="22" rx="11" fill="var(--il-teal)" />
        <circle cx="74" cy="17" r="11" fill="var(--il-teal-2)" />
        <circle cx="74" cy="17" r="6.5" fill="none" stroke="var(--il-teal)" strokeWidth="2" />
        <circle cx="74" cy="17" r="2.5" fill="var(--il-teal)" />
        <path d="M18 6v22M38 6v22" stroke="var(--il-amber-2)" strokeWidth="3" />
      </g>
      {/* Kettlebell */}
      <g transform="translate(248 116)">
        <path d="M9 14a12 12 0 0 1 24 0" fill="none" stroke="var(--il-ink)" strokeWidth="5" strokeLinecap="round" />
        <circle cx="21" cy="26" r="15" fill="var(--il-coral)" />
        <ellipse cx="15" cy="21" rx="4" ry="2.5" fill="#FFFFFF" opacity=".35" />
      </g>
      {/* Hantel */}
      <g transform="translate(286 140)">
        <rect x="6" y="6" width="26" height="4" rx="2" fill="var(--il-ink)" />
        <rect x="0" y="0" width="9" height="16" rx="3" fill="var(--il-amber)" />
        <rect x="29" y="0" width="9" height="16" rx="3" fill="var(--il-amber)" />
      </g>
      <circle cx="300" cy="34" r="2.6" fill="var(--il-coral)" opacity=".7" />
      </g>
      {/* Linke Gruppe: Pflanze, Flasche, Funkeln */}
      <g transform={`translate(${left} 0)`}>
      {/* Pflanze */}
      <g transform="translate(70 70)">
        <path d="M30 70C24 50 6 44 2 22c14 4 24 18 28 34" fill="var(--il-leaf)" />
        <path d="M32 66C34 42 46 30 62 22c0 20-12 34-28 46" fill="var(--il-leaf-2)" />
        <path d="M31 68C26 40 32 18 40 2c6 18 4 44-7 66" fill="var(--il-leaf)" />
        <path d="M30 70c-6-12-18-16-26-14 4 10 14 16 26 16" fill="var(--il-leaf-2)" />
        <path d="M12 68h40l-6 32H18z" fill="var(--il-pot)" />
        <rect x="9" y="64" width="46" height="9" rx="3" fill="var(--il-pot)" />
        <rect x="9" y="64" width="46" height="3" rx="1.5" fill="#FFFFFF" opacity=".25" />
      </g>
      {/* Flasche */}
      <g transform="translate(130 120)">
        <rect x="3" y="0" width="8" height="5" rx="1.5" fill="var(--il-ink)" />
        <rect x="0" y="5" width="14" height="30" rx="5" fill="var(--il-teal-2)" />
        <rect x="0" y="15" width="14" height="8" fill="var(--il-white)" opacity=".7" />
      </g>
      <g fill="var(--il-amber)">
        <path d="M150 60l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" opacity=".85" />
        <circle cx="140" cy="92" r="2.2" opacity=".6" />
      </g>
      </g>
    </svg>
  );
}

/**
 * Szene für den Begrüßungsbanner: unter 1100 px fest 340 breit, ab 1100 px (drei Spalten) genau so
 * breit wie der Bildbereich, also Spalte 3 – gleiche Höhe, Elemente neu verteilt statt skaliert.
 */
export function BannerScene({ tod, className }: { tod: TimeOfDay; className?: string }) {
  const wide = useMediaQuery("(min-width: 1100px)");
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setMeasured(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const width = wide && measured > 0 ? measured : SCENE_WIDTH;
  return (
    <div ref={ref} className={cn("w-full", className)} data-testid="overview-scene" data-width={width}>
      <StudioScene tod={tod} width={width} className="block" />
    </div>
  );
}

// Kleine Katze als Strichzeichnung neben dem Gruß: morgens Kaffee, mittags Matte, abends schlafend.
// Dekorativ (aria-hidden), damit die Überschrift nur den Gruß vorliest.
const kittyStyle = `
.ky-steam{animation:ky-steam 2.4s ease-in-out infinite}.ky-steam+.ky-steam{animation-delay:.6s}
@keyframes ky-steam{0%,100%{opacity:.2;transform:translateY(1px)}50%{opacity:.8;transform:translateY(-1px)}}
.ky-z{animation:ky-z 2.8s ease-in-out infinite}.ky-z+.ky-z{animation-delay:.7s}
@keyframes ky-z{0%,100%{opacity:.25;transform:translateY(0)}50%{opacity:1;transform:translateY(-1.5px)}}
.ky-tail{transform-origin:36px 20px;animation:ky-tail 1.8s ease-in-out infinite}
@keyframes ky-tail{0%,100%{transform:rotate(0)}50%{transform:rotate(8deg)}}
@media (prefers-reduced-motion:reduce){.ky-steam,.ky-z,.ky-tail{animation:none}}`;

export function Kitty({ tod, className }: { tod: TimeOfDay; className?: string }) {
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  const accent = { ...line, stroke: "var(--color-warning)" } as const;
  return (
    <svg
      viewBox="0 0 46 40"
      className={cn("h-10 w-[46px] shrink-0 overflow-visible text-primary", className)}
      aria-hidden="true"
      data-testid="overview-kitty"
      data-tod={tod}
    >
      <style>{kittyStyle}</style>
      {tod === "morning" && (
        <>
          <path {...line} d="M9 15c0-5 1-11 1-11l4.5 3.6c1-.3 2-.3 3 0L22 4s1 6 1 11c0 4-3 7-7 7s-7-3-7-7z" />
          <path {...line} d="M12.6 14.2q1.2-1.2 2.4 0M17 14.2q1.2-1.2 2.4 0" />
          <path {...line} d="M10 21c-3 5-3 11-1 15h15c1.5-3 1.5-7 0-10" />
          <path {...line} d="M9 35.5c-6 0-7-6-4-8.5" />
          <rect {...accent} x="25" y="23" width="9" height="9" rx="2" />
          <path {...accent} d="M34 25.5c3 0 3 4 0 4" />
          <path {...line} d="M21 28h4" />
          <path {...line} className="ky-steam" d="M28 19c-1.4-1.6 1.4-2.6 0-4.4" opacity=".7" />
          <path {...line} className="ky-steam" d="M31.5 19c-1.4-1.6 1.4-2.6 0-4.4" opacity=".7" />
        </>
      )}
      {tod === "day" && (
        <>
          <path {...accent} d="M2 37h42" />
          <circle {...line} cx="11" cy="26" r="5" />
          <path {...line} d="M7.4 22.6 7 18l3.2 2.4M12 21l3-2.4.4 4.4" />
          <path {...line} d="M9.2 26.2q.9.8 1.8 0" />
          <path {...line} d="M15.5 24.5C22 25 27 21 34 18.5" />
          <path {...line} d="M15 30c6 .5 11-1 17-3.5" />
          <path {...line} d="M13 30.5 5 35.5M16 31l-6 4.5" />
          <path {...line} d="M34 18.5c3 2 3.5 9 3 17M32 26.5l.8 9" />
          <path {...line} className="ky-tail" d="M35 18c3-4 1.5-9 6-11" />
        </>
      )}
      {tod === "evening" && (
        <>
          <path {...line} d="M9 34c-3-8 4-16 15-16s18 7 18 16z" />
          <path {...line} d="M11.5 24.5 11 18.5l4.5 3M16.5 20.5l3-4.5 1.5 5" />
          <path {...line} d="M13.5 28.5q1.6 1.4 3.2 0" />
          <path {...line} d="M42 34c-2 4-15 4-21 0" />
          <path {...line} className="ky-z" d="M33 11h4l-4 4h4" />
          <path {...line} className="ky-z" d="M39.5 4h3l-3 3h3" />
        </>
      )}
    </svg>
  );
}

/** Kleine Erfolgsgrafik für „Nichts offen“. */
export function AllDoneMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 74 74" className={cn("size-[74px]", className)} aria-hidden="true">
      <circle cx="37" cy="40" r="22" className="fill-success-bg" />
      <path d="M27 40l7 7 13-14" className="stroke-success" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 18l2 4 4 2-4 2-2 4-2-4-4-2 4-2z" fill="#E9A23B" />
      <circle cx="62" cy="16" r="3" fill="#E58A6E" />
      <circle cx="64" cy="52" r="2.4" fill="#7FB8B2" />
      <rect x="54" y="28" width="6" height="3" rx="1.5" fill="#E9A23B" transform="rotate(-30 57 29)" />
    </svg>
  );
}
