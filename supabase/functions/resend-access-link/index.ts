import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Company-Admins und Plattform-Admins können einer Person ihrer Firma erneut einen
// Zugangslink schicken (Einladung bei unbestätigtem Konto ohne Login, sonst Passwort-Reset).
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = (Deno.env.get("APP_URL") ?? "https://www.class-y.de").replace(/\/+$/, "");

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

function isRateLimitError(err: { status?: number; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.status === 429) return true;
  return /rate.?limit|too many|over_email_send_rate_limit/i.test(err.message ?? "");
}

function safeRedirectTo(value: unknown): string {
  if (typeof value === "string" && /^https?:\/\//i.test(value)) {
    return value;
  }
  return `${APP_URL}/auth/confirm?next=/reset-password`;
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
  const companyId = typeof body?.company_id === "string" ? body.company_id : "";
  const targetUserId = typeof body?.user_id === "string" ? body.user_id : "";
  if (!companyId || !targetUserId) {
    return json({ error: "missing_fields" }, 400);
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return json({ error: "not_authenticated" }, 401);
  }

  // Schreibsperre während „Als Firmen-Admin/Person ansehen“ (nur lesend).
  const { data: viewSession } = await userClient.rpc("get_my_view_session");
  if (Array.isArray(viewSession) && viewSession.length > 0) {
    return json({ error: "read_only_view" }, 403);
  }

  // get_company_team prüft is_platform_admin() / is_company_admin(target_company_id)
  // und stellt zugleich sicher, dass targetUserId tatsächlich zu dieser Firma gehört.
  const { data: team, error: teamError } = await userClient.rpc("get_company_team", {
    target_company_id: companyId,
  });
  if (teamError) {
    return json({ error: teamError.message === "not_authorized" ? "not_authorized" : teamError.message }, 403);
  }
  const memberFound = Array.isArray(team) && team.some((row: { user_id?: string }) => row.user_id === targetUserId);
  if (!memberFound) {
    return json({ error: "member_not_found" }, 404);
  }

  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: account, error: accountError } = await adminClient.auth.admin.getUserById(targetUserId);
  const targetUser = account?.user;
  if (accountError || !targetUser?.email) {
    return json({ error: "user_not_found" }, 404);
  }

  const redirectTo = safeRedirectTo(body?.redirectTo);
  let kind: "invite" | "recovery" = !targetUser.email_confirmed_at && !targetUser.last_sign_in_at
    ? "invite"
    : "recovery";

  if (kind === "invite") {
    const { error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(targetUser.email, { redirectTo });
    if (!inviteError) {
      return json({ sent: true, kind: "invite", email: targetUser.email });
    }
    if (isRateLimitError(inviteError)) {
      return json({ error: "rate_limited" }, 429);
    }
    // Konto gilt intern bereits als registriert -> auf Passwort-Link ausweichen.
    kind = "recovery";
  }

  const { error: resetError } = await adminClient.auth.resetPasswordForEmail(targetUser.email, { redirectTo });
  if (resetError) {
    if (isRateLimitError(resetError)) {
      return json({ error: "rate_limited" }, 429);
    }
    return json({ error: resetError.message }, 400);
  }

  return json({ sent: true, kind, email: targetUser.email });
});
