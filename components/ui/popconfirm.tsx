"use client";

import { useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";

/**
 * Popconfirm: Rückfrage in einem kleinen Popover direkt am Knopf (Titel, kurze Erklärung,
 * optional ein Textfeld, Abbrechen / Bestätigen). `trigger` ist der Knopf, der das Popover öffnet.
 * `tone="danger"` färbt die Bestätigung rot (Entfernen, Ablehnen), sonst ist sie primär.
 */
export function Popconfirm({
  trigger,
  children,
  title,
  hint,
  actionLabel,
  onConfirm,
  disabled,
  tone = "danger",
  inputPlaceholder,
  inputMaxLength = 500,
  side = "top",
  align = "end",
  testId,
}: {
  trigger: React.ReactElement;
  children?: React.ReactNode;
  title: string;
  hint?: React.ReactNode;
  actionLabel: string;
  /** Mit `inputPlaceholder` bekommt onConfirm den (getrimmten) Text, sonst "". */
  onConfirm: (text: string) => void;
  disabled?: boolean;
  tone?: "danger" | "primary";
  inputPlaceholder?: string;
  inputMaxLength?: number;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setText("");
      }}
    >
      <Popover.Trigger render={trigger}>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side={side} align={align} sideOffset={6} className="isolate z-50">
          <Popover.Popup
            data-testid={testId}
            className="w-72 origin-(--transform-origin) rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
          >
            <Popover.Title className="text-sm font-semibold">{title}</Popover.Title>
            {hint ? (
              <Popover.Description className="mt-1 text-xs text-muted-foreground">{hint}</Popover.Description>
            ) : null}
            {inputPlaceholder ? (
              <Input
                className="mt-2 h-8 text-sm"
                value={text}
                maxLength={inputMaxLength}
                placeholder={inputPlaceholder}
                aria-label={inputPlaceholder}
                onChange={(e) => setText(e.target.value)}
                data-testid={testId ? `${testId}-input` : undefined}
              />
            ) : null}
            <div className="mt-3 flex justify-end gap-2">
              <Popover.Close render={<Button type="button" variant="outline" size="sm" />}>
                {t.common.cancel}
              </Popover.Close>
              <Button
                type="button"
                variant={tone === "danger" ? "destructive" : "default"}
                size="sm"
                disabled={disabled}
                data-testid={testId ? `${testId}-confirm` : undefined}
                onClick={() => {
                  const value = text.trim();
                  setOpen(false);
                  setText("");
                  onConfirm(value);
                }}
              >
                {actionLabel}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
