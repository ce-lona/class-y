import { fillTemplate, formatShortDayMonth } from "@/lib/format";
import { formatMonth } from "@/lib/billingExport";
import type { AppNotification } from "@/lib/notifications";
import { t } from "@/i18n";

/** Titel und Text einer Nachricht in der UI-Sprache (Glocke und Hinweis). Keine Beträge. */
export function notificationText(n: Pick<AppNotification, "event" | "data">): { title: string; body: string } {
  const d = n.data ?? {};
  const E = t.notify.events[n.event];
  if (!E) return { title: n.event, body: "" };
  const when = [d.date ? formatShortDayMonth(d.date) : "", d.start ?? ""].filter(Boolean).join(" ");
  const at = [d.course, when, d.studio].filter(Boolean).join(" · ");
  const kind = d.kind === "statement" ? t.notify.kinds.statement : t.notify.kinds.credit_note;
  const values: Record<string, string> = {
    person: d.person ?? "",
    course: d.course ?? "",
    studio: d.studio ?? "",
    company: d.company ?? "",
    when,
    at,
    kind,
    month: d.month ? formatMonth(d.month) : "",
  };
  const title = fillTemplate(E.title, values);
  return {
    // Rundfrage: das Studio fragt alle im Studio (auch außerhalb des eigenen Filters).
    title: n.event === "sub_open" && d.audience === "studio" ? `${t.notify.openSubs.rundfrage}: ${title}` : title,
    body: fillTemplate(E.body, values).replace(/\s+·\s*$/, ""),
  };
}
