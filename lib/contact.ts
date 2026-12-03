import { z } from "zod";
import { createClient } from "@/lib/supabase/client";
import { getLocale, t } from "@/i18n";

// Kontaktformular der Startseite: ruft die öffentliche Edge Function send-contact-request auf.
// Spamschutz (Honeypot, Mindest-Ausfüllzeit, Rate-Limit) prüft die Function.

export const CONTACT_TOPICS = ["demo", "question"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const CONTACT_STUDIO_COUNTS = ["1", "2-3", "4-9", "10+"] as const;
export type ContactStudioCount = (typeof CONTACT_STUDIO_COUNTS)[number];

export const CONTACT_LIMITS = { name: 120, company: 160, email: 200, phone: 40, preferred: 200, message: 4000 };

/** Fehlercodes der Function, für die es eigene Texte gibt. */
export type ContactErrorCode = "rate_limited" | "invalid_input" | "generic";

/** Schema erst beim Aufruf bauen, damit die Meldungen der aktiven Sprache folgen. */
export function contactRequestSchema() {
  const C = t.landing;
  return z
    .object({
      topic: z.enum(CONTACT_TOPICS),
      name: z.string().trim().min(1, C.formNameRequired).max(CONTACT_LIMITS.name),
      company: z.string().trim().max(CONTACT_LIMITS.company),
      email: z.string().trim().max(CONTACT_LIMITS.email).email(C.formEmailInvalid),
      phone: z.string().trim().max(CONTACT_LIMITS.phone),
      studios: z.enum(CONTACT_STUDIO_COUNTS).nullable(),
      preferredTime: z.string().trim().max(CONTACT_LIMITS.preferred),
      message: z.string().trim().max(CONTACT_LIMITS.message, C.formMessageTooLong),
      website: z.string(),
    })
    .superRefine((v, ctx) => {
      if (v.topic === "demo" && !v.company) {
        ctx.addIssue({ code: "custom", path: ["company"], message: C.formCompanyRequired });
      }
      if (v.topic === "question" && !v.message) {
        ctx.addIssue({ code: "custom", path: ["message"], message: C.formMessageRequired });
      }
    });
}

export type ContactRequestInput = z.infer<ReturnType<typeof contactRequestSchema>>;

let formShownAt: number | null = null;

/** Merkt sich, ab wann das Formular sichtbar war; daraus entsteht die Ausfüllzeit. */
export function markContactFormShown(): void {
  formShownAt = Date.now();
}

export async function sendContactRequest(input: ContactRequestInput): Promise<void> {
  const elapsedMs = formShownAt === null ? 0 : Date.now() - formShownAt;
  const supabase = createClient();
  const isDemo = input.topic === "demo";
  const { error } = await supabase.functions.invoke("send-contact-request", {
    body: {
      topic: input.topic,
      name: input.name,
      company: input.company,
      email: input.email,
      phone: input.phone,
      studios: isDemo ? input.studios : null,
      preferred_time: isDemo ? input.preferredTime : "",
      message: input.message,
      website: input.website,
      elapsed_ms: Math.round(elapsedMs),
      locale: getLocale(),
    },
  });
  if (!error) return;
  let code: ContactErrorCode = "generic";
  if (typeof error === "object" && "context" in error && error.context instanceof Response) {
    const body = await error.context.json().catch(() => null);
    if (body?.error === "rate_limited" || body?.error === "invalid_input") code = body.error;
  }
  throw new Error(code);
}
