"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy, Link2, Receipt, Send, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { matchesSearch, NoSearchResults, SearchInput } from "@/components/list-toolbar";
import {
  useCompanyBookkeepers,
  useInviteBookkeeper,
  useRegenerateBookkeeperLink,
  useRemoveBookkeeper,
} from "@/hooks/useBookkeepers";
import type { CompanyBookkeeper } from "@/lib/bookkeepers";
import { fillTemplate, formatDateDE, getInitials } from "@/lib/format";
import { t } from "@/i18n/de";

const B = t.bookkeepers;

/** Einladungslink mit Kopier-Knopf; der Admin gibt ihn selbst weiter (keine automatische Mail). */
function InviteLinkBox({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Zwischenablage nicht verfügbar: Link bleibt markierbar im Feld.
    }
  }
  return (
    <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3.5" data-testid="bookkeeper-invite-link">
      <p className="flex items-center gap-1.5 text-xs font-bold">
        <Link2 className="size-3.5" />
        {B.linkTitle}
      </p>
      <Input readOnly value={link} aria-label={B.linkTitle} onFocus={(e) => e.currentTarget.select()} />
      <p className="text-xs text-muted-foreground">{B.linkHint}</p>
      <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={copy}>
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        <span>{copied ? B.copied : B.copy}</span>
      </Button>
    </div>
  );
}

/**
 * Drawer „Buchhaltung hinzufügen“: Name, E-Mail, Checkbox „Einladungs-Mail jetzt senden“
 * (standardmäßig aus). Ohne Mail zeigt der Drawer danach den Einladungslink zum Kopieren.
 */
export function BookkeeperInviteDrawer({
  open,
  onClose,
  companyId,
  title,
  roleSwitcher,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  companyId: string;
  title?: string;
  /** Rollenwahl aus „Person hinzufügen“ (Team-Seite). */
  roleSwitcher?: ReactNode;
  /** Erfolgsmeldung für die Seite. */
  onDone?: (message: string) => void;
}) {
  const invite = useInviteBookkeeper(companyId);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sendEmail, setSendEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  function close() {
    setName("");
    setEmail("");
    setSendEmail(false);
    setError(null);
    setLink(null);
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!trimmed) {
      setError(t.auth.emailRequired);
      return;
    }
    try {
      const result = await invite.mutateAsync({ email: trimmed, sendEmail, fullName: name });
      if (result.invite_link) {
        setLink(result.invite_link);
        onDone?.(B.added);
        return;
      }
      onDone?.(result.email_sent ? B.invitedByMail : result.invited ? B.added : B.addedExisting);
      close();
    } catch (err) {
      console.error(err);
      setError(B.error);
    }
  }

  return (
    <Drawer open={open} onClose={close} title={title ?? B.invite} description={B.inviteHint}>
      {link ? (
        <div className="space-y-4">
          <InviteLinkBox link={link} />
          <div className="flex border-t border-border pt-4">
            <Button type="button" className="flex-1" onClick={close}>
              {t.common.close}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {roleSwitcher}
          <form onSubmit={submit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="bookkeeper-name">{t.team.fullName}</Label>
              <Input
                id="bookkeeper-name"
                autoComplete="off"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t.team.fullNameHint}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bookkeeper-email">{t.contracts.email}</Label>
              <Input
                id="bookkeeper-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1 rounded-xl border border-border bg-muted/35 p-3.5">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                />
                {B.sendEmail}
              </label>
              <p className="text-xs text-muted-foreground">{B.sendEmailHint}</p>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex items-center gap-2 border-t border-border pt-4">
              <Button type="submit" disabled={invite.isPending} className="flex-1 gap-1.5">
                {sendEmail ? <Send className="size-4" /> : <UserPlus className="size-4" />}
                <span>{B.inviteButton}</span>
              </Button>
              <Button type="button" variant="outline" onClick={close}>
                {t.common.cancel}
              </Button>
            </div>
          </form>
        </>
      )}
    </Drawer>
  );
}

function BookkeeperCard({ companyId, person }: { companyId: string; person: CompanyBookkeeper }) {
  const regenerate = useRegenerateBookkeeperLink(companyId);
  const remove = useRemoveBookkeeper(companyId);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = person.full_name || person.email;

  async function onRegenerate() {
    setError(null);
    try {
      setLink(await regenerate.mutateAsync(person.email));
    } catch (err) {
      console.error(err);
      setError(err instanceof Error && err.message === "already_confirmed" ? B.errorAlreadyConfirmed : B.error);
    }
  }

  async function onRemove() {
    if (!window.confirm(fillTemplate(B.removeConfirm, { name: label }))) return;
    setError(null);
    try {
      await remove.mutateAsync(person.user_id);
    } catch (err) {
      console.error(err);
      setError(B.error);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="bookkeeper-card">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success-bg text-xs font-bold text-success">
          {getInitials(person.full_name, person.email)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{label}</p>
          {person.full_name && <p className="truncate text-xs text-muted-foreground">{person.email}</p>}
          <p className="mt-0.5 text-xs text-muted-foreground">
            {person.confirmed ? B.active : B.pending}
            {" · "}
            {fillTemplate(B.addedAt, { date: formatDateDE(person.created_at.slice(0, 10)) })}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {!person.confirmed && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={regenerate.isPending}
            onClick={onRegenerate}
            title={B.regenerateHint}
          >
            <Link2 className="size-3.5" />
            <span>{B.regenerate}</span>
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 text-destructive"
          disabled={remove.isPending}
          onClick={onRemove}
        >
          <Trash2 className="size-3.5" />
          <span>{B.remove}</span>
        </Button>
      </div>
      {link && <InviteLinkBox link={link} />}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Bereich „Buchhaltung“ im Team-Tab (nur Company-/Plattform-Admins). */
export function BookkeepersPanel({ companyId }: { companyId: string }) {
  const { data: bookkeepers, isLoading, isError } = useCompanyBookkeepers(companyId);
  const [search, setSearch] = useState("");

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  if (isError) return <p className="text-sm text-destructive">{t.team.loadError}</p>;

  if (!bookkeepers || bookkeepers.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border bg-card p-10 text-center">
        <Receipt className="size-8 text-muted-foreground/40" />
        <p className="max-w-md text-sm text-muted-foreground">{B.empty}</p>
      </div>
    );
  }

  const list = bookkeepers.filter((b) => matchesSearch(search, b.full_name, b.email));

  return (
    <div className="space-y-3">
      <div className="flex rounded-xl border border-border bg-card p-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t.team.searchPlaceholder}
          className="sm:ml-auto"
        />
      </div>
      {list.length === 0 ? (
        <div className="rounded-xl border border-border bg-card">
          <NoSearchResults onReset={() => setSearch("")} />
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((person) => (
            <BookkeeperCard key={person.user_id} companyId={companyId} person={person} />
          ))}
        </div>
      )}
    </div>
  );
}
