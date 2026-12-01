// 02 · Trainer:innen einer Firma zu class-y einladen (bzw. Link zum Passwort-Setzen schicken)
//
// Kurzanleitung (Repo-Wurzel, Supabase-CLI mit dem Prod-Projekt verlinkt):
//   (Node ≥ 20; nutzt @supabase/supabase-js aus node_modules des Repos)
//   export SUPABASE_URL=https://<ref>.supabase.co
//   export SUPABASE_SERVICE_ROLE_KEY=…              # Dashboard → Project Settings → API
//   export APP_URL=https://class-y.vercel.app        # optional, Standard wie in den Edge Functions
//
//   # Vorschau (Standard, schickt nichts):
//   node scripts/ops/gutschriften-spaeter-einladen/02_trainer_einladen.mjs --company benesystem
//   # Ausführen:
//   node scripts/ops/gutschriften-spaeter-einladen/02_trainer_einladen.mjs --company benesystem --execute
//
// Optionen:
//   --company <slug|uuid>   Pflicht; benefit, benesystem oder deren Firmen-ID (siehe firmen.mjs).
//                           Prüft, dass der Firmenname im verlinkten Projekt zum Muster passt.
//   --execute               wirklich einladen (ohne: nur Vorschau)
//   --email a@x.de,b@y.de   nur diese Adressen (müssen zur Firma gehören)
//   --month 2026-11         nur Personen mit offener/erstellter Gutschrift in diesem Monat
//   --links-only            KEINE Mail: Links per generateLink erzeugen und ausgeben (zum selbst
//                           Verschicken); mit --execute nötig, damit Links entstehen
//   --since-hours 24        überspringt Personen, die in den letzten N Stunden schon eine
//                           Einladung/Reset-Mail bekommen haben (für Wiederholungsläufe; 0 = aus)
//   --delay-ms 3000         Pause zwischen zwei Mails (Auth-Mail-Ratenlimit)
//
// Wer wird angeschrieben: alle Personen mit Vereinbarung (contracts.status active/pending) bei der
// Firma, deren Profil nicht gelöscht ist. Übersprungen wird, wer sich schon einmal angemeldet hat
// (auth.users.last_sign_in_at gesetzt).
//
// Wie (je Konto, Konten existieren durch den Import bereits):
//   - E-Mail noch unbestätigt (email_confirmed_at leer): auth.admin.inviteUserByEmail → GoTrue lädt
//     unbestätigte Konten erneut ein und schickt die normale class-y-Vorlage „Einladung zu class-y“
//     (supabase/templates/invite.html, Link /auth/confirm?type=invite&next=/reset-password).
//     Lehnt GoTrue das ab (Konto gilt als registriert), Fallback wie unten.
//   - E-Mail schon bestätigt (z. B. beim Import mit email_confirm angelegt): inviteUserByEmail geht
//     dann nicht („already registered“). Stattdessen auth.resetPasswordForEmail → Vorlage
//     „Passwort zurücksetzen – class-y“ (recovery.html) mit Link zum Passwort-Setzen.
//     ACHTUNG: Der Text dieser Vorlage sagt „Du hast angefordert, dein Passwort … zurückzusetzen“.
//     Wer das nicht will: --links-only und den Link mit eigenem Text verschicken.
//
// Die Trainer:innen-Liste kommt per `supabase db query --linked` (nur lesend), die Auth-Aktionen
// laufen mit dem Service-Role-Key über die Auth-Admin-API.

import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";  // aus node_modules des Repos
import { likeToRegExp, resolveCompany } from "./firmen.mjs";

