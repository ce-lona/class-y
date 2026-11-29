import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Company-Admins legen die Rolle „Buchhaltung“ an. Standard: KEINE E-Mail. Für neue Konten
// erzeugt generateLink einen Einladungslink (ohne Versand), den der Admin selbst weitergibt.
// Nur mit `send_email: true` verschickt Supabase die Einladungs-Mail (inviteUserByEmail).
//
// Aktionen (Body):
//   { action?: "add", company_id, email, origin, send_email? }
//     → { invited: boolean, user_id, invite_link: string | null, email_sent: boolean }
//   { action: "regenerate_link", company_id, email, origin }
//     → { invite_link }   (nur solange das Konto unbestätigt ist, ebenfalls ohne Mail)
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SITE_URL = Deno.env.get("SITE_URL") ?? "";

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

// Basis-URL der App für den Link: vom Client übergeben (window.location.origin), sonst
// Origin-Header bzw. SITE_URL. Nur http(s)-Origins, nie Pfade.
function appOrigin(req: Request, bodyOrigin: unknown): string | null {
  for (const candidate of [bodyOrigin, req.headers.get("origin"), SITE_URL]) {
    if (typeof candidate !== "string" || !candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // nächste Quelle
    }
  }
  return null;
}

function confirmLink(origin: string, hashedToken: string, type: "invite" | "recovery") {
  const params = new URLSearchParams({ token_hash: hashedToken, type, next: "/reset-password" });
  return `${origin}/auth/confirm?${params.toString()}`;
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
  const { company_id, origin: bodyOrigin, send_email } = body ?? {};
  const action = body?.action ?? "add";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!company_id || !email) {
    return json({ error: "missing_fields" }, 400);
  }

  const origin = appOrigin(req, bodyOrigin);
  if (!origin) {
    return json({ error: "missing_origin" }, 400);
  }
  const redirectTo = `${origin}/auth/confirm?next=/reset-password`;

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return json({ error: "not_authenticated" }, 401);
  }

  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  if (action === "regenerate_link") {
    // Rechteprüfung über die RPC: nur Company-/Plattform-Admins sehen die Liste.
    const { data: list, error: listError } = await userClient.rpc("get_company_bookkeepers", {
      target_company_id: company_id,
    });
    if (listError) {
      return json({ error: listError.message }, listError.message === "not_authorized" ? 403 : 400);
    }
    const entry = (list ?? []).find(
      (b: { email: string; confirmed: boolean }) => b.email.toLowerCase() === email,
    );
    if (!entry) {
      return json({ error: "not_a_bookkeeper" }, 404);
    }
    if (entry.confirmed) {
      return json({ error: "already_confirmed" }, 409);
    }
    // generateLink verschickt keine Mail. Für unbestätigte Konten geht "invite" erneut; falls
    // GoTrue das ablehnt, ersatzweise ein Link zum Passwort-Setzen ("recovery").
    const invite = await adminClient.auth.admin.generateLink({
      type: "invite",
      email,
      options: { redirectTo },
    });
    if (!invite.error && invite.data.properties?.hashed_token) {
      return json({ invite_link: confirmLink(origin, invite.data.properties.hashed_token, "invite") });
    }
    const recovery = await adminClient.auth.admin.generateLink({
      type: "recovery",
      email,
      options: { redirectTo },
    });
    if (recovery.error || !recovery.data.properties?.hashed_token) {
      return json({ error: recovery.error?.message ?? "link_failed" }, 400);
    }
    return json({ invite_link: confirmLink(origin, recovery.data.properties.hashed_token, "recovery") });
  }

  if (action !== "add") {
    return json({ error: "invalid_action" }, 400);
  }

  const assign = () =>
    userClient.rpc("add_company_bookkeeper", {
      target_company_id: company_id,
      target_email: email,
    });

  const first = await assign();
  if (!first.error) {
    return json({ invited: false, user_id: first.data, invite_link: null, email_sent: false });
  }
  if (first.error.message === "not_authorized") {
    return json({ error: "not_authorized" }, 403);
  }
  if (first.error.message !== "user_not_found") {
    return json({ error: first.error.message }, 400);
  }

  // Konto existiert noch nicht.
  let inviteLink: string | null = null;
  if (send_email === true) {
    // Ausdrücklich gewünscht: Supabase verschickt die Einladungs-Mail.
    const { error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (inviteError) {
      return json({ error: inviteError.message }, 400);
    }
  } else {
    // Standard: Konto anlegen und Link erzeugen, OHNE Mail.
    const { data: linkData, error: linkError } = await adminClient.auth.admin.generateLink({
      type: "invite",
      email,
      options: { redirectTo },
    });
    if (linkError || !linkData.properties?.hashed_token) {
      return json({ error: linkError?.message ?? "link_failed" }, 400);
    }
    inviteLink = confirmLink(origin, linkData.properties.hashed_token, "invite");
  }

  const second = await assign();
  if (second.error) {
    return json({ error: second.error.message }, 400);
  }
  return json({
    invited: true,
    user_id: second.data,
    invite_link: inviteLink,
    email_sent: send_email === true,
  });
});
