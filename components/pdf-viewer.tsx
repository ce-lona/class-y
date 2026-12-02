"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  LoaderCircle,
  Printer,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadFile } from "@/lib/billingExport";
import { fillTemplate as fill } from "@/lib/format";
import {
  canSharePdf,
  openPdf,
  printPdf,
  renderPage,
  sharePdf,
  type PdfPreviewItem,
} from "@/lib/pdfPreview";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

export type { PdfFile, PdfPreviewItem } from "@/lib/pdfPreview";

const V = t.pdfViewer;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
/** Breiteste Darstellung einer Seite bei 100 % (Seitenbreite), damit A4 am Desktop nicht riesig wird. */
const MAX_PAGE_WIDTH = 900;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

function pdfQueryKey(id: string) {
  return ["pdf-preview", id] as const;
}

/**
 * PDF-Vorschau für Listen: `open(items, index)` öffnet den Viewer bei Dokument `index`,
 * mit ← → (oder Wischen am Handy) blättert man durch die übrigen Dokumente der Liste.
 * `viewer` einmal irgendwo im JSX der Komponente rendern.
 */
export function usePdfPreview(): {
  open: (items: PdfPreviewItem[], index?: number) => void;
  viewer: ReactNode;
} {
  const [state, setState] = useState<{ items: PdfPreviewItem[]; index: number; open: boolean } | null>(null);

  const open = useCallback((items: PdfPreviewItem[], index = 0) => {
    if (items.length === 0) return;
    setState({ items, index: Math.min(Math.max(index, 0), items.length - 1), open: true });
  }, []);

  const viewer = state ? (
    <PdfViewerDialog
      open={state.open}
      items={state.items}
      index={state.index}
      onIndexChange={(index) => setState((s) => (s ? { ...s, index } : s))}
      onClose={() => setState((s) => (s ? { ...s, open: false } : s))}
      onClosed={() => setState((s) => (s && !s.open ? null : s))}
    />
  ) : null;

  return { open, viewer };
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function PdfViewerDialog({
  open,
  items,
  index,
  onIndexChange,
  onClose,
  onClosed,
}: {
  open: boolean;
  items: PdfPreviewItem[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onClosed?: () => void;
}) {
  const item = items[index];
  const total = items.length;
  const queryClient = useQueryClient();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [printing, setPrinting] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [shareable] = useState(canSharePdf);

  // PDFs werden im Browser erzeugt; kurz cachen, damit Hin- und Herblättern sofort geht.
  const bytes = useQuery({
    queryKey: pdfQueryKey(item?.id ?? ""),
    queryFn: () => item!.load(),
    enabled: open && !!item,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: false,
  });

  // Nachbarn vorab erzeugen.
  useEffect(() => {
    if (!open) return;
    for (const n of [items[index + 1], items[index - 1]]) {
      if (!n) continue;
      void queryClient.prefetchQuery({ queryKey: pdfQueryKey(n.id), queryFn: n.load, staleTime: 60_000 });
    }
  }, [open, items, index, queryClient]);

  const [doc, setDoc] = useState<{ source: Uint8Array; pdf: PDFDocumentProxy } | null>(null);
  // Fehler beim Öffnen gilt nur für genau diese Bytes; neu erzeugte Bytes versuchen es wieder.
  const [docError, setDocError] = useState<Uint8Array | null>(null);
  useEffect(() => {
    const data = bytes.data?.bytes;
    if (!data) return;
    let cancelled = false;
    let opened: PDFDocumentProxy | null = null;
    openPdf(data)
      .then((pdf) => {
        if (cancelled) {
          void pdf.loadingTask.destroy();
          return;
        }
        opened = pdf;
        setDoc({ source: data, pdf });
      })
      .catch(() => {
        if (!cancelled) setDocError(data);
      });
    return () => {
      cancelled = true;
      if (opened) void opened.loadingTask.destroy();
    };
  }, [bytes.data]);

  const currentDoc = doc && doc.source === bytes.data?.bytes ? doc.pdf : null;
  const failed = bytes.isError || (!!docError && docError === bytes.data?.bytes);

  // Beim Blättern oben anfangen.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, left: 0 });
  }, [index]);

  const go = useCallback(
    (delta: number) => {
      const next = index + delta;
      if (next < 0 || next >= total) return;
      setActionError(false);
      onIndexChange(next);
    },
    [index, total, onIndexChange],
  );

  const zoomIn = useCallback(() => setZoom((z) => ZOOM_STEPS.find((s) => s > z + 0.01) ?? MAX_ZOOM), []);
  const zoomOut = useCallback(
    () => setZoom((z) => [...ZOOM_STEPS].reverse().find((s) => s < z - 0.01) ?? MIN_ZOOM),
    [],
  );

  // Tastatur: ← → blättern, + − 0 zoomen (Esc schließt über den Dialog selbst).
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "+" || e.key === "=") zoomIn();
      else if (e.key === "-") zoomOut();
      else if (e.key === "0") setZoom(1);
      else return;
      e.preventDefault();
    }
    // Capture-Phase: die Fokusverwaltung des Dialogs soll die Pfeiltasten nicht vorher schlucken.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, go, zoomIn, zoomOut]);

  // Trackpad-Pinch bzw. Strg + Mausrad zoomt das Dokument statt der ganzen Seite.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !open) return;
    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z * Math.exp(-e.deltaY * 0.01)));
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [open, currentDoc]);

  // Wischen am Handy blättert, solange nicht hineingezoomt ist.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  function onTouchStart(e: React.TouchEvent) {
    touch.current =
      e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  }
  function onTouchEnd(e: React.TouchEvent) {
    const start = touch.current;
    touch.current = null;
    if (!start || zoom > 1 || total < 2 || (window.visualViewport?.scale ?? 1) > 1.01) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - start.t < 600) {
      go(dx < 0 ? 1 : -1);
    }
  }

  function onDownload() {
    if (!bytes.data) return;
    downloadFile(bytes.data.bytes, bytes.data.fileName, "application/pdf");
  }

  async function onPrint() {
    if (!currentDoc) return;
    setActionError(false);
    setPrinting(true);
    try {
      await printPdf(currentDoc);
    } catch {
      setActionError(true);
    } finally {
      setPrinting(false);
    }
  }

  async function onShare() {
    if (!bytes.data || !item) return;
    setActionError(false);
    try {
      await sharePdf(bytes.data.bytes, bytes.data.fileName, item.title);
    } catch {
      setActionError(true);
    }
  }

  const ready = !!currentDoc && !failed;
  const position = total > 1 ? fill(V.position, { current: index + 1, total }) : null;

  const navButtons = (size: "icon-sm" | "icon") =>
    total > 1 && (
      <>
        <Button variant="ghost" size={size} onClick={() => go(-1)} disabled={index === 0} disabledReason={t.hints.pdfFirst} aria-label={V.previous}>
          <ChevronLeft />
        </Button>
        <span className="min-w-14 text-center text-xs font-semibold tabular-nums text-muted-foreground" aria-live="polite">
          {position}
        </span>
        <Button variant="ghost" size={size} onClick={() => go(1)} disabled={index >= total - 1} disabledReason={t.hints.pdfLast} aria-label={V.next}>
          <ChevronRight />
        </Button>
      </>
    );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed?.();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-neutral-950/50 backdrop-blur-[2px] transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          data-testid="pdf-viewer"
          initialFocus={scrollRef}
          className={cn(
            "fixed inset-0 z-50 flex flex-col overflow-hidden bg-background outline-none",
            "sm:inset-4 sm:mx-auto sm:max-w-6xl sm:rounded-xl sm:border sm:border-border sm:shadow-2xl lg:inset-y-6",
            "transition-[opacity,transform] duration-150 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0",
          )}
        >
          {/* Kopfzeile */}
          <div className="flex items-center gap-2 border-b border-border px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4 sm:pt-2">
            <FileText className="hidden size-4 shrink-0 text-primary sm:block" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Dialog.Title className="truncate font-heading text-sm font-bold sm:text-base">
                  {item?.title}
                </Dialog.Title>
                {bytes.data?.einvoice && (
                  <span
                    className="hidden shrink-0 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-flex"
                    title={V.einvoiceHint}
                  >
                    {V.einvoiceBadge}
                  </span>
                )}
              </div>
              {item?.subtitle && (
                <Dialog.Description className="truncate text-xs text-muted-foreground">{item.subtitle}</Dialog.Description>
              )}
            </div>

            <div className="hidden items-center gap-0.5 sm:flex">
              {navButtons("icon-sm")}
              {total > 1 && <span className="mx-1.5 h-5 w-px bg-border" />}
              <Button variant="ghost" size="icon-sm" onClick={zoomOut} disabled={!ready || zoom <= MIN_ZOOM} disabledReason={!ready ? t.hints.pdfLoading : t.hints.zoomMin} aria-label={V.zoomOut}>
                <ZoomOut />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="min-w-14 px-1.5 tabular-nums"
                onClick={() => setZoom(1)}
                disabled={!ready}
                disabledReason={t.hints.pdfLoading}
                aria-label={V.zoomFit}
                title={V.zoomFit}
              >
                {Math.round(zoom * 100)} %
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={zoomIn} disabled={!ready || zoom >= MAX_ZOOM} disabledReason={!ready ? t.hints.pdfLoading : t.hints.zoomMax} aria-label={V.zoomIn}>
                <ZoomIn />
              </Button>
              <span className="mx-1.5 h-5 w-px bg-border" />
              <Button variant="ghost" size="sm" onClick={onPrint} disabled={!ready || printing} disabledReason={printing ? t.hints.printing : t.hints.pdfLoading}>
                {printing ? <LoaderCircle className="animate-spin" /> : <Printer />}
                <span className="hidden md:inline">{V.print}</span>
              </Button>
              {shareable && (
                <Button variant="ghost" size="sm" onClick={onShare} disabled={!bytes.data} disabledReason={t.hints.pdfLoading}>
                  <Share2 />
                  <span className="hidden md:inline">{V.share}</span>
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={onDownload} disabled={!bytes.data} disabledReason={t.hints.pdfLoading} data-testid="pdf-viewer-download">
                <Download />
                <span>{V.download}</span>
              </Button>
              <span className="mx-1.5 h-5 w-px bg-border" />
            </div>

            <Dialog.Close
              render={<Button variant="ghost" size="icon-sm" aria-label={V.close} />}
              data-testid="pdf-viewer-close"
            >
              <X />
            </Dialog.Close>
          </div>

          {/* Seiten */}
          <div
            ref={scrollRef}
            tabIndex={-1}
            className={cn(
              "relative flex-1 overflow-auto overscroll-contain bg-muted/70 outline-none",
              // Ohne Zoom gehören waagerechte Wischgesten dem Blättern (und nicht „Zurück“ im Browser).
              zoom <= 1 && "touch-pan-y touch-pinch-zoom",
            )}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            {failed ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-sm text-destructive">{V.error}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void bytes.refetch()}
                >
                  {V.retry}
                </Button>
              </div>
            ) : currentDoc ? (
              <PdfPages key={item?.id} pdf={currentDoc} zoom={zoom} scrollRef={scrollRef} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
                <LoaderCircle className="size-6 animate-spin text-primary" />
                <span>{V.loading}</span>
              </div>
            )}
            {actionError && (
              <p className="sticky bottom-3 mx-auto w-fit rounded-lg bg-background px-3 py-1.5 text-sm text-destructive shadow">
                {t.common.error}
              </p>
            )}
          </div>

          {/* Desktop: Tastaturhinweis */}
          <p className="pointer-events-none absolute right-5 bottom-3 hidden rounded-md bg-background/85 px-2 py-1 text-[11px] text-muted-foreground shadow-sm lg:block">
            {V.keyboardHint}
          </p>

          {/* Handy: Aktionen unten, mit dem Daumen erreichbar */}
          <div className="flex items-center justify-between gap-1 border-t border-border px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] sm:hidden">
            <div className="flex items-center">{navButtons("icon")}</div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" onClick={onPrint} disabled={!ready || printing} disabledReason={printing ? t.hints.printing : t.hints.pdfLoading} aria-label={V.print}>
                {printing ? <LoaderCircle className="animate-spin" /> : <Printer />}
              </Button>
              {shareable && (
                <Button variant="ghost" size="icon" onClick={onShare} disabled={!bytes.data} disabledReason={t.hints.pdfLoading} aria-label={V.share}>
                  <Share2 />
                </Button>
              )}
              <Button variant="outline" onClick={onDownload} disabled={!bytes.data} disabledReason={t.hints.pdfLoading}>
                <Download />
                <span>{V.download}</span>
              </Button>
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PdfPages({
  pdf,
  zoom,
  scrollRef,
}: {
  pdf: PDFDocumentProxy;
  zoom: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [available, setAvailable] = useState(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setAvailable(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollRef]);

  const padding = available < 640 ? 12 : 24;
  const fitWidth = Math.max(200, Math.min(MAX_PAGE_WIDTH, available - 2 * padding));
  const width = Math.round(fitWidth * zoom);
  const pages = useMemo(() => Array.from({ length: pdf.numPages }, (_, i) => i + 1), [pdf]);

  // Beim Zoomen die Stelle im Blick behalten: vertikal proportional, horizontal mittig.
  const lastWidth = useRef(width);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const prev = lastWidth.current;
    lastWidth.current = width;
    if (!el || prev === width || available === 0) return;
    el.scrollTop = el.scrollTop * (width / prev);
    el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
  }, [width, available, scrollRef]);

  if (available === 0) return null;

  return (
    <div className="flex w-max min-w-full flex-col items-center gap-3 sm:gap-5" style={{ padding }}>
      {pages.map((n) => (
        <PdfPage key={n} pdf={pdf} pageNumber={n} width={width} root={scrollRef} />
      ))}
    </div>
  );
}

