"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSendContactRequest } from "@/hooks/useContactRequest";
import {
  CONTACT_LIMITS,
  CONTACT_STUDIO_COUNTS,
  contactRequestSchema,
  markContactFormShown,
  type ContactRequestInput,
  type ContactTopic,
} from "@/lib/contact";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const pill =
  "rounded-full border border-border bg-card px-3.5 py-2 font-heading text-sm font-semibold transition-colors aria-pressed:border-primary aria-pressed:bg-primary-50 aria-pressed:text-primary-700 dark:aria-pressed:bg-primary-900/40 dark:aria-pressed:text-primary-200";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-sm text-destructive">{message}</p>;
}

/**
 * Demo-Anfrage oder allgemeine Frage, ohne Anmeldung. `topic` kommt von außen, damit die
 * Demo-Buttons der Seite das Formular auf „Demo-Termin“ stellen können.
 */
export function ContactForm({
  topic,
  onTopicChange,
  contactEmail,
}: {
  topic: ContactTopic;
  onTopicChange: (topic: ContactTopic) => void;
  contactEmail: string;
}) {
  const L = t.landing;
  const send = useSendContactRequest();
  const schema = useMemo(() => contactRequestSchema(), []);
  // Ab hier zählt die Ausfüllzeit (Spamschutz in der Edge Function).
  useEffect(() => markContactFormShown(), []);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<ContactRequestInput>({
    resolver: zodResolver(schema),
    defaultValues: {
      topic,
      name: "",
      company: "",
      email: "",
      phone: "",
      studios: null,
      preferredTime: "",
      message: "",
      website: "",
    },
  });

  useEffect(() => {
    setValue("topic", topic);
  }, [topic, setValue]);

  const isDemo = topic === "demo";

  const onSubmit = handleSubmit((input) => send.mutate(input));

  if (send.isSuccess) {
    return (
      <div data-testid="contact-success" role="status" className="rounded-2xl border border-border bg-card p-8 text-center">
        <CheckCircle2 className="mx-auto mb-4 size-12 text-primary" strokeWidth={1.75} />
        <h3 className="mb-2 font-heading text-xl font-extrabold">{L.formSuccessTitle}</h3>
        <p className="text-muted-foreground">{L.formSuccessText}</p>
      </div>
    );
  }

  const errorCode = send.error?.message;
  const errorText =
    errorCode === "rate_limited"
      ? L.formErrorRateLimited
      : errorCode === "invalid_input"
        ? L.formErrorInvalid
        : fillTemplate(L.formErrorGeneric, { email: contactEmail });

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      data-testid="contact-form"
      className="rounded-2xl border border-border bg-card p-5 shadow-[0_20px_50px_-30px_rgba(20,40,38,0.25)] sm:p-7"
    >
      <div className="mb-5">
        <p className="mb-2 font-heading text-sm font-semibold">{L.formTopic}</p>
        <div role="group" aria-label={L.formTopic} className="flex flex-wrap gap-2">
          {(
            [
              ["demo", L.formTopicDemo],
              ["question", L.formTopicQuestion],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={topic === value} onClick={() => onTopicChange(value)} className={pill}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="contact-name" className="mb-1.5 font-heading font-semibold">
            {L.formName}
          </Label>
          <Input id="contact-name" autoComplete="name" maxLength={CONTACT_LIMITS.name} aria-invalid={!!errors.name} {...register("name")} />
          <FieldError message={errors.name?.message} />
        </div>
        <div>
          <Label htmlFor="contact-company" className="mb-1.5 font-heading font-semibold">
            {isDemo ? L.formCompany : `${L.formCompany} ${L.formOptional}`}
          </Label>
          <Input
            id="contact-company"
            autoComplete="organization"
            maxLength={CONTACT_LIMITS.company}
            aria-invalid={!!errors.company}
            {...register("company")}
          />
          <FieldError message={errors.company?.message} />
        </div>
        <div>
          <Label htmlFor="contact-email" className="mb-1.5 font-heading font-semibold">
            {L.formEmail}
          </Label>
          <Input
            id="contact-email"
            type="email"
            autoComplete="email"
            maxLength={CONTACT_LIMITS.email}
            aria-invalid={!!errors.email}
            {...register("email")}
          />
          <FieldError message={errors.email?.message} />
        </div>
        <div>
          <Label htmlFor="contact-phone" className="mb-1.5 font-heading font-semibold">
            {L.formPhone} {L.formOptional}
          </Label>
          <Input id="contact-phone" type="tel" autoComplete="tel" maxLength={CONTACT_LIMITS.phone} {...register("phone")} />
        </div>
      </div>

      {isDemo && (
        <div className="mt-4 grid gap-4">
          <div>
            <p className="mb-2 font-heading text-sm font-semibold">{L.formStudios}</p>
            <Controller
              control={control}
              name="studios"
              render={({ field }) => (
                <div role="group" aria-label={L.formStudios} className="flex flex-wrap gap-2">
                  {CONTACT_STUDIO_COUNTS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      aria-pressed={field.value === count}
                      onClick={() => field.onChange(field.value === count ? null : count)}
                      className={pill}
                    >
                      {L.formStudioCounts[count]}
                    </button>
                  ))}
                </div>
              )}
            />
          </div>
          <div>
            <Label htmlFor="contact-preferred" className="mb-1.5 font-heading font-semibold">
              {L.formPreferredTime} {L.formOptional}
            </Label>
            <Input
              id="contact-preferred"
              placeholder={L.formPreferredTimePlaceholder}
              maxLength={CONTACT_LIMITS.preferred}
              {...register("preferredTime")}
            />
          </div>
        </div>
      )}

      <div className="mt-4">
        <Label htmlFor="contact-message" className="mb-1.5 font-heading font-semibold">
          {isDemo ? `${L.formMessage} ${L.formOptional}` : L.formMessage}
        </Label>
        <textarea
          id="contact-message"
          rows={4}
          maxLength={CONTACT_LIMITS.message}
          placeholder={isDemo ? L.formMessagePlaceholderDemo : L.formMessagePlaceholderQuestion}
          aria-invalid={!!errors.message}
          {...register("message")}
          className="w-full min-w-0 resize-y rounded-lg border border-input bg-card px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm"
        />
        <FieldError message={errors.message?.message} />
      </div>

      {/* Honeypot: für Menschen unsichtbar, Bots füllen es aus. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="contact-website">Website</label>
        <input id="contact-website" type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
      </div>

      <p className="mt-4 text-sm text-muted-foreground">
        {L.formPrivacyBefore}{" "}
        <Link href="/datenschutz" className="text-primary underline-offset-2 hover:underline">
          {L.formPrivacyLink}
        </Link>
        {L.formPrivacyAfter}
      </p>

      {send.isError && (
        <p role="alert" data-testid="contact-error" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errorText}
        </p>
      )}

      <Button type="submit" size="lg" disabled={send.isPending} className={cn("mt-5 h-12 w-full font-heading text-[15px]")}>
        {send.isPending ? L.formSending : isDemo ? L.formSubmitDemo : L.formSubmitQuestion}
      </Button>
    </form>
  );
}
