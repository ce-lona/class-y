/**
 * PDF-Vorschau im Browser mit pdf.js (gerendert auf <canvas>).
 *
 * Bewusst kein <iframe>/<object> mit Blob-URL: die CSP sperrt Frames und Objects
 * (`frame-src 'none'`, `object-src 'none'`), iOS Safari zeigt eingebettete PDFs nur als erste
 * Seite und Chrome auf Android hat gar keinen eingebauten PDF-Viewer. pdf.js verhält sich auf
 * allen Geräten gleich und wird erst beim ersten Öffnen der Vorschau nachgeladen.
 */
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

/** Ein erzeugtes PDF samt Dateiname für den Download. */
export type PdfFile = { bytes: Uint8Array; fileName: string; einvoice?: boolean };

/** Ein Dokument in der Vorschau. `load` erzeugt das PDF (bei uns frisch im Browser). */
export type PdfPreviewItem = {
  /** Stabil je Dokument, dient als Cache-Key. */
  id: string;
  title: string;
  subtitle?: string;
  load: () => Promise<PdfFile>;
};

type PdfJs = typeof import("pdfjs-dist");

let pdfJsPromise: Promise<PdfJs> | null = null;

/** Lädt pdf.js (Legacy-Build: läuft auch auf älterem iOS Safari) samt Worker nur einmal. */
export function loadPdfJs(): Promise<PdfJs> {
  if (!pdfJsPromise) {
    pdfJsPromise = import("pdfjs-dist/legacy/build/pdf.mjs")
      .then((pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        return pdfjs as PdfJs;
      })
      .catch((e) => {
        pdfJsPromise = null;
        throw e;
      });
  }
  return pdfJsPromise;
}

/** Öffnet ein PDF. Die Bytes werden kopiert, weil pdf.js den Puffer an den Worker übergibt. */
export async function openPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();
  return pdfjs.getDocument({
    data: bytes.slice(),
    // Unsere PDFs nutzen nur Helvetica (nicht eingebettet). Liberation Sans hat dieselben
    // Metriken und liegt unter public/, so sieht das PDF überall gleich aus (auch auf Android).
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    useSystemFonts: false,
    // WebAssembly bräuchte 'wasm-unsafe-eval' in der CSP; für unsere PDFs ist es nicht nötig.
    useWasm: false,
    enableXfa: false,
  }).promise;
}

/**
 * Maximale Canvas-Fläche in Pixeln. iOS Safari verweigert sehr große Canvas-Flächen (und
 * zeichnet dann leer), deshalb wird die Auflösung bei hohem Zoom gedeckelt.
 */
const MAX_CANVAS_PIXELS = 4_500_000;

/**
 * Rendert eine Seite in `canvas` mit `cssWidth` Pixeln Breite (Höhe proportional) und schärft
 * für Retina-Displays nach. Gibt eine Funktion zum Abbrechen zurück.
 */
export function renderPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  cssWidth: number,
  pixelRatio: number,
): { promise: Promise<void>; cancel: () => void } {
  const base = page.getViewport({ scale: 1 });
  const scale = cssWidth / base.width;
  const cssHeight = base.height * scale;
  let ratio = Math.max(1, pixelRatio);
  const pixels = cssWidth * cssHeight * ratio * ratio;
  if (pixels > MAX_CANVAS_PIXELS) ratio = Math.sqrt(MAX_CANVAS_PIXELS / (cssWidth * cssHeight));
  const viewport = page.getViewport({ scale: scale * ratio });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  const task = page.render({ canvas, viewport });
  return {
    promise: task.promise.catch((e: unknown) => {
      if (e instanceof Error && e.name === "RenderingCancelledException") return;
      throw e;
    }),
    cancel: () => task.cancel(),
  };
}

let cleanupLastPrint: (() => void) | null = null;

/**
 * Druckt ein PDF über den Druckdialog der Seite: alle Seiten werden als Bilder in einen
 * Druck-Container gelegt und per CSS (`html.pdf-printing`, siehe globals.css) allein gedruckt.
 * Funktioniert auch auf iOS Safari und braucht weder Popup noch Frame.
 */
export async function printPdf(doc: PDFDocumentProxy): Promise<void> {
  cleanupLastPrint?.();
  const root = document.createElement("div");
  root.className = "pdf-print-root";
  const urls: string[] = [];
  const fallback: { timer?: ReturnType<typeof setTimeout> } = {};
  const cleanup = () => {
    if (cleanupLastPrint === cleanup) cleanupLastPrint = null;
    clearTimeout(fallback.timer);
    window.removeEventListener("afterprint", onAfterPrint);
    document.documentElement.classList.remove("pdf-printing");
    root.remove();
    urls.forEach((u) => URL.revokeObjectURL(u));
  };
  // Kurz warten, damit Safari den Druckauftrag sicher aus dem DOM gelesen hat.
  const onAfterPrint = () => setTimeout(cleanup, 500);
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const canvas = document.createElement("canvas");
      // ~200 dpi bei A4: scharf genug für den Druck, klein genug für mobile Browser.
      await renderPage(page, canvas, 1650, 1).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("print_render_failed");
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      root.appendChild(img);
    }
    // Seitenränder kommen aus dem PDF selbst; nur während dieses Drucks gültig.
    const pageStyle = document.createElement("style");
    pageStyle.textContent = "@page { size: A4 portrait; margin: 0; }";
    root.appendChild(pageStyle);
    document.body.appendChild(root);
    await Promise.all(Array.from(root.querySelectorAll("img")).map((img) => img.decode().catch(() => {})));
  } catch (e) {
    cleanup();
    throw e;
  }
  document.documentElement.classList.add("pdf-printing");
  cleanupLastPrint = cleanup;
  window.addEventListener("afterprint", onAfterPrint);
  // iOS Safari kehrt sofort aus print() zurück und feuert afterprint nicht immer. Der
  // Container ist am Bildschirm unsichtbar, darf also notfalls etwas länger liegen bleiben.
  fallback.timer = setTimeout(cleanup, 60_000);
  window.print();
}

/** Teilen-Menü des Geräts (iOS/Android: Mail, WhatsApp, Dateien …), wenn es Dateien kann. */
export function canSharePdf(): boolean {
  if (typeof navigator === "undefined" || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([], "x.pdf", { type: "application/pdf" })] });
  } catch {
    return false;
  }
}

export async function sharePdf(bytes: Uint8Array, fileName: string, title: string): Promise<void> {
  const file = new File([bytes.slice().buffer as ArrayBuffer], fileName, { type: "application/pdf" });
  try {
    await navigator.share({ files: [file], title });
  } catch (e) {
    // Abbrechen durch die Person ist kein Fehler.
    if (e instanceof DOMException && e.name === "AbortError") return;
    throw e;
  }
}
