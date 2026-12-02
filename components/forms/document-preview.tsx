import { FileText } from "lucide-react";

/** Rahmen „Papier“ für Beleg-Vorschauen (immer hell, wie das PDF). */
export function PreviewFrame({ title, children, note }: { title: string; children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-muted-foreground">
        <FileText className="size-4" />
        {title}
      </h3>
      <div className="rounded-md bg-white p-4 pb-5 text-[11px] leading-snug text-neutral-900 shadow-[0_1px_3px_rgba(0,0,0,.12),0_6px_16px_rgba(0,0,0,.06)]">
        {children}
      </div>
      {note && <p className="mt-3 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

export function PaperLines() {
  return (
    <div aria-hidden className="space-y-1.5 py-1">
      <div className="h-1.5 w-[90%] rounded bg-neutral-100" />
      <div className="h-1.5 w-[70%] rounded bg-neutral-100" />
      <div className="h-1.5 w-[80%] rounded bg-neutral-100" />
    </div>
  );
}
