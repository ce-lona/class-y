// Gemeinsames Layout der class-y-Mails an Trainer:innen und Firmen (Gutschriften, Nachweise,
// Korrekturwünsche, Angebote). Kopf mit class-y-Logo links und dem Logo der Firma rechts,
// Petrol als Akzentfarbe wie in der App. Alles inline gestylt und tabellenfrei genug für Gmail,
// Apple Mail und Outlook im Web; Breite höchstens 600 px.
//
// Die Einladungs-Vorlage (supabase/templates/invite.html) ist eine Supabase-Auth-Vorlage und kann
// diesen Code nicht nutzen; sie bildet dasselbe Layout in HTML nach. Änderungen bitte dort
// mitziehen.

export interface MailFact {
  label: string;
  value: string;
}

export interface MailButton {
  label: string;
  url: string;
  primary?: boolean;
}

export interface MailContent {
  /** Kurzer Vorschautext, den Postfächer neben dem Betreff zeigen. */
  preheader?: string;
  companyName: string;
  /** Öffentlich abrufbarer (signierter) Link auf das Firmenlogo; ohne Logo steht der Firmenname. */
  companyLogoUrl?: string | null;
  eyebrow: string;
  title: string;
  paragraphs: string[];
  quote?: string | null;
  /** Kasten mit hervorgehobenem Wert (z. B. Betrag) und Zeilen darunter. */
  facts?: { heading?: string; highlight?: MailFact; rows: MailFact[] } | null;
  steps?: string[];
  /** Hinweis-Kasten (z. B. Prüffrist): fetter Anfang, normaler Rest. */
  notice?: { strong: string; text: string } | null;
  buttons: MailButton[];
  afterButtons?: string | null;
  footer: string[];
  footerLinks?: { label: string; url: string }[];
}

const C = {
  page: "#EDECEC",
  card: "#ffffff",
  border: "#DFDEDC",
  text: "#26252B",
  muted: "#555555",
  faint: "#66656A",
  primary: "#6A4863",
  primaryText: "#6A4863",
  tint: "#F6F2F5",
  tintBorder: "#EBE0E8",
  tintText: "#573B51",
  strong: "#452F41",
  noticeBg: "#FAEFD9",
  noticeBorder: "#EED7A9",
  noticeText: "#7E5106",
};

/** Gruß unter jeder Mail (jd, 07.12.2026). */
export const SIGNATURE = "Jennifer von class-y";

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function oneLine(value: unknown, max = 120): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, max);
}

export function formatEuro(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return `${n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function isoDay(isoDate: string): Date {
  return new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  return isoDay(isoDate).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** „Freitag, 04.12.2026“ */
export function formatDateLong(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const weekday = isoDay(isoDate).toLocaleDateString("de-DE", { weekday: "long", timeZone: "UTC" });
  return `${weekday}, ${formatDate(isoDate)}`;
}

/** „04.12.“ */
export function formatDayMonth(isoDate: string | null | undefined): string {
  return formatDate(isoDate).slice(0, 6);
}

export function formatMonth(isoDate: string): string {
  return isoDay(isoDate).toLocaleDateString("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** „01.11.–30.11.2026“ bzw. über den Jahreswechsel mit beiden Jahren. */
export function formatPeriod(from: string | null | undefined, to: string | null | undefined): string {
  if (!from || !to) return formatDate(from ?? to);
  const a = formatDate(from);
  const b = formatDate(to);
  return a.slice(6) === b.slice(6) ? `${a.slice(0, 6)}–${b}` : `${a}–${b}`;
}

export function classyLogoUrl(appUrl: string): string {
  return `${appUrl}/brand/class-y-logo.jpg?v=2`;
}

function p(text: string, style = ""): string {
  return `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#333333;${style}">${escapeHtml(text)}</p>`;
}

function factRow(f: MailFact, last: boolean): string {
  const border = last ? "" : `border-bottom:1px solid ${C.page};`;
  return `<tr><td style="padding:9px 0;${border}font-size:14px;color:${C.faint}">${escapeHtml(f.label)}</td><td align="right" style="padding:9px 0;${border}font-size:14px;color:${C.text};text-align:right">${escapeHtml(f.value)}</td></tr>`;
}

