"use client";

import { useState } from "react";
import { AlertTriangle, Inbox, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HeadingCount, MiniCard, rowClass } from "@/components/platform/compact";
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

/** Plattform-Einstellungen: Adressen, an die das Kontaktformular jede Nachricht schickt. */
export function SupportRecipientsCard() {
  const R = t.help.recipients;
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
    if (!EMAIL_RE.test(value)) return setError(R.errors.invalid_email);
    if (list.includes(value)) return setError(R.errors.already_exists);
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
    <MiniCard
      icon={Inbox}
      title={R.title}
      meta={list.length > 0 ? <HeadingCount value={list.length} /> : undefined}
      testId="support-recipients"
      action={
        !adding &&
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
            {R.openAdd}
          </Button>
        )
      }
    >
      <p className="mb-1 text-[12.5px] text-muted-foreground">{t.platformAdmin.recipientsHint}</p>
      {isLoading ? (
        <p className="py-2 text-muted-foreground">{t.common.loading}</p>
      ) : list.length === 0 ? (
        <p className="my-1 rounded-md bg-warning-bg px-2.5 py-1.5 text-[12.5px] text-warning">{R.empty}</p>
      ) : (
        <ul aria-label={R.title}>
          {list.map((r) => (
            <li key={r} className={rowClass}>
              {confirming !== r && <span className="min-w-0 truncate font-mono text-[13px]">{r}</span>}
              {confirming === r ? (
                // Bestätigung nennt die Adresse selbst und bricht um, statt in die Nachbarspalte zu laufen.
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-[13px] text-destructive">
                  <span className="min-w-0 break-all">{R.confirmRemove.replace("{email}", r)}</span>
                  <button
                    type="button"
                    className="font-bold hover:underline"
                    disabled={remove.isPending}
                    onClick={() => onRemove(r)}
                  >
                    {R.confirmYes}
                  </button>
                  <button type="button" className="font-semibold hover:underline" onClick={() => setConfirming(null)}>
                    {R.confirmNo}
                  </button>
                </span>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label={R.remove.replace("{email}", r)}
                  disabled={onlyOne}
                  disabledReason={R.lastRecipient}
                  onClick={() => {
                    setError(null);
                    setConfirming(r);
                  }}
                >
                  {t.platformAdmin.remove}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <form
          className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3"
          onSubmit={onAdd}
          onKeyDown={(e) => e.key === "Escape" && closeForm()}
          noValidate
        >
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={R.placeholder}
            aria-label={R.emailLabel}
            autoComplete="off"
            autoFocus
            className="h-8 min-w-0 flex-1"
          />
          <Button type="submit" size="sm" disabled={add.isPending}>
            {R.add}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={closeForm}>
            {R.cancel}
          </Button>
        </form>
      )}

      {error && (
        <p className="mt-2 flex items-center gap-1.5 text-sm text-destructive" role="alert">
          <AlertTriangle className="size-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </MiniCard>
  );
}
