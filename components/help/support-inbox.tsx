"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { AlertCircle, ChevronLeft, Paperclip, Reply } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoSearchResults, SearchInput } from "@/components/list-toolbar";
import { StatusPill } from "@/components/platform/compact";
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

export const SUPPORT_STATES: SupportInboxState[] = ["open", "answered", "all"];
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

/** Erste Zeile der Nachricht als Vorschau. */
export function firstLine(text: string) {
  return text.split("\n").find((l) => l.trim()) ?? "";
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
 * Posteingang des Kontaktformulars wie im Mailprogramm: Themen-Pills und Suche über der geteilten
 * Ansicht, links die Liste (Seiten zu je 20), rechts die gewählte Nachricht.
 */
export function SupportInbox({
  state,
  onStateChange,
  initialSelected,
}: {
  state: SupportInboxState;
  onStateChange: (next: SupportInboxState) => void;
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
  const undeliveredOpen = counts?.undelivered_open ?? 0;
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
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card text-foreground/80 hover:border-muted-foreground",
                )}
              >
                {t.help.inbox.filters[f]}
                {n !== undefined && (
                  <span className={cn("font-bold tabular-nums", selectedFilter ? "text-background/75" : "text-muted-foreground")}>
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
                onStateChange("open");
                setFilter("undelivered");
              }
            }}
          >
            {filter === "undelivered" ? t.help.inbox.undeliveredShowAll : t.help.inbox.undeliveredShow}
          </button>
        </div>
      )}

      <section
        className="grid min-h-[560px] overflow-hidden rounded-xl border border-border bg-card lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]"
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
            <div className="max-h-[680px] overflow-y-auto" aria-label={t.help.inbox.title} role="list">
              {groups.map(({ group, items }) => (
                <div key={group} role="presentation">
                  <h3 className="px-3.5 pt-2.5 pb-1 text-[11.5px] font-bold tracking-[0.06em] text-muted-foreground uppercase">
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
                <div className="flex items-center justify-between gap-3 border-t border-border px-3.5 py-2.5 text-[13px]">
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

        <div className={cn("min-w-0", !(showDetail && selected) && "max-lg:hidden")}>
          {selected ? (
            <MessageDetail message={selected} onBack={() => setShowDetail(false)} />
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
  const undelivered = isUndelivered(m.mail_status);
  return (
    <button
      type="button"
      role="listitem"
      aria-current={selected || undefined}
      onClick={onSelect}
      data-testid="support-message"
      className={cn(
        "block w-full border-b border-l-3 border-b-border/60 border-l-transparent px-3.5 py-2 text-left transition-colors hover:bg-muted/50",
        selected && "border-l-primary bg-accent hover:bg-accent",
      )}
    >
      <span className="flex items-baseline gap-2">
        <span className={cn("min-w-0 truncate", answered ? "font-medium text-muted-foreground" : "font-bold")}>
          {m.sender_name || m.sender_email || "–"}
        </span>
        {undelivered && !answered && (
          <span
            className="shrink-0 rounded-md border border-border px-1.5 text-[11px] font-semibold text-muted-foreground"
            title={t.help.inbox.status[m.mail_status]}
          >
            {t.platformAdmin.onlyHere}
          </span>
        )}
        <span className="ml-auto shrink-0 text-[12.5px] text-muted-foreground" title={formatFull(m.created_at)}>
          {formatSupportTime(m.created_at, group)}
        </span>
      </span>
      <span className="block truncate text-[13px] text-muted-foreground">
        {t.help.inbox.filters[m.topic]} · {firstLine(m.message)}
      </span>
    </button>
  );
}

function MessageDetail({ message: m, onBack }: { message: SupportMessage; onBack: () => void }) {
  const setAnswered = useSetSupportMessageAnswered();
  const answered = !!m.answered_at;
  const undelivered = isUndelivered(m.mail_status);
  const subject = t.help.inbox.replySubject.replace("{topic}", t.help.contact.topics[m.topic]);
  const D = t.platformAdmin;

  return (
    <article
      className="flex flex-col gap-3.5 px-5 py-4 sm:px-6"
      aria-label={t.help.contact.topics[m.topic]}
      data-testid="support-detail"
    >
      <Button type="button" variant="ghost" size="sm" className="self-start lg:hidden" onClick={onBack}>
        <ChevronLeft />
        {D.allMessages}
      </Button>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2 className="truncate font-heading text-lg font-bold">{t.help.contact.topics[m.topic]}</h2>
          {answered ? (
            <StatusPill tone="ok">{t.help.inbox.answered}</StatusPill>
          ) : (
            <StatusPill tone="warn">{t.help.inbox.states.open}</StatusPill>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={setAnswered.isPending}
            onClick={() => setAnswered.mutate({ id: m.id, answered: !answered })}
          >
            {answered ? t.help.inbox.reopen : t.help.inbox.markAnswered}
          </Button>
          {m.sender_email && (
            <a
              href={`mailto:${m.sender_email}?subject=${encodeURIComponent(subject)}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[0.8125rem] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Reply className="size-3.5" />
              {D.reply}
            </a>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-1 text-[13.5px]">
        <dt className="text-muted-foreground">{D.from}</dt>
        <dd>
          <b>{m.sender_name || "–"}</b> · {t.help.roles[m.role]}
        </dd>
        <dt className="text-muted-foreground">{D.email}</dt>
        <dd>
          {m.sender_email ? (
            <span className="rounded bg-muted px-1.5 py-px font-mono text-[13px] select-all">{m.sender_email}</span>
          ) : (
            "–"
          )}
        </dd>
        <dt className="text-muted-foreground">{D.received}</dt>
        <dd className="tabular-nums">{formatFull(m.created_at)}</dd>
        <dt className="text-muted-foreground">{D.delivery}</dt>
        <dd className={cn(undelivered && !answered && "text-destructive")}>
          {undelivered ? D.deliveryOnlyHere : t.help.inbox.status[m.mail_status]}
        </dd>
        {answered && (
          <>
            <dt className="text-muted-foreground">{t.help.inbox.answered}</dt>
            <dd className="tabular-nums">{formatFull(m.answered_at!)}</dd>
          </>
        )}
      </dl>

      <div className="max-w-[68ch] rounded-[10px] bg-muted px-4 py-3.5 text-sm whitespace-pre-wrap">{m.message}</div>

      {m.attachment_name && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Paperclip className="size-3.5" />
          {t.help.inbox.attachment}
        </p>
      )}
    </article>
  );
}