export function renderMailHtml(m: MailContent, appUrl: string): string {
  const companyRight = m.companyLogoUrl
    ? `<img src="${escapeHtml(m.companyLogoUrl)}" alt="${escapeHtml(m.companyName)}" height="40" align="right" style="display:block;margin-left:auto;height:40px;width:auto;max-width:180px;border:0">`
    : `<span style="font-size:13px;font-weight:600;color:${C.tintText}">${escapeHtml(m.companyName)}</span>`;

  const facts = m.facts
    ? `<div style="margin:22px 0 0;border:1px solid ${C.tintBorder};border-radius:12px;overflow:hidden">
${m.facts.highlight
  ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.tint}"><tr><td style="padding:16px 20px;font-size:14px;color:${C.tintText}">${escapeHtml(m.facts.highlight.label)}</td><td align="right" style="padding:16px 20px;font-size:28px;font-weight:700;color:${C.strong};text-align:right;white-space:nowrap">${escapeHtml(m.facts.highlight.value)}</td></tr></table>`
  : m.facts.heading
    ? `<div style="background:${C.tint};padding:14px 20px;font-size:14px;font-weight:600;color:${C.tintText}">${escapeHtml(m.facts.heading)}</div>`
    : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:6px 20px 10px">${m.facts.rows.map((r, i) => factRow(r, i === m.facts!.rows.length - 1)).join("")}</table>
</div>`
    : "";

  const steps = m.steps?.length
    ? `<div style="margin:24px 0 0"><p style="margin:0 0 10px;font-size:14px;font-weight:600;color:${C.text}">So geht es los</p>
<table role="presentation" cellpadding="0" cellspacing="0">${m.steps
        .map(
          (s, i) =>
            `<tr><td valign="top" style="padding:0 12px 10px 0"><div style="width:24px;height:24px;line-height:24px;border-radius:12px;background:${C.primary};color:#ffffff;font-size:12px;font-weight:700;text-align:center">${i + 1}</div></td><td valign="top" style="padding:2px 0 10px;font-size:14px;line-height:1.5;color:${C.text}">${escapeHtml(s)}</td></tr>`,
        )
        .join("")}</table></div>`
    : "";

  const quote = m.quote
    ? `<blockquote style="margin:18px 0 0;padding:10px 14px;border-left:3px solid ${C.tintBorder};background:${C.tint};border-radius:0 8px 8px 0;color:#333333;font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(m.quote)}</blockquote>`
    : "";

  const notice = m.notice
    ? `<div style="margin:16px 0 0;padding:14px 16px;border-radius:10px;background:${C.noticeBg};border:1px solid ${C.noticeBorder};font-size:14px;line-height:1.5;color:${C.noticeText}"><strong>${escapeHtml(m.notice.strong)}</strong> ${escapeHtml(m.notice.text)}</div>`
    : "";

  const buttons = m.buttons
    .map((b) =>
      b.primary === false
        ? `<a href="${escapeHtml(b.url)}" style="display:inline-block;margin:0 10px 10px 0;background:#ffffff;color:${C.primary};text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;font-size:15px;border:1px solid #D7C1D1">${escapeHtml(b.label)}</a>`
        : `<a href="${escapeHtml(b.url)}" style="display:inline-block;margin:0 10px 10px 0;background:${C.primary};color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:600;font-size:15px">${escapeHtml(b.label)}</a>`,
    )
    .join("");

  const footerLinks = (m.footerLinks ?? [])
    .map((l) => `<a href="${escapeHtml(l.url)}" style="color:${C.faint}">${escapeHtml(l.label)}</a>`)
    .join(" · ");

  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(m.title)}</title></head>
<body style="margin:0;padding:0;background:${C.page}">
${m.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(m.preheader)}</div>` : ""}
<div style="padding:24px 12px;background:${C.page};font-family:${FONT};color:${C.text}">
<div style="max-width:600px;margin:0 auto;background:${C.card};border-radius:14px;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:1px solid ${C.border}"><tr>
<td style="padding:20px 28px"><img src="${escapeHtml(classyLogoUrl(appUrl))}" alt="class-y" height="26" style="display:block;height:26px;width:auto;border:0"></td>
<td align="right" style="padding:16px 28px;text-align:right">${companyRight}</td>
</tr></table>
<div style="padding:30px 28px 8px">
<p style="margin:0 0 12px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${C.primaryText}">${escapeHtml(m.eyebrow)}</p>
<h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;font-weight:700;color:${C.text}">${escapeHtml(m.title)}</h1>
${m.paragraphs.map((t) => p(t)).join("\n")}
${quote}
${facts}
${steps}
${notice}
<div style="padding:22px 0 0">${buttons}</div>
${m.afterButtons ? p(m.afterButtons, "font-size:13px;color:" + C.muted) : ""}
<p style="margin:22px 0 0;font-size:15px;line-height:1.55;color:${C.text}">Viele Grüße<br>${escapeHtml(SIGNATURE)}</p>
</div>
<div style="margin-top:20px;padding:18px 28px 22px;background:#FAFAF9;border-top:1px solid ${C.border};font-size:12px;line-height:1.6;color:${C.faint}">
${m.footer.map((f) => escapeHtml(f)).join("<br>")}${footerLinks ? `<br>${footerLinks}` : ""}
</div>
</div>
</div>
</body></html>`;
}

export function renderMailText(m: MailContent): string {
  const lines: string[] = [m.title, ""];
  for (const t of m.paragraphs) lines.push(t, "");
  if (m.quote) lines.push(m.quote.split("\n").map((l) => `> ${l}`).join("\n"), "");
  if (m.facts) {
    if (m.facts.heading) lines.push(m.facts.heading);
    if (m.facts.highlight) lines.push(`${m.facts.highlight.label}: ${m.facts.highlight.value}`);
    for (const r of m.facts.rows) lines.push(`${r.label}: ${r.value}`);
    lines.push("");
  }
  if (m.steps?.length) {
    lines.push("So geht es los:");
    m.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    lines.push("");
  }
  if (m.notice) lines.push(`${m.notice.strong} ${m.notice.text}`, "");
  for (const b of m.buttons) lines.push(`${b.label}: ${b.url}`);
  lines.push("");
  if (m.afterButtons) lines.push(m.afterButtons, "");
  lines.push("Viele Grüße", SIGNATURE, "", "--", ...m.footer);
  for (const l of m.footerLinks ?? []) lines.push(`${l.label}: ${l.url}`);
  return lines.join("\n");
}
