"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, Mail, Paperclip, Reply } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { CompanyBadge } from "@/components/app-shell/company-badge";
import { matchesSearch } from "@/components/list-toolbar";
import {
  ColumnFilter,
  FilterBar,
  ListAvatar,
  ListCell,
  ListEmptyRow,
  ListRow,
  ListTable,
  ListTh,
  ReviewButton,
  ReviewCard,
  ReviewMeta,
  ReviewRow,
  reviewLinkClass,
  useListFilters,
} from "@/components/list-page";
import { HintBadge, StatusTag } from "@/components/status-tag";
import { StatusPill } from "@/components/platform/compact";
import {
  useAddSupportNote,
  useAllSupportMessages,
  useSetSupportMessageAnswered,
  useSupportNotes,
} from "@/hooks/useSupport";
import type { HelpRole } from "@/hooks/useWorkspace";
import { isUndelivered, type SupportMessage, type SupportTopic } from "@/lib/support";
import type { FilterColumn, FilterPreset, TagColor } from "@/lib/listFilters";
import { fillTemplate, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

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

const TOPIC_COLOR: Record<SupportTopic, TagColor> = {
  question: "lavender",
  problem: "coral",
  idea: "sage",
  other: "gray",
};
const TOPICS: SupportTopic[] = ["question", "problem", "idea", "other"];
const ROLE_COLOR: Record<HelpRole, TagColor> = {
  admin: "petrol",
  coordinator: "sky",
  bookkeeper: "rose",
  trainer: "lavender",
  platform: "gray",
};
const ROLES: HelpRole[] = ["admin", "coordinator", "bookkeeper", "trainer", "platform"];
type SupportStatus = "open" | "answered";
const STATUS_COLOR: Record<SupportStatus, TagColor> = { open: "sand", answered: "sage" };

function replyHref(m: SupportMessage) {
  const subject = t.help.inbox.replySubject.replace("{topic}", t.help.contact.topics[m.topic]);
  return m.sender_email ? `mailto:${m.sender_email}?subject=${encodeURIComponent(subject)}` : null;
}

/**
 * Support im Listen-Schema: Prüf-Card für offene Nachrichten, die nicht per E-Mail zugestellt wurden,
 * Status-Pills Offen/Beantwortet (ersetzen die Reiter), Spaltenfilter Von (Rolle), Kategorie und
 * Status. Alle Nachrichten liegen im Client; Klick öffnet die Nachricht im Seitenpanel (Verlauf,
 * interne Notizen, beantwortet markieren). `initialSelected` (?m=<id>) öffnet eine Nachricht direkt.
 */
export function SupportInbox({ initialSelected }: { initialSelected?: string | null }) {
  const L = t.listSchema.support;
  const { data, isLoading, isError } = useAllSupportMessages();
  const setAnswered = useSetSupportMessageAnswered();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialSelected ?? null);

  const messages = useMemo(() => data ?? [], [data]);
  const searched = messages.filter((m) =>
    matchesSearch(search, m.sender_name, m.sender_email, m.message, m.company_name),
  );
  const statusLabel: Record<SupportStatus, string> = { open: L.open, answered: L.answered };
  const columns: FilterColumn<SupportMessage>[] = [
    {
      key: "role",
      label: L.colFrom,
      values: (m) => [m.role],
      options: ROLES.map((r) => ({ value: r, label: t.help.roles[r], color: ROLE_COLOR[r] })),
    },
    {
      key: "topic",
      label: L.colCategory,
      values: (m) => [m.topic],
      options: TOPICS.map((v) => ({ value: v, label: t.help.inbox.filters[v], color: TOPIC_COLOR[v] })),
    },
    {
      key: "status",
      label: L.colStatus,
      values: (m) => [m.answered_at ? "answered" : "open"],
      options: (["open", "answered"] as const).map((v) => ({ value: v, label: statusLabel[v], color: STATUS_COLOR[v] })),
    },
  ];
  const presets: FilterPreset[] = (["open", "answered"] as const).map((v) => ({
    id: v,
    label: statusLabel[v],
    color: STATUS_COLOR[v],
    set: { status: [v] },
  }));
  // Wie bisher startet der Posteingang bei den offenen Nachrichten.
  const list = useListFilters({ rows: searched, columns, presets, initial: { status: ["open"] } });
  const undelivered = searched.filter((m) => !m.answered_at && isUndelivered(m.mail_status));
  const selected = messages.find((m) => m.id === selectedId) ?? null;

  return (
    <>
      <ReviewCard
        testId="support-review"
        title={undelivered.length === 1 ? L.reviewTitleOne : fillTemplate(L.reviewTitle, { count: undelivered.length })}
        reason={L.reviewReason}
        expanded={search.trim() !== ""}
      >
        {undelivered.map((m) => {
          const href = replyHref(m);
          return (
            <ReviewRow
              key={m.id}
              testId="support-review-row"
              onOpen={() => setSelectedId(m.id)}
              what={
                <>
                  <span className="font-semibold">{senderLabel(m)}</span>
                  <ReviewMeta>{formatSupportTime(m.created_at)}</ReviewMeta>
                </>
              }
              who={
                <HintBadge tone="danger" title={t.help.inbox.status[m.mail_status]}>
                  {L.tagUndelivered}
                </HintBadge>
              }
              hint={<span className="truncate text-[13px] text-muted-foreground">{firstLine(m.message)}</span>}
              actions={
                <>
                  <ReviewButton
                    disabled={setAnswered.isPending}
                    onClick={() => setAnswered.mutate({ id: m.id, answered: true })}
                  >
                    {t.help.inbox.answered}
                  </ReviewButton>
                  {href && (
                    <a href={href} title={t.platformAdmin.replyHint} className={reviewLinkClass(true)}>
                      <Reply />
                      {t.platformAdmin.reply}
                    </a>
                  )}
                </>
              }
            />
          );
        })}
      </ReviewCard>

      <FilterBar
        list={list}
        pillsLabel={t.help.inbox.stateLabel}
        search={search}
        onSearch={setSearch}
        searchPlaceholder={t.platformAdmin.supportSearch}
      />

      <ListTable minWidth={820} testId="support-inbox">
        <colgroup>
          <col className="w-[25%]" />
          <col className="w-[14%]" />
          <col />
          <col className="w-[12%]" />
          <col className="w-[14%]" />
          <col className="w-[52px]" />
        </colgroup>
        <thead>
          <tr>
            <ListTh filter={<ColumnFilter list={list} column="role" />}>{L.colFrom}</ListTh>
            <ListTh filter={<ColumnFilter list={list} column="topic" />}>{L.colCategory}</ListTh>
            <ListTh>{L.colMessage}</ListTh>
            <ListTh>{L.colReceived}</ListTh>
            <ListTh filter={<ColumnFilter list={list} column="status" />}>{L.colStatus}</ListTh>
            <ListTh srOnly>{t.help.inbox.markAnswered}</ListTh>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <ListEmptyRow colSpan={6}>{t.common.loading}</ListEmptyRow>
          ) : isError ? (
            <ListEmptyRow colSpan={6}>
              <span className="text-destructive">{t.common.error}</span>
            </ListEmptyRow>
          ) : messages.length === 0 ? (
            <ListEmptyRow colSpan={6}>{t.help.inbox.empty}</ListEmptyRow>
          ) : list.filtered.length === 0 ? (
            // Nur „Offen“ gewählt und nichts offen: freundlicher Hinweis statt „keine Treffer“.
            !search.trim() &&
            (list.state.status ?? []).join() === "open" &&
            Object.entries(list.state).every(([k, v]) => k === "status" || v.length === 0) ? (
              <ListEmptyRow colSpan={6}>{t.help.inbox.allOpenDone}</ListEmptyRow>
            ) : (
              <ListEmptyRow
                colSpan={6}
                onReset={() => {
                  list.clear();
                  setSearch("");
                }}
              />
            )
          ) : (
            list.filtered.map((m) => {
              const answered = !!m.answered_at;
              return (
                <ListRow key={m.id} testId="support-message" onOpen={() => setSelectedId(m.id)}>
                  <ListCell title={m.sender_email ?? undefined}>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <ListAvatar initials={getInitials(m.sender_name ?? "", m.sender_email ?? "?")} />
                      <span className="min-w-0 truncate">
                        <span className={cn(answered ? "font-medium" : "font-semibold text-foreground")}>
                          {senderLabel(m)}
                        </span>
                        <span className="ml-1.5 text-[13px] text-muted-foreground">{t.help.roles[m.role]}</span>
                      </span>
                      {isUndelivered(m.mail_status) && <UndeliveredIcon />}
                    </span>
                  </ListCell>
                  <ListCell>
                    <StatusTag color={TOPIC_COLOR[m.topic]}>{t.help.inbox.filters[m.topic]}</StatusTag>
                  </ListCell>
                  <ListCell className="text-muted-foreground" title={firstLine(m.message)}>
                    {firstLine(m.message)}
                  </ListCell>
                  <ListCell className="text-muted-foreground tabular-nums" title={formatFull(m.created_at)}>
                    {formatSupportTime(m.created_at)}
                  </ListCell>
                  <ListCell>
                    <StatusTag color={STATUS_COLOR[answered ? "answered" : "open"]}>
                      {statusLabel[answered ? "answered" : "open"]}
                    </StatusTag>
                  </ListCell>
                  <ListCell stop className="px-2">
                    <AnsweredToggle message={m} />
                  </ListCell>
                </ListRow>
              );
            })
          )}
        </tbody>
      </ListTable>

      <Drawer
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title={selected ? t.help.contact.topics[selected.topic] : ""}
        className="max-w-2xl"
      >
        {selected && (
          <div className="-mx-6 -my-5">
            <MessageDetail key={selected.id} message={selected} />
          </div>
        )}
      </Drawer>
    </>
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
        "grid size-[26px] shrink-0 place-items-center rounded-md border transition-colors disabled:opacity-60",
        answered
          ? "border-transparent bg-success-bg text-success hover:bg-muted hover:text-muted-foreground"
          : "border-border bg-card text-muted-foreground hover:border-success hover:bg-success-bg hover:text-success",
      )}
    >
      <Check className="size-3.5" />
    </button>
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

function MessageDetail({ message: m }: { message: SupportMessage }) {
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
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-card px-4 py-2.5 sm:px-5">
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
