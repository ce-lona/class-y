import { REFERRAL_BONUS_EUR, REFERRAL_EMAIL } from "@/constants/referral";
import { intlLocale, t } from "@/i18n";

/** Bonusbetrag ohne Nachkommastellen: „100 €“ bzw. „€100“. */
export function formatReferralAmount(): string {
  return new Intl.NumberFormat(intlLocale(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(REFERRAL_BONUS_EUR);
}

/** E-Mail-Link mit vorbereitetem Betreff und Text für die Meldung einer Empfehlung. */
export function referralMailto(): string {
  const r = t.referral;
  return `mailto:${REFERRAL_EMAIL}?subject=${encodeURIComponent(r.mailSubject)}&body=${encodeURIComponent(r.mailBody)}`;
}