function PdfPage({
  pdf,
  pageNumber,
  width,
  root,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  root: React.RefObject<HTMLDivElement | null>;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Seitenverhältnis vorab, damit der Platzhalter die richtige Höhe hat (A4 als Startwert).
  const [ratio, setRatio] = useState(841.89 / 595.28);
  const [visible, setVisible] = useState(pageNumber <= 2);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void pdf.getPage(pageNumber).then((page) => {
      if (cancelled) return;
      const vp = page.getViewport({ scale: 1 });
      setRatio(vp.height / vp.width);
    });
    return () => {
      cancelled = true;
    };
  }, [pdf, pageNumber]);

  // Lange Dokumente: nur Seiten in Sichtweite rendern.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true);
      },
      { root: root.current, rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [root, visible]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    // Beim Zoomen erst nach einer kurzen Pause neu rendern; bis dahin wird skaliert.
    const timer = setTimeout(
      () => {
        void pdf.getPage(pageNumber).then((page) => {
          if (cancelled) return;
          const r = renderPage(page, canvas, width, window.devicePixelRatio || 1);
          task = r;
          r.promise.then(() => {
            if (!cancelled) setRendered(true);
          }, () => {});
        });
      },
      rendered ? 150 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
    };
    // `rendered` absichtlich nicht als Abhängigkeit: es steuert nur die Verzögerung.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, pageNumber, width, visible]);

  return (
    <div
      ref={wrapperRef}
      role="img"
      aria-label={fill(V.pageLabel, { page: pageNumber, pages: pdf.numPages })}
      className="relative shrink-0 bg-white shadow-md ring-1 ring-black/5"
      style={{ width, height: Math.round(width * ratio) }}
    >
      <canvas ref={canvasRef} className="block size-full" />
      {!rendered && (
        <div className="absolute inset-0 flex items-center justify-center">
          <LoaderCircle className="size-5 animate-spin text-neutral-400" />
        </div>
      )}
    </div>
  );
}
