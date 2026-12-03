import { createClient } from "@/lib/supabase/client";

/**
 * Google ordnet @gmail.com und @googlemail.com zwingend demselben Postfach zu.
 * Gibt bei einer dieser Domains die jeweils andere Variante zurück, sonst null.
 */
export function googleEmailAlias(email: string): string | null {
  const trimmed = email.trim();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1).toLowerCase();
  if (domain === "gmail.com") return `${local}@googlemail.com`;
  if (domain === "googlemail.com") return `${local}@gmail.com`;
  return null;
}

export async function signIn(email: string, password: string) {
  const supabase = createClient();
  const trimmed = email.trim();
  const first = await supabase.auth.signInWithPassword({
    email: trimmed,
    password,
  });
  if (!first.error) return first.data;

  const alias = googleEmailAlias(trimmed);
  if (alias) {
    const second = await supabase.auth.signInWithPassword({
      email: alias,
      password,
    });
    if (!second.error) return second.data;
  }
  throw first.error;
}

export async function resetPassword(email: string) {
  const supabase = createClient();
  const trimmed = email.trim();
  const redirectTo = `${window.location.origin}/auth/confirm?next=/reset-password`;
  const first = await supabase.auth.resetPasswordForEmail(trimmed, { redirectTo });

  const alias = googleEmailAlias(trimmed);
  if (alias) {
    const second = await supabase.auth.resetPasswordForEmail(alias, { redirectTo });
    if (!first.error || !second.error) return;
    throw first.error;
  }
  if (first.error) throw first.error;
}

export async function updatePassword(password: string) {
  const supabase = createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

export type EmailChangeError = "same_email" | "email_taken" | "rate_limited" | "unknown";

/**
 * Login-Adresse ändern. Supabase schickt einen Bestätigungslink an die neue Adresse („Secure email
 * change“ ist aus: zwei Mails im selben Postfach wurden von Gmail zusammengefasst und nur ein Link
 * geklickt). Nach der Bestätigung bekommt die alte Adresse einen Hinweis.
 * Vorlagen: supabase/templates/email_change.html (Link über /auth/confirm, type email_change) und
 * email_changed_notification.html.
 */
export async function requestEmailChange(newEmail: string, currentEmail: string | undefined): Promise<void> {
  const trimmed = newEmail.trim();
  if (currentEmail && trimmed.toLowerCase() === currentEmail.trim().toLowerCase()) {
    throw new EmailChangeFailure("same_email");
  }
  const supabase = createClient();
  const { error } = await supabase.auth.updateUser(
    { email: trimmed },
    { emailRedirectTo: `${window.location.origin}/auth/confirm?next=/email-confirmed` },
  );
  if (!error) return;
  const code = (error as { code?: string }).code;
  if (code === "email_exists") throw new EmailChangeFailure("email_taken");
  if (code === "same_email") throw new EmailChangeFailure("same_email");
  if (code === "over_email_send_rate_limit" || error.status === 429) throw new EmailChangeFailure("rate_limited");
  throw new EmailChangeFailure("unknown", error);
}

export class EmailChangeFailure extends Error {
  reason: EmailChangeError;
  constructor(reason: EmailChangeError, cause?: unknown) {
    super(reason, { cause });
    this.reason = reason;
  }
}

/** Frischer Stand vom Server (die Session im Browser kennt eine gerade bestätigte Adresse noch nicht). */
export async function refreshAuthUser() {
  const supabase = createClient();
  await supabase.auth.refreshSession();
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user;
}

export async function signOut() {
  const supabase = createClient();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
