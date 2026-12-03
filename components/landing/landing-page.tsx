"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  FileText,
  LayoutList,
  Mail,
  Monitor,
  Play,
  Repeat,
  Smartphone,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { LegalLinks } from "@/components/legal-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { PricingCalculator, formatEuro } from "@/components/landing/pricing-calculator";
import { DEFAULT_PRICING } from "@/lib/platformInvoices";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getLocale, LOCALES, persistLocale, t, type Locale } from "@/i18n";

const CONTACT_EMAIL = "info@class-y.de";

/** Echte App-Screens mit Demo-Daten (design/landing-prototyp/app-screens), als WebP vorbereitet. */
const SCREENS = "/landing/screens";
const VIDEO = "/landing/video";
const DESKTOP = { width: 1600, height: 800 };
const PHONE = { width: 780, height: 1688 };

function demoMailto(): string {
  const subject = encodeURIComponent(t.landing.demoMailSubject);
  const body = encodeURIComponent(t.landing.demoMailBody);
  return `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
}

function BrowserFrame({ src, alt, height, priority }: { src: string; alt: string; height: number; priority?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl bg-white shadow-[0_30px_70px_-24px_rgba(20,40,38,0.32)] ring-1 ring-black/5">
      <div className="flex h-[18px] items-center gap-1.5 bg-[#EFEDE9] px-3 sm:h-[26px]" aria-hidden="true">
        <i className="size-2 rounded-full bg-[#E8806F] sm:size-[9px]" />
        <i className="size-2 rounded-full bg-[#E9B04F] sm:size-[9px]" />
        <i className="size-2 rounded-full bg-[#86C08F] sm:size-[9px]" />
        <span className="ml-2.5 hidden h-4 w-56 rounded-[5px] bg-white px-2 text-[10px] leading-4 text-[#6B675F] not-italic sm:block">
          class-y.de
        </span>
      </div>
      <Image
        src={src}
        alt={alt}
        width={DESKTOP.width}
        height={height}
        unoptimized
        priority={priority}
        loading={priority ? undefined : "lazy"}
        className="block h-auto w-full"
      />
    </div>
  );
}

function PhoneFrame({ src, alt, priority, className }: { src: string; alt: string; priority?: boolean; className?: string }) {
  return (
    <div className={cn("rounded-[30px] bg-[#1C1B19] p-[7px] shadow-[0_24px_50px_-18px_rgba(20,40,38,0.45)]", className)}>
      <Image
        src={src}
        alt={alt}
        width={PHONE.width}
        height={PHONE.height}
        unoptimized
        priority={priority}
        loading={priority ? undefined : "lazy"}
        className="block h-auto w-full rounded-[23px]"
      />
    </div>
  );
}

function SectionHead({ kicker, title, text, className }: { kicker?: string; title: string; text?: string; className?: string }) {
  return (
    <div className={cn("mx-auto mb-10 max-w-2xl text-center sm:mb-11", className)}>
      {kicker && (
        <div className="mb-2.5 font-heading text-[13px] font-bold tracking-[0.12em] text-primary uppercase">{kicker}</div>
      )}
      <h2 className="font-heading text-[29px] leading-tight font-extrabold tracking-tight text-balance sm:text-[38px]">
        {title}
      </h2>
      {text && <p className="mt-3.5 text-base text-muted-foreground sm:text-lg">{text}</p>}
    </div>
  );
}

function CheckItem({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Check className="mt-[3px] size-5 flex-none text-primary" strokeWidth={2.4} />
      <span>{children}</span>
    </li>
  );
}

function Figure({ title, text, children, className }: { title: string; text: string; children: React.ReactNode; className?: string }) {
  return (
    <figure className={cn("m-0 rounded-2xl border border-border bg-card p-3 sm:p-[18px]", className)}>
      {children}
      <figcaption className="px-1 pt-4 pb-0.5">
        <b className="block font-heading text-[17px] font-bold">{title}</b>
        <span className="text-[15px] text-muted-foreground">{text}</span>
      </figcaption>
    </figure>
  );
}

function LanguageSwitch() {
  // getLocale statt getPreferredLocale: während der Hydration Deutsch wie das Server-HTML.
  const current = getLocale();
  function choose(locale: Locale) {
    if (locale === current) return;
    if (persistLocale(locale)) window.location.reload();
  }
  return (
    <div role="group" aria-label={t.landing.languageLabel} className="flex gap-3">
      {LOCALES.map((locale) => (
        <button
          key={locale}
          type="button"
          lang={locale}
          aria-pressed={locale === current}
          onClick={() => choose(locale)}
          className={cn("hover:underline", locale === current && "font-semibold text-foreground")}
        >
          {t.languages[locale]}
        </button>
      ))}
    </div>
  );
}

export function LandingPage() {
  const L = t.landing;
  const P = DEFAULT_PRICING;
  const [gallery, setGallery] = useState<"studios" | "trainers">("studios");
  const mailto = demoMailto();

  const nav = [
    { href: "#video", label: L.navVideo },
    { href: "#einblicke", label: L.navInsights },
    { href: "#trainer", label: L.navTrainers },
    { href: "#preise", label: L.navPricing },
    { href: "#fragen", label: L.navFaq },
  ];
  const strip = [
    { Icon: Smartphone, text: L.stripInstall },
    { Icon: LayoutList, text: L.stripStudios },
    { Icon: FileText, text: L.stripCreditNotes },
    { Icon: Repeat, text: L.stripCovers },
  ];
  const prices = [
    { label: L.priceBase, hint: L.priceBaseHint, amount: P.base_fee },
    { label: L.priceStudio, hint: fillTemplate(L.priceStudioHint, { n: P.free_studios_from }), amount: P.extra_studio_fee },
    { label: L.pricePerson, hint: L.pricePersonHint, amount: P.freelancer_fee },
    { label: L.priceEmployee, hint: L.priceEmployeeHint, amount: P.employee_fee },
  ];
  const priceNotes = [
    fillTemplate(L.priceNoteMinNet, { amount: formatEuro(P.freelancer_min_net) }),
    L.priceNoteVat,
    L.priceNoteCancel,
    L.priceNoteChanges,
  ];
  const faq = [
    { q: L.faq1Q, a: L.faq1A },
    { q: L.faq2Q, a: L.faq2A },
    { q: L.faq3Q, a: L.faq3A },
    { q: L.faq4Q, a: L.faq4A },
  ];
  const wrap = "mx-auto w-full max-w-[1160px] px-5 sm:px-6";

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-card/92 backdrop-blur-md">
        <div className={cn(wrap, "flex h-16 items-center justify-between gap-4")}>
          <Link href="/" className="text-2xl" aria-label="class-y">
            <Logo aria-hidden="true" />
          </Link>
          <nav aria-label={L.navLabel} className="hidden gap-6 font-heading text-[15px] font-semibold text-muted-foreground lg:flex">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="hover:text-foreground">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2 sm:gap-2.5">
            <ThemeToggle />
            <a href={mailto} className={cn(buttonVariants({ variant: "outline" }), "hidden h-9 px-3.5 font-heading sm:inline-flex")}>
              {L.demoCta}
            </a>
            <Link href="/login" className={cn(buttonVariants(), "h-9 px-3.5 font-heading")}>
              {t.auth.login}
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="overflow-hidden pt-10 pb-6 sm:pt-[72px] sm:pb-10">
          <div className={cn(wrap, "grid gap-7 sm:gap-11")}>
            <div className="mx-auto max-w-[820px] text-center">
              <span className="inline-flex items-center gap-2 rounded-full bg-primary-100/80 px-3.5 py-1 font-heading text-xs font-bold tracking-wide text-primary-700 uppercase dark:bg-primary-900/50 dark:text-primary-200">
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                {L.eyebrow}
              </span>
              <h1 className="mt-5 mb-4 font-heading text-[36px] leading-[1.06] font-extrabold tracking-tight text-balance sm:text-[56px]">
                {L.headline} <span className="text-primary">{L.headlineAccent}</span>
              </h1>
              <p className="mx-auto mb-7 max-w-[640px] text-[17px] text-muted-foreground sm:text-[19px]">{L.lead}</p>
              <div className="flex flex-wrap justify-center gap-3">
                <a href={mailto} className={cn(buttonVariants({ size: "lg" }), "h-12 w-full gap-2 px-6 font-heading text-[15px] sm:w-auto")}>
                  <Mail className="size-4" />
                  {L.demoCta}
                </a>
                <a
                  href="#video"
                  className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 w-full gap-2 px-6 font-heading text-[15px] sm:w-auto")}
                >
                  <Play className="size-4 fill-current" />
                  {L.watchVideo}
                </a>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                {L.trainerNote}{" "}
                <Link href="/login" className="font-semibold text-primary hover:underline">
                  {L.trainerNoteLink}
                </Link>
              </p>
            </div>
            <div className="relative mx-auto flex w-full max-w-[1060px] justify-center md:mb-10 md:block md:pr-[90px]" aria-hidden="true">
              <div className="hidden md:block">
                <BrowserFrame src={`${SCREENS}/studio-uebersicht.webp`} alt="" height={DESKTOP.height} priority />
              </div>
              <PhoneFrame
                src={`${SCREENS}/trainer-start.webp`}
                alt=""
                priority
                className="w-[250px] md:absolute md:right-0 md:-bottom-10 md:w-[220px]"
              />
            </div>
          </div>
        </section>

        <div className="border-y border-border bg-card">
          <div className={cn(wrap, "grid grid-cols-2 gap-3.5 py-5 lg:grid-cols-4 lg:gap-5")}>
            {strip.map(({ Icon, text }) => (
              <div key={text} className="flex items-center gap-2.5 font-heading text-sm font-semibold lg:text-[15px]">
                <Icon className="size-5 flex-none text-primary" strokeWidth={2} />
                {text}
              </div>
            ))}
          </div>
        </div>

        <section id="video" className="scroll-mt-16 py-14 sm:py-[88px]">
          <div className={wrap}>
            <SectionHead kicker={L.videoKicker} title={L.videoTitle} text={L.videoText} />
            {/* Querformat ab sm, Hochformat (9:16) auf dem Handy. preload="none": lädt erst beim Abspielen. */}
            <div className="mx-auto hidden max-w-[960px] overflow-hidden rounded-2xl bg-black shadow-[0_30px_80px_-30px_rgba(20,40,38,0.4)] sm:block">
              <video
                data-testid="video-wide"
                className="block aspect-video w-full"
                controls
                preload="none"
                playsInline
                poster={`${VIDEO}/poster-quer.webp`}
                aria-label={L.videoAria}
              >
                <source src={`${VIDEO}/werbevideo-1080p.mp4`} type="video/mp4" />
              </video>
            </div>
            <div className="mx-auto max-w-[min(100%,calc(78vh*9/16))] overflow-hidden rounded-2xl bg-black shadow-[0_30px_80px_-30px_rgba(20,40,38,0.4)] sm:hidden">
              <video
                data-testid="video-tall"
                className="block aspect-[9/16] w-full"
                controls
                preload="none"
                playsInline
                poster={`${VIDEO}/poster-hochformat.webp`}
                aria-label={L.videoAria}
              >
                <source src={`${VIDEO}/werbevideo-hochformat-1080x1920.mp4`} type="video/mp4" />
              </video>
            </div>
            <p className="mt-3.5 text-center text-sm text-muted-foreground">{L.videoMeta}</p>
          </div>
        </section>

        <section id="einblicke" className="scroll-mt-16 border-y border-border bg-card py-14 sm:py-[88px]">
          <div className={wrap}>
            <SectionHead kicker={L.insightsKicker} title={L.insightsTitle} text={L.insightsText} className="mb-7" />
            <div className="mb-9 text-center">
              <div role="group" aria-label={L.galleryLabel} className="inline-flex gap-1 rounded-full border border-border bg-muted p-1">
                {(
                  [
                    ["studios", L.galleryStudios],
                    ["trainers", L.galleryTrainers],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={gallery === key}
                    onClick={() => setGallery(key)}
                    className={cn(
                      "rounded-full px-[18px] py-2 font-heading text-sm font-bold text-muted-foreground",
                      gallery === key && "bg-card text-foreground shadow-sm"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {gallery === "studios" ? (
              <div className="mx-auto grid max-w-[1040px] gap-7">
                <Figure title={L.shotStudioOverviewTitle} text={L.shotStudioOverviewText}>
                  <div className="rounded-[10px] bg-background p-3 sm:p-[22px]">
                    <BrowserFrame src={`${SCREENS}/studio-uebersicht.webp`} alt={L.shotStudioOverviewAlt} height={800} />
                  </div>
                </Figure>
                <Figure title={L.shotStudioBillingTitle} text={L.shotStudioBillingText}>
                  <div className="rounded-[10px] bg-background p-3 sm:p-[22px]">
                    <BrowserFrame src={`${SCREENS}/studio-abrechnung.webp`} alt={L.shotStudioBillingAlt} height={840} />
                  </div>
                </Figure>
              </div>
            ) : (
              <div className="grid gap-7 md:grid-cols-3">
                <Figure title={L.shotTrainerDesktopTitle} text={L.shotTrainerDesktopText} className="md:col-span-3">
                  <div className="rounded-[10px] bg-background p-3 sm:p-[22px]">
                    <BrowserFrame src={`${SCREENS}/trainer-uebersicht-desktop.webp`} alt={L.shotTrainerDesktopAlt} height={720} />
                  </div>
                </Figure>
                {[
                  ["trainer-kurs-eintragen", L.shotLogCourseTitle, L.shotLogCourseText, L.shotLogCourseAlt],
                  ["trainer-meine-kurse", L.shotMyCoursesTitle, L.shotMyCoursesText, L.shotMyCoursesAlt],
                  ["trainer-gutschrift", L.shotCreditNoteTitle, L.shotCreditNoteText, L.shotCreditNoteAlt],
                ].map(([file, title, text, alt]) => (
                  <Figure key={file} title={title} text={text}>
                    <div className="flex max-h-[470px] items-start justify-center overflow-hidden rounded-[10px] bg-background px-3 pt-3 sm:px-[22px] sm:pt-[22px]">
                      <PhoneFrame src={`${SCREENS}/${file}.webp`} alt={alt} className="w-[66%] md:w-[78%]" />
                    </div>
                  </Figure>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="py-14 sm:py-[88px]">
          <div className={wrap}>
            <SectionHead kicker={L.benefitsKicker} title={L.benefitsTitle} />
            <div className="grid gap-7 md:grid-cols-2">
              {[
                {
                  Icon: Monitor,
                  title: L.benefitStudiosTitle,
                  sub: L.benefitStudiosSub,
                  items: [L.benefitStudios1, L.benefitStudios2, L.benefitStudios3, L.benefitStudios4],
                },
                {
                  Icon: Smartphone,
                  title: L.benefitTrainersTitle,
                  sub: L.benefitTrainersSub,
                  items: [L.benefitTrainers1, L.benefitTrainers2, L.benefitTrainers3, L.benefitTrainers4],
                },
              ].map(({ Icon, title, sub, items }) => (
                <div key={title} className="rounded-2xl border border-border bg-card p-6 sm:p-[34px]">
                  <div className="mb-[18px] flex size-[46px] items-center justify-center rounded-xl bg-primary-50 text-primary dark:bg-primary-900/40">
                    <Icon className="size-[22px]" strokeWidth={2} />
                  </div>
                  <h3 className="mb-1.5 font-heading text-2xl font-extrabold">{title}</h3>
                  <p className="mb-[18px] text-muted-foreground">{sub}</p>
                  <ul className="grid gap-3">
                    {items.map((item) => (
                      <CheckItem key={item}>{item}</CheckItem>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section
          id="trainer"
          className="scroll-mt-16 border-y border-primary-100 bg-primary-50 py-14 sm:py-[88px] dark:border-primary-900 dark:bg-primary-950/40"
        >
          <div className={wrap}>
            <SectionHead kicker={L.trainerKicker} title={L.trainerTitle} text={L.trainerText} />
            <ol className="grid gap-6 md:grid-cols-3">
              {[
                [L.step1Title, L.step1Text],
                [L.step2Title, L.step2Text],
                [L.step3Title, L.step3Text],
              ].map(([title, text], i) => (
                <li key={title} className="rounded-2xl border border-primary-100 bg-card p-7 dark:border-primary-900">
                  <div className="mb-4 flex size-9 items-center justify-center rounded-full bg-primary font-heading text-base font-extrabold text-primary-foreground">
                    {i + 1}
                  </div>
                  <h3 className="mb-1.5 font-heading text-[19px] font-bold">{title}</h3>
                  <p className="text-base text-muted-foreground">{text}</p>
                </li>
              ))}
            </ol>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5 text-[15px] text-muted-foreground">
              <Link href="/login" className={cn(buttonVariants({ size: "lg" }), "h-12 px-6 font-heading text-[15px]")}>
                {t.auth.login}
              </Link>
              <span>{L.trainerNoInvite}</span>
            </div>
          </div>
        </section>

        <section id="preise" className="scroll-mt-16 py-14 sm:py-[88px]">
          <div className={wrap}>
            <SectionHead
              kicker={L.pricingKicker}
              title={L.pricingTitle}
              text={fillTemplate(L.pricingText, { base: formatEuro(P.base_fee) })}
            />
            <div className="grid items-start gap-7 md:grid-cols-2">
              <div className="rounded-2xl border border-border bg-card p-5 sm:p-[30px]">
                <h3 className="mb-4 font-heading text-xl font-extrabold">{L.priceListTitle}</h3>
                {prices.map((p) => (
                  <div key={p.label} className="flex justify-between gap-4 border-b border-border py-3 last:border-b-0">
                    <span>
                      {p.label}
                      <small className="block text-sm text-muted-foreground">{p.hint}</small>
                    </span>
                    <b className="font-heading text-lg font-extrabold whitespace-nowrap">{formatEuro(p.amount)}</b>
                  </div>
                ))}
                <ul className="mt-4 grid gap-2 border-t border-border pt-4 text-[15px] text-muted-foreground">
                  {priceNotes.map((note) => (
                    <CheckItem key={note}>{note}</CheckItem>
                  ))}
                </ul>
              </div>
              <PricingCalculator />
            </div>
          </div>
        </section>

        <section id="demo" className="scroll-mt-16 pb-14 sm:pb-[88px]">
          <div className={wrap}>
            <div className="grid items-center gap-8 rounded-2xl border border-border bg-card p-6 shadow-[0_20px_50px_-30px_rgba(20,40,38,0.25)] sm:p-10 md:grid-cols-[1.1fr_0.9fr]">
              <div>
                <div className="mb-2.5 font-heading text-[13px] font-bold tracking-[0.12em] text-primary uppercase">{L.demoKicker}</div>
                <h2 className="mb-3.5 font-heading text-[29px] leading-tight font-extrabold tracking-tight sm:text-[38px]">{L.demoTitle}</h2>
                <p className="mb-5 text-base text-muted-foreground sm:text-lg">{L.demoText}</p>
                <ul className="grid gap-3">
                  {[L.demoItem1, L.demoItem2, L.demoItem3].map((item) => (
                    <CheckItem key={item}>{item}</CheckItem>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl bg-primary-50 p-6 text-center dark:bg-primary-950/40">
                <a
                  href={mailto}
                  data-testid="demo-mailto"
                  className={cn(buttonVariants({ size: "lg" }), "h-12 w-full gap-2 px-6 font-heading text-[15px]")}
                >
                  <Mail className="size-4" />
                  {L.demoCta}
                </a>
                <p className="mt-3 text-sm text-muted-foreground">
                  {fillTemplate(L.demoMailHint, { email: CONTACT_EMAIL })}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="fragen" className="scroll-mt-16 pb-6 sm:pb-8">
          <div className={wrap}>
            <SectionHead title={L.faqTitle} />
            <div className="mx-auto max-w-[780px]">
              {faq.map(({ q, a }) => (
                <details key={q} className="group mb-3 rounded-xl border border-border bg-card px-[22px] py-[18px]">
                  <summary className="flex cursor-pointer list-none justify-between gap-4 font-heading text-[17px] font-bold [&::-webkit-details-marker]:hidden">
                    {q}
                    <span className="text-[22px] leading-none text-primary group-open:hidden" aria-hidden="true">+</span>
                    <span className="hidden text-[22px] leading-none text-primary group-open:inline" aria-hidden="true">–</span>
                  </summary>
                  <p className="mt-2.5 text-muted-foreground">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section id="kontakt" className="scroll-mt-16 pb-14 sm:pb-[88px]">
          <div className={wrap}>
            <div className="mx-auto flex max-w-[780px] flex-col items-center gap-4 rounded-2xl border border-border bg-card px-6 py-8 text-center sm:flex-row sm:justify-between sm:text-left">
              <div>
                <h2 className="font-heading text-xl font-extrabold">{L.contactTitle}</h2>
                <p className="mt-1 text-muted-foreground">{L.contactText}</p>
              </div>
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                data-testid="contact-mail"
                aria-label={fillTemplate(L.contactMailLabel, { email: CONTACT_EMAIL })}
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 flex-none gap-2 px-5 font-heading text-[15px]")}
              >
                <Mail className="size-4" />
                {CONTACT_EMAIL}
              </a>
            </div>
          </div>
        </section>

        <section className="bg-primary py-14 text-center sm:py-[72px] dark:border-y dark:border-primary/30 dark:bg-[color-mix(in_oklab,var(--primary)_10%,var(--background))]">
          <div className={wrap}>
            <h2 className="mb-2.5 font-heading text-[27px] font-extrabold text-primary-foreground sm:text-[34px] dark:text-foreground">
              {L.finalTitle}
            </h2>
            <p className="mb-7 text-lg text-primary-foreground/85 dark:text-muted-foreground">{L.finalText}</p>
            <div className="flex flex-wrap justify-center gap-3">
              <a
                href={mailto}
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "h-12 w-full border-white/40 bg-transparent px-6 font-heading text-[15px] text-primary-foreground hover:bg-white/10 hover:text-primary-foreground sm:w-auto dark:border-border dark:text-foreground"
                )}
              >
                {L.demoCta}
              </a>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "h-12 w-full gap-2 bg-primary-foreground px-6 font-heading text-[15px] text-primary hover:bg-primary-foreground/90 sm:w-auto dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"
                )}
              >
                {t.auth.login}
                <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-card py-6 text-sm text-muted-foreground">
        <div className={cn(wrap, "flex flex-wrap items-center justify-between gap-4")}>
          <div className="text-lg">
            <Logo aria-hidden="true" />
          </div>
          <LegalLinks />
          <a href={`mailto:${CONTACT_EMAIL}`} data-testid="footer-mail" className="hover:underline">
            {CONTACT_EMAIL}
          </a>
          <LanguageSwitch />
          <p>{L.footerCopyright}</p>
        </div>
      </footer>
    </div>
  );
}
