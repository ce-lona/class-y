import { useId, type SVGProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Dokument-Umriss mit gefülltem Band „PDF“, im Stil der lucide-Icons (24er-Raster, 2px Strich,
 * currentColor). Für „Vorschau“/„Ansehen“ von Rechnungs-PDFs; Download bleibt der Pfeil.
 * Die Schrift ist aus dem Band ausgestanzt (Maske), damit sie auf jedem Hintergrund passt.
 */
export function PdfFileIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  const maskId = `pdf-band-${useId().replace(/:/g, "")}`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
      {...props}
    >
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <mask id={maskId}>
        <rect x="0" y="0" width="24" height="24" fill="#fff" />
        <text
          x="11"
          y="17.1"
          textAnchor="middle"
          fontSize="6.6"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
          letterSpacing="-0.2"
          fill="#000"
          stroke="none"
        >
          PDF
        </text>
      </mask>
      <rect x="1" y="11.5" width="20" height="7.5" rx="1.5" fill="currentColor" stroke="none" mask={`url(#${maskId})`} />
    </svg>
  );
}
