import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Eine Zeile der Dokumente-Card: Icon | Titel + Meta | Status | Aktion, Status und Aktion bündig. */
export const DOC_ROW =
  "grid w-full grid-cols-[28px_minmax(0,1fr)_auto_28px] items-center gap-x-2.5 px-4 py-2 text-left transition-colors hover:bg-muted/60 sm:grid-cols-[28px_minmax(0,1fr)_104px_28px]";

export function DocIcon({
  tone,
  children,
}: {
  tone: "neutral" | "open" | "accepted" | "primary";
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "flex size-7 items-center justify-center rounded-md [&_svg]:size-3.5",
        tone === "neutral" && "bg-muted text-muted-foreground",
        tone === "open" && "bg-warning-bg text-warning",
        tone === "accepted" && "bg-success/15 text-success",
        tone === "primary" && "bg-primary-50 text-primary dark:bg-primary-900/40",
      )}
    >
      {children}
    </span>
  );
}

export function GroupLabel({ children }: { children: ReactNode }) {
  return <h3 className="px-4 pt-2 pb-1 text-xs font-bold text-muted-foreground">{children}</h3>;
}
