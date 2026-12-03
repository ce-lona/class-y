import type { Messages } from "./types";

export const referralEn: Messages["referral"] = {
  pageTitle: "class-y referral bonus",
  eyebrow: "For trainers",
  headline: "class-y referral bonus: {amount} for your recommendation",
  lead: "Know a studio that could use class-y? Recommend us: as soon as the studio keeps using class-y after the trial and has paid its first invoice, you get {amount}, and again for every further new studio.",
  recommendCta: "Recommend a studio",
  recommendHint: "By email to {email}",
  mailSubject: "Recommendation for class-y",
  mailBody:
    "Hello class-y team,\n\nI would like to recommend a studio.\n\nStudio:\nContact person (name, email or phone):\nMy name:\n\nBest regards",
  stepsTitle: "How it works",
  steps: [
    { title: "Recommend a studio", text: "Tell us which studio you recommend before it contacts us itself." },
    { title: "The studio starts with class-y", text: "After the trial it keeps using class-y and pays its first invoice." },
    { title: "You get {amount}", text: "By bank transfer, and again for every further new studio." },
  ],
  termsTitle: "Terms",
  terms: [
    "The bonus applies to companies (studios or chains) that do not use class-y yet and that we are not already in talks with.",
    "It becomes due once the company has paid its first class-y invoice after the trial. Each new company earns {amount} once.",
    "Existing customers are excluded, even if they open another studio, as is recommending your own company.",
    "Report your recommendation by email to {email} with the studio's name and a contact person. If a studio is recommended more than once, the first report counts.",
    "The bonus is paid by bank transfer; {amount} is the final amount. You are responsible for paying tax on it.",
    "We may change or end the programme at any time for future recommendations. Recommendations already reported keep the terms that applied when they were reported.",
  ],
  privacyTitle: "Privacy",
  privacyText:
    "For the recommendation we process your name, your email address, the details of the studio and, for the payout, your bank details, solely to handle the bonus.",
  privacyLink: "Privacy policy",
  login: "Sign in",

  notice: {
    eyebrow: "New: class-y referral bonus",
    title: "{amount} for recommending a studio",
    text: "Know a studio that could use class-y? Recommend us and get {amount} for every new studio.",
    steps: [
      { title: "Recommend a studio", text: "Send us a short email before the studio contacts us." },
      { title: "The studio starts with class-y", text: "After the trial it pays its first invoice." },
      { title: "You get {amount}", text: "By bank transfer, and again for every further new studio." },
    ],
    fine: "Only for studios that do not use class-y yet.",
    more: "Show me more",
    later: "Remind me later",
    skip: "Skip",
  },
};
