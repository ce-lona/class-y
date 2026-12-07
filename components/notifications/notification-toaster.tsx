"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useToastStore, type Toast } from "@/store/toastStore";
import { useNotificationStream } from "@/hooks/useNotifications";
import { notificationText } from "@/components/notifications/notification-text";
import type { AppNotification } from "@/lib/notifications";
import { t } from "@/i18n";

/** Wie lange ein Hinweis stehen bleibt (mit Maus darüber länger). */
const TOAST_MS = 8000;

function ToastItem({ toast }: { toast: Toast }) {
  const router = useRouter();
  const dismiss = useToastStore((s) => s.dismiss);
  const [hover, setHover] = useState(false);
  const left = useRef(TOAST_MS);

  useEffect(() => {
    if (hover) return;
    const started = Date.now();
    const id = window.setTimeout(() => dismiss(toast.id), left.current);
    return () => {
      window.clearTimeout(id);
      left.current = Math.max(1500, left.current - (Date.now() - started));
    };
  }, [hover, dismiss, toast.id]);

  return (
    <div
      role="status"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      data-testid="notification-toast"
      className="pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-card-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4"
    >
      <button
        type="button"
        className="min-w-0 flex-1 text-left"
        onClick={() => {
          if (!toast.href) return;
          dismiss(toast.id);
          router.push(toast.href);
        }}
        disabled={!toast.href}
      >
        <span className="block text-sm font-bold">{toast.title}</span>
        {toast.body && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{toast.body}</span>}
      </button>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action?.onClick();
            dismiss(toast.id);
          }}
          className="self-center text-xs font-bold text-primary hover:underline"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        aria-label={t.notify.bell.close}
        className="grid size-6 flex-none place-items-center rounded-md text-muted-foreground hover:bg-muted"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * Hinweise unten rechts (Handy: oben unter der Kopfzeile), höchstens drei, je 8 Sekunden.
 * Hört live auf neue Benachrichtigungen der eingeloggten Person (nicht bei „Als Person ansehen“).
 */
export function NotificationToaster({ listen }: { listen: boolean }) {
  const toasts = useToastStore((s) => s.toasts);
  const push = useToastStore((s) => s.push);
  const userId = useAuthStore((s) => s.session?.user.id);

  const onNew = useCallback(
    (n: AppNotification) => {
      const { title, body } = notificationText(n);
      // Gelesen erst beim Öffnen unter der Glocke.
      push({ id: `n-${n.id}`, title, body, href: n.url ?? undefined });
    },
    [push]
  );
  useNotificationStream(listen ? userId : null, onNew);

  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-14 z-[85] flex flex-col gap-2 md:inset-x-auto md:top-auto md:right-5 md:bottom-5 md:w-[360px]"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
