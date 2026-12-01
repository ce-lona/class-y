import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import {
  formatDate,
  formatEuro,
  type MailContent,
  oneLine,
  renderMailHtml,
  renderMailText,
} from "../_shared/mail-layout.ts";

// Company-Admins laden Trainer:innen ein und bieten ihnen im selben Schritt eine
// Vereinbarung an. Es gibt keine öffentliche Registrierung: Konten entstehen nur hier
// (Trainer:innen) bzw. in invite-company-admin (Company-Admins).
//
// Mails:
//   - Neue Adresse: Supabase-Einladung (supabase/templates/invite.html). Firmenname,
//     einladende Person, Logo (signierter Link) und Angebot gehen als user_metadata
//     (invite_*) mit und erscheinen in der Vorlage.
//   - Konto gibt es schon, aber nie angemeldet und unbestätigt: Einladung erneut wie oben.
//   - Konto gibt es schon und ist in Nutzung: eigene Mail „Neues Angebot“ über SMTP
//     (SUPPORT_SMTP_*, wie send-billing-notifications). Ohne SMTP bleibt es still wie bisher.
//     Angebote, die noch auf Freigabe warten (Koordination mit Freigabepflicht), lösen keine
//     Mail aus.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = (Deno.env.get("APP_URL") ?? "https://class-y.vercel.app").replace(/\/+$/, "");

const SMTP_HOST = Deno.env.get("SUPPORT_SMTP_HOST");
const SMTP_PORT = Number(Deno.env.get("SUPPORT_SMTP_PORT") ?? "465");
const SMTP_USER = Deno.env.get("SUPPORT_SMTP_USER");
const SMTP_PASS = Deno.env.get("SUPPORT_SMTP_PASS");
const SMTP_FROM = Deno.env.get("SUPPORT_SMTP_FROM") ?? SMTP_USER;
const SMTP_SECURE = (Deno.env.get("SUPPORT_SMTP_SECURE") ?? String(SMTP_PORT === 465)) !== "false";

const LOGO_URL_SECONDS = 60 * 60 * 24 * 365;

