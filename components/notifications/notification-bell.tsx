"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CalendarClock, FileText, Repeat, Settings, X } from "lucide-react";
import { useMarkNotificationsRead, useMyNotifications } from "@/hooks/useNotifications";
import { notificationText } from "@/components/notifications/notification-text";
import type { AppNotification } from "@/lib/notifications";
import { fillTemplate } from "@/lib/format";
import { intlLocale, t } from "@/i18n";
import { cn } from "@/lib/utils";

export const NOTIFICATION_SETTINGS_HREF = "/profile#notifications";

export function notificationIcon(n: Pick<AppNotification, "category">) {
  if (n.category === "doc_ready" || n.category === "review_reminder") return FileText;
  if (n.category === "sub_open") return CalendarClock;
  return Repeat;
}

function timeAgo(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" });
  if (diff < 60) return rtf.format(0, "second");
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), "minute");
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), "hour");
  return rtf.format(-Math.round(diff / 86400), "day");
}

/**
 * Glocke mit Zähler (ungelesen) und Liste der letzten 30 Tage. In der App immer an: was als
 * Hinweis unten rechts kam, steht danach hier. Sitzt in der Sidebar und in der mobilen Kopfzeile.
 */
export function NotificationBell({ className }: { className?: string }) {
  const router = useRouter();
  const { data: items } = useMyNotifications();
  const markRead = useMarkNotificationsRead();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const unread = (items ?? []).filter((n) => !n.read_at).length;

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const r = buttonRef.current.getBoundingClientRect();
    // Rechts im Bildschirm (Handy-Kopfzeile): unter der Glocke, rechtsbündig. Links (Sidebar): daneben.
    setPos(
      r.left > window.innerWidth / 2
        ? { top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) }
        : { top: r.top, left: r.right + 8 }
    );
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  function openItem(n: AppNotification) {
    if (!n.read_at) markRead.mutate([n.id]);
    setOpen(false);
    if (n.url) router.push(n.url);
  }

  const B = t.notify.bell;
  const label = unread > 0 ? `${B.label} (${fillTemplate(B.unread, { count: unread })})` : B.label;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="notification-bell"
        className={cn(
          "relative grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground",
          className
        )}
      >
        <Bell className="size-[18px]" />
        {unread > 0 && (
          <span
            data-testid="notification-bell-count"
            className="absolute -top-1 -right-1 min-w-[18px] rounded-full bg-primary px-1 text-center text-[10.5px] leading-[18px] font-bold text-primary-foreground tabular-nums"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={B.title}
            data-testid="notification-panel"
            style={{ top: pos.top, left: pos.left, right: pos.right }}
            className="fixed z-[75] flex max-h-[min(560px,calc(100dvh-80px))] w-[min(380px,calc(100vw-16px))] flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xl"
          >
            <div className="flex items-center gap-2 border-b border-border px-4 py-3">
              <h2 className="flex-1 font-heading text-base font-bold">{B.title}</h2>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={() => markRead.mutate(undefined)}
                  className="text-xs font-semibold text-primary hover:underline"
                  data-testid="notification-mark-all"
                >
                  {B.markAll}
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={B.close}
                className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto">
              {(items ?? []).length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">{B.empty}</li>}
              {(items ?? []).map((n) => {
                const { title, body } = notificationText(n);
                const Icon = notificationIcon(n);
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openItem(n)}
                      className={cn(
                        "flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/60",
                        n.done_at && "opacity-60"
                      )}
                      data-testid="notification-item"
                      data-event={n.event}
                    >
                      <span className="mt-0.5 grid size-8 flex-none place-items-center rounded-lg bg-accent text-primary">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className={cn("min-w-0 flex-1 truncate text-sm", n.read_at ? "font-medium" : "font-bold")}>
                            {title}
                          </span>
                          {!n.read_at && <span className="size-2 flex-none rounded-full bg-primary" aria-hidden="true" />}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{body}</span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          {timeAgo(n.created_at)}
                          {n.done_at ? ` · ${B.done}` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Link
              href={NOTIFICATION_SETTINGS_HREF}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <Settings className="size-3.5" />
              {B.settings}
            </Link>
          </div>,
          document.body
        )}
    </>
  );
}