const MONTH_RE = /^\d{4}-\d{2}$/;
const EMAIL_RE = /^[^\s@'"\\]+@[^\s@'"\\]+$/;

// ── Argumente ──────────────────────────────────────────────────────────
const env = (k) => process.env[k];
function arg(name) {
  const i = process.argv.slice(2).indexOf(`--${name}`);
  return i >= 0 ? process.argv.slice(2)[i + 1] : undefined;
}
const flag = (name) => process.argv.slice(2).includes(`--${name}`);

const EXECUTE = flag("execute");
const LINKS_ONLY = flag("links-only");
const MONTH = arg("month");
const EMAILS = (arg("email") ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
const SINCE_HOURS = Number(arg("since-hours") ?? "24");
const DELAY_MS = Number(arg("delay-ms") ?? "3000");
const APP_URL = (env("APP_URL") ?? "https://class-y.vercel.app").replace(/\/+$/, "");
const SUPABASE_URL = env("SUPABASE_URL");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");

function fail(msg) {
  console.error(`Abbruch: ${msg}`);
  process.exit(1);
}
let COMPANY;
try {
  COMPANY = resolveCompany(arg("company"));
} catch (e) {
  fail(e.message);
}
const COMPANY_ID = COMPANY.id;
const COMPANY_NAME_RE = likeToRegExp(COMPANY.nameLike);
if (MONTH && !MONTH_RE.test(MONTH)) fail("--month im Format JJJJ-MM");
for (const e of EMAILS) if (!EMAIL_RE.test(e)) fail(`ungültige E-Mail: ${e}`);
if (!Number.isFinite(SINCE_HOURS) || SINCE_HOURS < 0) fail("--since-hours muss ≥ 0 sein");
if (!Number.isFinite(DELAY_MS) || DELAY_MS < 0) fail("--delay-ms muss ≥ 0 sein");
if (!SUPABASE_URL || !SERVICE_KEY) fail("SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY setzen");

// ── Trainer:innen lesen (nur SELECT) ─────────────────────────────────────
const monthFilter = MONTH ? `'${MONTH}-01'::date` : "null::date";
const sql = `
select coalesce(json_agg(r order by r.full_name), '[]'::json) as payload
from (
  select distinct on (c.trainer_id)
         c.trainer_id as user_id, u.email::text as email, p.full_name, co.name as company_name,
         c.status as contract_status, u.email_confirmed_at, u.last_sign_in_at, u.invited_at,
         u.recovery_sent_at,
         exists (select 1 from billing_documents d
                 where d.company_id = c.company_id and d.trainer_id = c.trainer_id
                   and d.kind in ('credit_note', 'statement') and d.month = ${monthFilter}
                   and d.status not in ('cancelled', 'superseded')) as has_month_document
  from contracts c
  join companies co on co.id = c.company_id
  join profiles p on p.id = c.trainer_id and p.deleted_at is null
  left join auth.users u on u.id = c.trainer_id
  where c.company_id = '${COMPANY_ID}'
    and c.status in ('active', 'pending')
  order by c.trainer_id, (c.status = 'active') desc
) r;`;

function findPayload(value) {
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = findPayload(v);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === "object") {
    const obj = value;
    if ("payload" in obj) {
      const p = obj.payload;
      return typeof p === "string" ? JSON.parse(p) : p;
    }
    for (const v of Object.values(obj)) {
      const found = findPayload(v);
      if (found) return found;
    }
  }
  return null;
}

let stdout = "";
try {
  stdout = execFileSync("supabase", ["db", "query", "--linked", "--output-format", "json", sql], {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
} catch (e) {
  fail(`supabase db query: ${e.stderr ?? e.message}`);
}
let rows = null;
try {
  rows = findPayload(JSON.parse(stdout));
} catch {
  rows = null;
}
if (!rows) fail(`Ausgabe von supabase db query nicht lesbar:\n${stdout.slice(0, 2000)}`);
if (rows.length === 0) fail("keine Trainer:innen gefunden – falsche Firma oder falsches Projekt verlinkt?");
if (!COMPANY_NAME_RE.test(rows[0].company_name)) {
  fail(`Firma heißt „${rows[0].company_name}“, erwartet ${COMPANY.nameLike} – falsches Projekt verlinkt?`);
}

// ── Auswahl ──────────────────────────────────────────────────────────────
const unknown = EMAILS.filter((e) => !rows.some((r) => r.email?.toLowerCase() === e));
if (unknown.length) fail(`nicht bei ${rows[0].company_name}: ${unknown.join(", ")}`);

const now = Date.now();
const plans = rows
  .filter((r) => EMAILS.length === 0 || EMAILS.includes(r.email?.toLowerCase() ?? ""))
  .filter((r) => !MONTH || r.has_month_document)
  .map((r) => {
    if (!r.email) return { row: r, action: "skip", reason: "keine E-Mail im Auth-Konto" };
    if (r.last_sign_in_at) return { row: r, action: "skip", reason: `schon angemeldet (${r.last_sign_in_at})` };
    const lastSent = [r.invited_at, r.recovery_sent_at]
      .filter(Boolean)
      .map((d) => Date.parse(d))
      .sort((a, b) => b - a)[0];
    if (SINCE_HOURS > 0 && lastSent && now - lastSent < SINCE_HOURS * 3600_000) {
      return { row: r, action: "skip", reason: `vor < ${SINCE_HOURS} h schon angeschrieben (${new Date(lastSent).toISOString()})` };
    }
    return r.email_confirmed_at
      ? { row: r, action: "recovery", reason: "Konto bestätigt → Link zum Passwort-Setzen" }
      : { row: r, action: "invite", reason: "Konto unbestätigt → Einladung" };
  });

console.log(`Firma: ${rows[0].company_name} (${COMPANY_ID})`);
console.log(`Modus: ${EXECUTE ? (LINKS_ONLY ? "AUSFÜHREN – nur Links, keine Mail" : "AUSFÜHREN – Mails werden verschickt") : "VORSCHAU – nichts passiert"}`);
if (MONTH) console.log(`Nur Personen mit Gutschrift ${MONTH}`);
console.log("");
for (const p of plans) {
  console.log(`${p.action.padEnd(8)} ${(p.row.full_name ?? "–").padEnd(32)} ${(p.row.email ?? "–").padEnd(40)} ${p.reason}`);
}
const todo = plans.filter((p) => p.action !== "skip");
console.log(`\n${todo.length} anzuschreiben, ${plans.length - todo.length} übersprungen.`);
if (!EXECUTE) {
  console.log("Vorschau beendet. Zum Ausführen --execute anhängen.");
  process.exit(0);
}

// ── Ausführen ────────────────────────────────────────────────────────────
const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const redirectTo = `${APP_URL}/auth/confirm?next=/reset-password`;

function confirmLink(hashedToken, type) {
  const params = new URLSearchParams({ token_hash: hashedToken, type, next: "/reset-password" });
  return `${APP_URL}/auth/confirm?${params.toString()}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
let ok = 0;
let failed = 0;

for (const [i, p] of todo.entries()) {
  const email = p.row.email;
  const name = p.row.full_name ?? "–";
  try {
    if (LINKS_ONLY) {
      let link = null;
      if (p.action === "invite") {
        const r = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo } });
        if (!r.error && r.data.properties?.hashed_token) link = confirmLink(r.data.properties.hashed_token, "invite");
      }
      if (!link) {
        const r = await admin.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo } });
        if (r.error || !r.data.properties?.hashed_token) throw new Error(r.error?.message ?? "link_failed");
        link = confirmLink(r.data.properties.hashed_token, "recovery");
      }
      log.push(`OK     ${name}\t${email}\t${link}`);
    } else {
      let how = p.action;
      if (p.action === "invite") {
        const r = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
        if (r.error) {
          if (r.error.status === 429) throw r.error;
          how = "recovery";  // Konto gilt als registriert → Passwort-Link
        }
      }
      if (how === "recovery") {
        const r = await admin.auth.resetPasswordForEmail(email, { redirectTo });
        if (r.error) throw r.error;
      }
      log.push(`OK     ${name}\t${email}\t${how === "invite" ? "Einladungsmail" : "Passwort-Mail (recovery)"}`);
    }
    ok++;
  } catch (e) {
    failed++;
    const err = e;
    log.push(`FEHLER ${name}\t${email}\t${err.status ?? ""} ${err.message ?? String(e)}`);
    if (err.status === 429) {
      log.push("Ratenlimit erreicht – Abbruch. Später erneut starten (bereits Angeschriebene werden per --since-hours übersprungen).");
      break;
    }
  }
  console.log(log[log.length - 1]);
  if (!LINKS_ONLY && i < todo.length - 1) await sleep(DELAY_MS);
}

console.log(`\nFertig: ${ok} ok, ${failed} Fehler.`);
if (log.some((l) => l.startsWith("Ratenlimit"))) console.log(log[log.length - 1]);
if (LINKS_ONLY) console.log("Links gelten nur begrenzt (Auth → Email OTP Expiration, lokal 3600 s) – zügig verschicken.");