const EMPLOYMENT_LABELS: Record<string, string> = {
  freelancer: "Freelancer:in",
  minijob: "Minijob",
  festangestellt: "Festanstellung",
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function rateText(model: string, amount: number): string {
  const euro = formatEuro(amount);
  switch (model) {
    case "per_course":
      return `${euro} pro Kurs`;
    case "hourly":
      return `${euro} pro Stunde`;
    case "per_minute":
      return `${euro} pro Minute`;
    case "fixed":
      return `${euro} monatlich`;
    default:
      return euro;
  }
}

interface OfferInfo {
  companyName: string;
  inviterName: string | null;
  logoUrl: string | null;
  employment: string;
  rate: string;
  validFrom: string;
}

async function loadOfferInfo(
  admin: SupabaseClient,
  companyId: string,
  inviterId: string,
  body: { employment_type: string; rate_model: string; rate_amount: number; valid_from: string },
): Promise<OfferInfo> {
  const [{ data: company }, { data: inviter }] = await Promise.all([
    admin.from("companies").select("name, logo_path").eq("id", companyId).maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", inviterId).maybeSingle(),
  ]);
  let logoUrl: string | null = null;
  if (company?.logo_path) {
    const { data } = await admin.storage.from("company-logos").createSignedUrl(company.logo_path, LOGO_URL_SECONDS);
    logoUrl = data?.signedUrl ?? null;
  }
  return {
    companyName: oneLine(company?.name) || "Deine Firma",
    inviterName: oneLine(inviter?.full_name) || null,
    logoUrl,
    employment: EMPLOYMENT_LABELS[body.employment_type] ?? body.employment_type,
    rate: rateText(body.rate_model, Number(body.rate_amount)),
    validFrom: formatDate(body.valid_from),
  };
}

function inviteData(info: OfferInfo) {
  return {
    invite_company_name: info.companyName,
    invite_inviter_name: info.inviterName ?? "",
    invite_company_logo_url: info.logoUrl ?? "",
    invite_offer_employment: info.employment,
    invite_offer_rate: info.rate,
    invite_offer_valid_from: info.validFrom,
  };
}

export function buildOfferMail(info: OfferInfo, recipientName: string | null): { subject: string; content: MailContent } {
  const first = oneLine(recipientName).split(/\s+/)[0];
  const rows = [
    { label: "Firma", value: info.companyName },
    { label: "Beschäftigung", value: info.employment },
    { label: "Vergütung", value: info.rate },
    { label: "Gültig ab", value: info.validFrom },
  ];
  return {
    subject: `Neues Angebot von ${info.companyName} in class-y`,
    content: {
      preheader: `${info.companyName} möchte dich als Trainer:in einsetzen.`,
      companyName: info.companyName,
      companyLogoUrl: info.logoUrl,
      eyebrow: "Neues Angebot",
      title: `${first ? `Hallo ${first}, ` : ""}${info.companyName} möchte dich als Trainer:in einsetzen`,
      paragraphs: [
        `${info.inviterName ? `${info.inviterName} von ${info.companyName}` : info.companyName} hat dir eine Vereinbarung angeboten. Sie kommt in dein bestehendes class-y-Konto dazu: gleiche Anmeldung, gleiche Angaben. Deine Kurse und Belege bei anderen Firmen bleiben getrennt und unverändert.`,
      ],
      facts: { heading: "Das Angebot", rows },
      buttons: [{ label: "Angebot ansehen", url: `${APP_URL}/profile` }],
      afterButtons: `Erst wenn du annimmst, sieht ${info.companyName} deine Angaben und kann dich für Kurse einplanen.`,
      footer: [`Diese Nachricht wurde im Auftrag von ${info.companyName} verschickt.`],
    },
  };
}

async function sendOfferMail(to: string, info: OfferInfo, recipientName: string | null): Promise<boolean> {
  if (!SMTP_HOST || !SMTP_FROM) return false;
  const mail = buildOfferMail(info, recipientName);
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: SMTP_USER && SMTP_PASS ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });
  await transport.sendMail({
    from: { name: "class-y", address: SMTP_FROM },
    to,
    subject: mail.subject,
    text: renderMailText(mail.content),
    html: renderMailHtml(mail.content, APP_URL),
  });
  return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return json({ error: "missing_authorization" }, 401);
  }

  const body = await req.json().catch(() => null);
  const {
    company_id,
    email,
    employment_type,
    rate_model,
    rate_amount,
    valid_from,
    valid_to,
    studio_ids,
    redirectTo,
  } = body ?? {};
  if (!company_id || !email || !employment_type || !rate_model || rate_amount == null || !valid_from) {
    return json({ error: "missing_fields" }, 400);
  }

  // Alle Berechtigungsprüfungen laufen in offer_contract mit dem JWT der aufrufenden
  // Person (nur company_admin der Company bzw. platform_admin; sonst "not_authorized").
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });

  // Der anon-Key ist ebenfalls ein gültiges JWT; ohne angemeldete Person sofort abbrechen.
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return json({ error: "not_authenticated" }, 401);
  }

  const offer = () =>
    userClient.rpc("offer_contract", {
      target_company_id: company_id,
      target_email: email,
      p_employment_type: employment_type,
      p_rate_model: rate_model,
      p_rate_amount: rate_amount,
      p_valid_from: valid_from,
      p_valid_to: valid_to ?? null,
      p_studio_ids: Array.isArray(studio_ids) && studio_ids.length > 0 ? studio_ids : null,
    });

  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const info = () =>
    loadOfferInfo(adminClient, company_id, userData.user.id, { employment_type, rate_model, rate_amount, valid_from });

  const first = await offer();
  if (!first.error) {
    // Konto gab es schon. Die Vereinbarung steht; Mail-Fehler brechen den Vorgang nicht ab.
    const contractId = first.data as string;
    let notified = false;
    try {
      const { data: contract } = await adminClient
        .from("contracts")
        .select("trainer_id, approval_status")
        .eq("id", contractId)
        .maybeSingle();
      if (contract && contract.approval_status === "approved") {
        const { data: account } = await adminClient.auth.admin.getUserById(contract.trainer_id);
        const user = account?.user;
        if (user?.email) {
          const offerInfo = await info();
          if (!user.last_sign_in_at && !user.email_confirmed_at) {
            const { error } = await adminClient.auth.admin.inviteUserByEmail(user.email, {
              data: inviteData(offerInfo),
              ...(redirectTo ? { redirectTo } : {}),
            });
            notified = !error;
            if (error) console.error("re-invite failed", error.message);
          } else {
            const { data: profile } = await adminClient
              .from("profiles")
              .select("full_name")
              .eq("id", contract.trainer_id)
              .maybeSingle();
            notified = await sendOfferMail(user.email, offerInfo, profile?.full_name ?? null);
          }
        }
      }
    } catch (err) {
      console.error("offer notification failed", err instanceof Error ? err.message : err);
    }
    return json({ invited: false, notified, contract_id: contractId });
  }
  if (first.error.message === "not_authorized") {
    return json({ error: "not_authorized" }, 403);
  }
  if (first.error.message !== "user_not_found") {
    return json({ error: first.error.message }, 400);
  }

  // user_not_found erreicht nur, wer berechtigt ist (siehe oben): Konto per Einladung
  // anlegen und das Angebot danach erneut erzeugen.
  const offerInfo = await info().catch(() => null);
  const { error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(email, {
    ...(offerInfo ? { data: inviteData(offerInfo) } : {}),
    ...(redirectTo ? { redirectTo } : {}),
  });
  if (inviteError) {
    return json({ error: inviteError.message }, 400);
  }

  const second = await offer();
  if (second.error) {
    return json({ error: second.error.message }, 400);
  }
  return json({ invited: true, notified: true, contract_id: second.data });
});
