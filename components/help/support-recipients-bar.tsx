"use client";

import { useState } from "react";
import { AlertTriangle, Mail, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  useAddSupportRecipient,
  useRemoveSupportRecipient,
  useSupportRecipients,
} from "@/hooks/useSupport";
import { t } from "@/i18n";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 10;

function recipientError(err: unknown): string {
  const code = (err as { message?: string } | null)?.message ?? "";
  const errors = t.help.recipients.errors;
  return code in errors ? errors[code as keyof typeof errors] : errors.generic;
}

/** Support-Empfänger als kompakte Leiste neben dem Seitentitel. */
export function SupportRecipientsBar() {
  const { data: recipients, isLoading } = useSupportRecipients();
  const add = useAddSupportRecipient();
  const remove = useRemoveSupportRecipient();
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const list = recipients ?? [];
  const onlyOne = list.length <= 1;

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = email.trim().toLowerCase();
    if (!EMAIL_RE.test(value)) return setError(t.help.recipients.errors.invalid_email);
    if (list.includes(value)) return setError(t.help.recipients.errors.already_exists);
    try {
      await add.mutateAsync(value);
      setEmail("");
      setAdding(false);
    } catch (err) {
      setError(recipientError(err));
    }
  }

  async function onRemove(value: string) {
    setError(null);
    try {
      await remove.mutateAsync(value);
      setConfirming(null);
    } catch (err) {
      setError(recipientError(err));
    }
  }

  function closeForm() {
    setAdding(false);
    setEmail("");
    setError(null);
  }

  return (
    <div className="grid justify-items-end gap-1.5">
      <div className="flex flex-wrap items-center justify-end gap-1.5 rounded-xl border border-border bg-card py-1 pr-1 pl-3 shadow-xs">
        <span
          className="mr-1 inline-flex items-center gap-1.5 border-r border-border pr-2.5 text-sm font-semibold text-muted-foreground"
          title={t.help.recipients.hint}
        >
          <Mail className="size-4" />
          {t.help.recipients.label}
        </span>

        {isLoading ? (
          <span className="px-1 text-sm text-muted-foreground">{t.common.loading}</span>
        ) : list.length === 0 ? (
          <span className="rounded-full bg-warning-bg px-2.5 py-1 text-xs text-warning">
            {t.help.recipients.empty}
          </span>
        ) : (
          <ul className="flex flex-wrap items-center gap-1.5" aria-label={t.help.recipients.title}>
            {list.map((r) =>
              confirming === r ? (
                <li
                  key={r}
                  className="inline-flex items-center gap-2 rounded-full bg-destructive-bg py-1 pr-2 pl-3 text-sm text-destructive"
                >
                  <span>{t.help.recipients.confirmRemove.replace("{email}", r)}</span>
                  <button
                    type="button"
                    className="font-bold hover:underline"
                    disabled={remove.isPending}
                    onClick={() => onRemove(r)}
                  >
                    {t.help.recipients.confirmYes}
                  </button>
                  <button
                    type="button"
                    className="font-semibold hover:underline"
                    onClick={() => setConfirming(null)}
                  >
                    {t.help.recipients.confirmNo}
                  </button>
                </li>
              ) : (
                <li
                  key={r}
                  className="inline-flex items-center gap-0.5 rounded-full bg-muted py-0.5 pr-0.5 pl-3 text-sm"
                >
                  <span className="max-w-64 truncate">{r}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="rounded-full hover:text-destructive"
                    aria-label={t.help.recipients.remove.replace("{email}", r)}
                    disabled={onlyOne}
                    disabledReason={t.help.recipients.lastRecipient}
                    onClick={() => {
                      setError(null);
                      setConfirming(r);
                    }}
                  >
                    <X />
                  </Button>
                </li>
              ),
            )}
          </ul>
        )}

        {adding ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={onAdd}
            onKeyDown={(e) => e.key === "Escape" && closeForm()}
            noValidate
          >
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t.help.recipients.placeholder}
              aria-label={t.help.recipients.emailLabel}
              autoComplete="off"
              autoFocus
              className="h-8 w-56"
            />
            <Button type="submit" size="sm" disabled={add.isPending}>
              {t.help.recipients.add}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={closeForm}>
              {t.help.recipients.cancel}
            </Button>
          </form>
        ) : (
          list.length < MAX_RECIPIENTS && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-primary"
              onClick={() => {
                setError(null);
                setAdding(true);
              }}
            >
              <Plus />
              {t.help.recipients.openAdd}
            </Button>
          )
        )}
      </div>

      {error && (
        <p className="flex items-center gap-1.5 text-sm text-destructive" role="alert">
          <AlertTriangle className="size-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
