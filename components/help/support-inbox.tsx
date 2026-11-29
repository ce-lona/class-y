"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { AlertCircle, Check, Inbox, Mail, Paperclip, Reply, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NoSearchResults, SearchInput } from "@/components/list-toolbar";
import {
  useSetSupportMessageAnswered,
  useSupportInbox,
  useSupportInboxCounts,
} from "@/hooks/useSupport";
import {
  isUndelivered,
  type SupportInboxCounts,
  type SupportInboxFilter,
  type SupportInboxState,
  type SupportMessage,
} from "@/lib/support";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const STATES: SupportInboxState[] = ["open", "answered", "all"];
const FILTERS: SupportInboxFilter[] = ["all", "undelivered", "question", "problem", "idea", "other"];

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

function formatTime(value: string, group: Group) {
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

/** Posteingang des Kontaktformulars: offen/beantwortet, Filter, Suche, Seiten zu je 20. */
export function SupportInbox() {
  const [state, setState] = useState<SupportInboxState>("open");
  const [filter, setFilter] = useState<SupportInboxFilter>("all");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);

  const query = useMemo(
    () => ({ state, filter, search: deferredSearch }),
    [state, filter, deferredSearch],
  );
  const inbox = useSupportInbox(query);
  const { data: counts } = useSupportInboxCounts({ state, search: deferredSearch });

  const messages = useMemo(() => inbox.data?.pages.flat() ?? [], [inbox.data]);
  const total = filterCount(counts, filter);
  const undeliveredOpen = counts?.undelivered_open ?? 0;
  const filtered = filter !== "all" || deferredSearch.trim() !== "";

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
    <section className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      <div className="grid gap-3 border-b border-border p-5 sm:px-6">
        <div>
          <h2 className="flex items-center gap-2 font-heading text-lg font-bold">
            <Inbox className="size-5 text-primary" />
            {t.help.inbox.title}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{t.help.inbox.hint}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 xl:flex-nowrap">
          <div className="flex flex-wrap items-center gap-2.5 xl:flex-nowrap">
            <div
              role="group"
              aria-label={t.help.inbox.stateLabel}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5"
            >
              {STATES.map((s) => {
                const active = state === s;
                const n = s === "all" ? undefined : counts?.[s];
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setState(s)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold whitespace-nowrap transition-colors",
                      active
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.help.inbox.states[s]}
                    {n !== undefined && <span className="text-xs text-muted-foreground">{n}</span>}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label={t.help.inbox.filterLabel}
              className="flex flex-wrap items-center gap-1.5 xl:flex-nowrap"
            >
              {FILTERS.map((f) => {
                const n = filterCount(counts, f);
                if (f !== "all" && f !== filter && !n) return null;
                const selected = filter === f;
                return (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFilter(selected && f !== "all" ? "all" : f)}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {t.help.inbox.filters[f]}
                    {n !== undefined && (
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[11px] leading-none",
                          selected ? "bg-primary-foreground/20" : "bg-muted text-foreground",
                        )}
                      >
                        {n}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <SearchInput value={search} onChange={setSearch} className="sm:w-60 xl:shrink" />
        </div>

        {undeliveredOpen > 0 && (
          <div className="flex items-center gap-2.5 rounded-lg bg-destructive-bg px-3 py-2 text-sm text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <p className="min-w-0 flex-1">
              <span className="font-semibold">
                {undeliveredOpen === 1
                  ? t.help.inbox.undeliveredOne
                  : t.help.inbox.undeliveredMany.replace("{count}", String(undeliveredOpen))}
              </span>{" "}
              {t.help.inbox.undeliveredRest}
            </p>
            <button
              type="button"
              className="shrink-0 font-bold underline-offset-2 hover:underline"
              onClick={() => {
                if (filter === "undelivered") setFilter("all");
                else {
                  setState("open");
                  setFilter("undelivered");
                }
              }}
            >
              {filter === "undelivered" ? t.help.inbox.undeliveredShowAll : t.help.inbox.undeliveredShow}
            </button>
          </div>
        )}
      </div>

      <div className="bg-muted/40 px-3 pt-1 pb-3 sm:px-4">
        {inbox.isLoading ? (
          <p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>
        ) : inbox.isError ? (
          <p className="p-6 text-sm text-destructive">{t.common.error}</p>
        ) : messages.length === 0 ? (
          filtered ? (
            <NoSearchResults onReset={resetFilters} />
          ) : (
            <p className="p-10 text-center text-sm text-muted-foreground">
              {state === "open" && (counts?.answered ?? 0) > 0
                ? t.help.inbox.allOpenDone
                : t.help.inbox.empty}
            </p>
          )
        ) : (
          groups.map(({ group, items }) => (
            <div key={group}>
              <h3 className="px-1 pt-4 pb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">
                {t.help.inbox.groups[group]}
              </h3>
              <ul className="grid gap-2.5">
                {items.map((m) => (
                  <InboxMessage key={m.id} message={m} group={group} />
                ))}
              </ul>
            </div>
          ))
        )}
      </div>

      {messages.length > 0 && (inbox.hasNextPage || (total ?? 0) > messages.length) && (
        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-2.5 text-sm sm:px-6">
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
    </section>
  );
}

function InboxMessage({ message: m, group }: { message: SupportMessage; group: Group }) {
  const [open, setOpen] = useState(false);
  const setAnswered = useSetSupportMessageAnswered();
  const answered = !!m.answered_at;
  const undelivered = isUndelivered(m.mail_status);
  const status = t.help.inbox.status[m.mail_status];
  const role = t.help.roles[m.role];
  const subject = t.help.inbox.replySubject.replace("{topic}", t.help.contact.topics[m.topic]);

  return (
    <li
      className={cn(
        "grid gap-1.5 rounded-xl border border-border bg-card px-4 py-3 transition-shadow hover:shadow-xs",
        undelivered && !answered && "border-l-3 border-l-destructive",
        answered && "bg-card/60",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 sm:flex-nowrap">
        <p className="min-w-0 truncate text-sm">
          <span className={cn("font-semibold", answered && "text-muted-foreground")}>
            {m.sender_name || m.sender_email || "–"}
          </span>
          {m.sender_name && m.sender_email && (
            <span className="ml-2 text-xs text-muted-foreground">{m.sender_email}</span>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Badge variant="secondary">{t.help.contact.topics[m.topic]}</Badge>
          <Badge variant="outline" title={t.help.inbox.roleTitle.replace("{role}", role)}>
            <User />
            {role}
          </Badge>
          {undelivered ? (
            <Badge
              className={cn(
                m.mail_status === "failed"
                  ? "bg-destructive-bg text-destructive"
                  : "bg-warning-bg text-warning",
              )}
            >
              <AlertCircle />
              {status}
            </Badge>
          ) : (
            <span
              title={status}
              aria-label={status}
              role="img"
              className={cn(
                "inline-grid h-5 w-6 place-items-center rounded-full",
                m.mail_status === "sent"
                  ? "bg-success-bg text-success"
                  : "bg-muted text-muted-foreground",
              )}
            >
              <Mail className="size-3.5" />
            </span>
          )}
        </div>
        <span
          className="ml-auto shrink-0 text-xs text-muted-foreground"
          title={formatFull(m.created_at)}
        >
          {formatTime(m.created_at, group)}
        </span>
        <button
          type="button"
          aria-pressed={answered}
          aria-label={answered ? t.help.inbox.reopen : t.help.inbox.markAnswered}
          title={
            answered
              ? `${t.help.inbox.answered} · ${formatFull(m.answered_at!)} · ${t.help.inbox.reopen}`
              : t.help.inbox.markAnswered
          }
          disabled={setAnswered.isPending}
          onClick={() => setAnswered.mutate({ id: m.id, answered: !answered })}
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-50",
            answered
              ? "border-success bg-success text-white hover:opacity-85"
              : "border-border bg-card text-muted-foreground hover:border-success hover:bg-success-bg hover:text-success",
          )}
        >
          <Check className="size-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(
          "text-left text-sm whitespace-pre-wrap",
          !open && "line-clamp-2",
          answered && "text-muted-foreground",
        )}
      >
        {m.message}
      </button>

      {m.attachment_name && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Paperclip className="size-3.5" />
          {t.help.inbox.attachment}
        </p>
      )}

      {open && m.sender_email && (
        <div className="pt-1">
          <a
            href={`mailto:${m.sender_email}?subject=${encodeURIComponent(subject)}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[0.8125rem] font-semibold text-primary-foreground hover:bg-primary/90"
          >
            <Reply className="size-3.5" />
            {t.help.inbox.reply}
          </a>
        </div>
      )}
    </li>
  );
}
