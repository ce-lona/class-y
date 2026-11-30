"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ChevronLeft, Copy, Mail, Paperclip, Reply } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CompanyBadge } from "@/components/app-shell/company-badge";
import { NoSearchResults, SearchInput } from "@/components/list-toolbar";
import { StatusPill } from "@/components/platform/compact";
import {
  useAddSupportNote,
  useSetSupportMessageAnswered,
  useSupportInbox,
  useSupportInboxCounts,
  useSupportNotes,
} from "@/hooks/useSupport";
import {
  isUndelivered,
  type SupportInboxCounts,
  type SupportInboxFilter,
  type SupportInboxState,
  type SupportMessage,
} from "@/lib/support";
import { fillTemplate, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { PILL_ACTIVE, PILL_ACTIVE_COUNT } from "@/lib/pillStyles";

export const SUPPORT_STATES: SupportInboxState[] = ["open", "answered", "all"];
const FILTERS: SupportInboxFilter[] = ["all", "question", "problem", "idea", "other", "undelivered"];

type Group = "today" | "yesterday" | "week" | "month" | "older";

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function groupOf(value: string, now: Date): Group {
  const day = startOfDay(new Date(value)).getTime();
  const today = startOfDay(now).getTime();
  const daysAgo = Math.round((today - day) / 86_400_000);
  if (daysAgo <= 0) return "today";
  if (daysAgo === 1) return "yesterday";
  if (daysAgo < 7) return "week";
  if (daysAgo < 31) return "month";
  return "older";
}

export function formatSupportTime(value: string, group: Group = groupOf(value, new Date())) {
  const d = new Date(value);
  const time = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  if (group === "today" || group === "yesterday") return time;
  if (group === "week") return `${d.toLocaleDateString("de-DE", { weekday: "short" })} ${time}`;
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatFull(value: string) {
  return new Date(value).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function filterCount(counts: SupportInboxCounts | undefined, filter: SupportInboxFilter) {
  return counts?.[filter];
}

/** Vorschau für Listen: Nachricht ohne Begrüßungszeile, Zeilenumbrüche als Leerzeichen. */
export function firstLine(text: string) {
  const withoutGreeting = text.replace(/^\s*(hallo|hi|hey|liebe[sr]?|guten (tag|morgen|abend))\b[^\n]*\n+/i, "");
  return (withoutGreeting.trim() ? withoutGreeting : text).replace(/\s+/g, " ").trim();
}

function senderLabel(m: SupportMessage) {
  return m.sender_name || m.sender_email || "–";
}

/** Rotes Warn-Icon für Nachrichten, die nicht per E-Mail angekommen sind. */
export function UndeliveredIcon({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 text-destructive", className)}
      title={t.platformAdmin.undelivered}
      aria-label={t.platformAdmin.undelivered}
      role="img"
    >
      <AlertTriangle className="size-[15px]" />
    </span>
  );
}

/** Offen / Beantwortet / Alle als Segment-Schalter (steht neben dem Seitentitel). */
export function SupportStateToggle({
  state,
  onChange,
}: {
  state: SupportInboxState;
  onChange: (next: SupportInboxState) => void;
}) {
  const { data: counts } = useSupportInboxCounts({ state, search: "" });
  return (
    <div
      role="group"
      aria-label={t.help.inbox.stateLabel}
      className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5"
    >
      {SUPPORT_STATES.map((s) => {
        const active = state === s;
        const n = s === "all" ? undefined : counts?.[s];
        return (
          <button
            key={s}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(s)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold whitespace-nowrap transition-colors",
              active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.help.inbox.states[s]}
            {n !== undefined && <span className="text-xs text-muted-foreground">{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Posteingang des Kontaktformulars: Themen-Pills und Suche über der geteilten Ansicht, links eine
 * einzeilige Liste (Seiten zu je 20, Häkchen zum Abhaken), rechts die Nachricht über die volle
 * Breite mit Absenderzeile, Verlauf (Nachricht, interne Notizen, beantwortet) und Notizfeld.
 */
export function SupportInbox({
  state,
  initialSelected,
}: {
  state: SupportInboxState;
  initialSelected?: string | null;
}) {
  const [filter, setFilter] = useState<SupportInboxFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialSelected ?? null);
  // Auf schmalen Bildschirmen: Liste oder Nachricht.
  const [showDetail, setShowDetail] = useState(!!initialSelected);
  const deferredSearch = useDeferredValue(search);

  const query = useMemo(
    () => ({ state, filter, search: deferredSearch }),
    [state, filter, deferredSearch],
  );
  const inbox = useSupportInbox(query);
  const { data: counts } = useSupportInboxCounts({ state, search: deferredSearch });

  const messages = useMemo(() => inbox.data?.pages.flat() ?? [], [inbox.data]);
  const total = filterCount(counts, filter);
  const filtered = filter !== "all" || deferredSearch.trim() !== "";
  const selected = messages.find((m) => m.id === selectedId) ?? messages[0] ?? null;

  const groups = useMemo(() => {
    const now = new Date();
    const out: { group: Group; items: SupportMessage[] }[] = [];
    for (const m of messages) {
      const group = groupOf(m.created_at, now);
      const last = out[out.length - 1];
      if (last?.group === group) last.items.push(m);
      else out.push({ group, items: [m] });
    }
    return out;
  }, [messages]);

  function resetFilters() {
    setFilter("all");
    setSearch("");
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <div role="group" aria-label={t.help.inbox.filterLabel} className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => {
            const n = filterCount(counts, f);
            if (f !== "all" && f !== filter && !n) return null;
            const selectedFilter = filter === f;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={selectedFilter}
                onClick={() => setFilter(selectedFilter && f !== "all" ? "all" : f)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-semibold whitespace-nowrap transition-colors",
                  selectedFilter
                    ? PILL_ACTIVE
                    : "border-border bg-card text-foreground/80 hover:border-muted-foreground",
                )}
              >
                {t.help.inbox.filters[f]}
                {n !== undefined && (
                  <span className={cn("font-bold tabular-nums", selectedFilter ? PILL_ACTIVE_COUNT : "text-muted-foreground")}>
                    {n}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t.platformAdmin.supportSearch}
          className="sm:ml-auto sm:w-64"
        />
      </div>

      <section
        className="grid overflow-hidden rounded-xl border border-border bg-card lg:h-[max(560px,calc(100dvh-220px))] lg:grid-cols-[minmax(320px,440px)_minmax(0,1fr)]"
        data-testid="support-inbox"
      >
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-col lg:border-r lg:border-border",
            showDetail && selected && "max-lg:hidden",
          )}
        >
          {inbox.isLoading ? (
            <p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>
          ) : inbox.isError ? (
            <p className="p-6 text-sm text-destructive">{t.common.error}</p>
          ) : messages.length === 0 ? (
            filtered ? (
              <NoSearchResults onReset={resetFilters} />
            ) : (
              <p className="p-10 text-center text-sm text-muted-foreground">
                {state === "open" && (counts?.answered ?? 0) > 0 ? t.help.inbox.allOpenDone : t.help.inbox.empty}
              </p>
            )
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto max-lg:max-h-[560px]" aria-label={t.help.inbox.title} role="list">
              {groups.map(({ group, items }) => (
                <div key={group} role="presentation">
                  <h3 className="sticky top-0 z-10 bg-card px-3 pt-2 pb-1 text-[11px] font-bold tracking-[0.06em] text-muted-foreground uppercase">
                    {t.help.inbox.groups[group]}
                  </h3>
                  {items.map((m) => (
                    <MessageRow
                      key={m.id}
                      message={m}
                      group={group}
                      selected={selected?.id === m.id}
                      onSelect={() => {
                        setSelectedId(m.id);
                        setShowDetail(true);
                      }}
                    />
                  ))}
                </div>
              ))}
              {(inbox.hasNextPage || (total ?? 0) > messages.length) && (
                <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-2.5 text-[13px]">
                  <span className="text-muted-foreground">
                    {t.help.inbox.shownOf
                      .replace("{shown}", String(messages.length))
                      .replace("{total}", String(total ?? messages.length))}
                  </span>
                  {inbox.hasNextPage && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={inbox.isFetchingNextPage}
                      onClick={() => inbox.fetchNextPage()}
                    >
                      {t.help.inbox.loadMore}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className={cn("min-h-0 min-w-0 overflow-y-auto", !(showDetail && selected) && "max-lg:hidden")}>
          {selected ? (
            <MessageDetail key={selected.id} message={selected} onBack={() => setShowDetail(false)} />
          ) : (
            messages.length > 0 && (
              <p className="m-auto p-10 text-center text-sm text-muted-foreground">{t.platformAdmin.pickMessage}</p>
            )
          )}
        </div>
      </section>
    </div>
  );
}

/** Häkchen zum Abhaken (bzw. Wiederöffnen) direkt in der Liste. */
function AnsweredToggle({ message: m }: { message: SupportMessage }) {
  const setAnswered = useSetSupportMessageAnswered();
  const answered = !!m.answered_at;
  const label = answered ? t.help.inbox.reopen : t.help.inbox.markAnswered;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={answered}
      disabled={setAnswered.isPending}
      onClick={() => setAnswered.mutate({ id: m.id, answered: !answered })}
      data-testid="support-row-toggle"
      className={cn(
        "relative z-10 grid size-[26px] shrink-0 place-items-center rounded-md border transition-colors disabled:opacity-60",
        answered
          ? "border-transparent bg-success-bg text-success hover:bg-muted hover:text-muted-foreground"
          : "border-border bg-card text-muted-foreground hover:border-success hover:bg-success-bg hover:text-success",
      )}
    >
      <Check className="size-3.5" />
    </button>
  );
}

function MessageRow({
  message: m,
  group,
  selected,
  onSelect,
}: {
  message: SupportMessage;
  group: Group;
  selected: boolean;
  onSelect: () => void;
}) {
  const answered = !!m.answered_at;
  return (
    <div
      role="listitem"
      data-testid="support-message"
      className={cn(
        "relative flex items-center gap-2 border-b border-l-3 border-b-border/60 border-l-transparent py-1.5 pr-3 pl-2.5 text-[13.5px] transition-colors hover:bg-muted/50",
        selected && "border-l-primary bg-accent hover:bg-accent",
      )}
    >
      <span
        aria-hidden="true"
        className={cn("size-[7px] shrink-0 rounded-full", answered ? "bg-border" : "bg-warning")}
      />
      {m.company_id && m.company_name ? (
        <CompanyBadge id={m.company_id} name={m.company_name} className="size-[22px] rounded-md text-[10px]" />
      ) : (
        <span aria-hidden="true" className="size-[22px] shrink-0" />
      )}
      <button
        type="button"
        aria-current={selected || undefined}
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2 text-left after:absolute after:inset-0"
      >
        <span
          className={cn(
            "max-w-[150px] shrink-0 truncate",
            answered ? "font-medium text-muted-foreground" : "font-bold",
          )}
        >
          {senderLabel(m)}
        </span>
        <span className="min-w-0 truncate text-[13px] text-muted-foreground">
          {t.help.inbox.filters[m.topic]} · {firstLine(m.message)}
        </span>
      </button>
      {isUndelivered(m.mail_status) && <UndeliveredIcon className="relative z-10" />}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums" title={formatFull(m.created_at)}>
        {formatSupportTime(m.created_at, group)}
      </span>
      <AnsweredToggle message={m} />
    </div>
  );
}

function CopyEmail({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(id);
  }, [copied]);
  const label = copied ? t.platformAdmin.copied : t.platformAdmin.copyEmail;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        navigator.clipboard?.writeText(email).then(() => setCopied(true), () => undefined);
      }}
      className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </button>
  );
}

function MessageDetail({ message: m, onBack }: { message: SupportMessage; onBack: () => void }) {
  const setAnswered = useSetSupportMessageAnswered();
  const { data: notes } = useSupportNotes(m.id);
  const answered = !!m.answered_at;
  const undelivered = isUndelivered(m.mail_status);
  const subject = t.help.inbox.replySubject.replace("{topic}", t.help.contact.topics[m.topic]);
  const D = t.platformAdmin;
  const name = senderLabel(m);

  // Verlauf: Notizen und „beantwortet“ nach Zeit, nach der Nachricht.
  const events = useMemo(() => {
    const list: ({ kind: "note"; at: string; id: string; body: string; author: string | null } | { kind: "answered"; at: string })[] =
      (notes ?? []).map((n) => ({ kind: "note", at: n.created_at, id: n.id, body: n.body, author: n.author_name }));
    if (m.answered_at) list.push({ kind: "answered", at: m.answered_at });
    return list.sort((a, b) => a.at.localeCompare(b.at));
  }, [notes, m.answered_at]);

  return (
    <article className="flex flex-col" aria-label={t.help.contact.topics[m.topic]} data-testid="support-detail">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border/60 bg-card px-4 py-2.5 sm:px-5">
        <Button type="button" variant="ghost" size="sm" className="lg:hidden" onClick={onBack}>
          <ChevronLeft />
          {D.allMessages}
        </Button>
        <h2 className="min-w-0 truncate font-heading text-base font-bold">{t.help.contact.topics[m.topic]}</h2>
        {answered ? (
          <StatusPill tone="ok">{t.help.inbox.answered}</StatusPill>
        ) : (
          <StatusPill tone="warn">{t.help.inbox.states.open}</StatusPill>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={setAnswered.isPending}
            onClick={() => setAnswered.mutate({ id: m.id, answered: !answered })}
          >
            {!answered && <Check />}
            {answered ? t.help.inbox.reopen : t.help.inbox.markAnswered}
          </Button>
          {m.sender_email && (
            <a
              href={`mailto:${m.sender_email}?subject=${encodeURIComponent(subject)}`}
              title={D.replyHint}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[0.8125rem] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Reply className="size-3.5" />
              {D.reply}
            </a>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-b border-border/60 bg-muted/35 px-4 py-2 text-[13px] text-muted-foreground sm:px-5">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="grid size-[22px] shrink-0 place-items-center rounded-full bg-muted text-[10px] font-bold text-foreground"
          >
            {getInitials(m.sender_name ?? "", m.sender_email ?? "?")}
          </span>
          <b className="truncate text-foreground">{name}</b>· {t.help.roles[m.role]}
        </span>
        {m.company_id && m.company_name && (
          <span className="inline-flex items-center gap-1.5">
            <CompanyBadge id={m.company_id} name={m.company_name} className="size-[22px] rounded-md text-[10px]" />
            <Link
              href={`/companies/${m.company_id}`}
              title={D.openCompany}
              className="font-semibold text-foreground hover:text-primary"
            >
              {m.company_name}
            </Link>
            {m.company_count > 1 && <span>{fillTemplate(D.moreCompanies, { count: m.company_count - 1 })}</span>}
          </span>
        )}
        {m.sender_email && (
          <span className="inline-flex items-center gap-1">
            <span className="rounded bg-muted px-1.5 py-px font-mono text-[12.5px] text-foreground select-all">
              {m.sender_email}
            </span>
            <CopyEmail email={m.sender_email} />
          </span>
        )}
        <span
          className={cn("inline-flex items-center gap-1.5", undelivered && "text-destructive")}
          title={t.help.inbox.status[m.mail_status]}
        >
          {undelivered ? <AlertTriangle className="size-3.5" /> : <Mail className="size-3.5" />}
          {D.delivery[m.mail_status]}
        </span>
      </div>

      <div className="flex flex-col gap-2.5 px-4 pt-3.5 pb-5 sm:px-5">
        <div className="rounded-[10px] bg-muted px-3.5 py-2.5 text-sm">
          <div className="mb-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted-foreground">
            <b className="text-[13px] text-foreground">{name}</b>
            <span>
              {[t.help.roles[m.role], m.company_name].filter(Boolean).join(" · ")}
            </span>
            <span className="ml-auto tabular-nums">{formatFull(m.created_at)}</span>
          </div>
          <p className="whitespace-pre-wrap">{m.message}</p>
          {m.attachment_name && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Paperclip className="size-3.5" />
              {t.help.inbox.attachment}
            </p>
          )}
        </div>

        {events.map((e) =>
          e.kind === "note" ? (
            <div
              key={e.id}
              data-testid="support-note"
              className="ml-[min(48px,6%)] rounded-[10px] border border-dashed border-note/45 bg-note-bg px-3.5 py-2.5 text-sm"
            >
              <div className="mb-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted-foreground">
                <b className="text-[13px] text-note">{D.note.title}</b>
                {e.author && <span>{e.author}</span>}
                <span className="ml-auto tabular-nums">{formatFull(e.at)}</span>
              </div>
              <p className="whitespace-pre-wrap">{e.body}</p>
            </div>
          ) : (
            <p
              key="answered"
              className="flex items-center gap-2 px-3.5 text-[12.5px] text-muted-foreground before:flex-1 before:border-t before:border-border/60 after:flex-1 after:border-t after:border-border/60"
            >
              {m.answered_by_name
                ? fillTemplate(D.answeredEventBy, { name: m.answered_by_name, date: formatFull(e.at) })
                : fillTemplate(D.answeredEvent, { date: formatFull(e.at) })}
            </p>
          ),
        )}

        <NoteComposer messageId={m.id} senderFirstName={m.sender_name?.split(" ")[0] ?? null} />
      </div>
    </article>
  );
}

function NoteComposer({ messageId, senderFirstName }: { messageId: string; senderFirstName: string | null }) {
  const addNote = useAddSupportNote();
  const [body, setBody] = useState("");
  const D = t.platformAdmin.note;
  const empty = body.trim() === "";

  function save() {
    if (empty) return;
    addNote.mutate({ messageId, body }, { onSuccess: () => setBody("") });
  }

  return (
    <div className="overflow-hidden rounded-[10px] border border-border bg-card focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/15">
      <div className="flex flex-wrap items-center gap-x-2 px-3.5 pt-2 text-[12.5px]">
        <b className="text-note">{D.title}</b>
        <span className="text-muted-foreground">
          {senderFirstName ? fillTemplate(D.hint, { name: senderFirstName }) : D.hintNoName}
        </span>
      </div>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
        }}
        placeholder={D.placeholder}
        aria-label={D.title}
        maxLength={5000}
        rows={3}
        className="block min-h-[76px] w-full resize-y bg-transparent px-3.5 py-2 text-sm outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center gap-2 border-t border-border/60 px-2.5 py-1.5">
        {addNote.isError && <p className="text-[13px] text-destructive">{D.error}</p>}
        <Button
          type="button"
          size="sm"
          className="ml-auto"
          disabled={empty || addNote.isPending}
          disabledReason={empty ? D.empty : null}
          onClick={save}
        >
          {D.save}
        </Button>
      </div>
    </div>
  );
}
