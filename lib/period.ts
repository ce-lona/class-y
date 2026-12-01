import { fillTemplate, toLocalISO } from "@/lib/format";
import { t } from "@/i18n";

export type PeriodUnit = "day" | "week" | "month" | "quarter" | "year" | "custom";

/** Zeitraum relativ zu heute: offset 0 = heute/aktuelle Woche/Monat/…, -1 = davor (unbegrenzt zurück). */
export interface Period {
  unit: PeriodUnit;
  offset: number;
  /** Nur für unit "custom" (ISO-Datum). */
  from?: string;
  to?: string;
}

export const DEFAULT_PERIOD: Period = { unit: "week", offset: 0 };

export function mondayOf(date: Date): Date {
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + diff);
}

/** ISO-Kalenderwoche nach DIN 1355 / ISO 8601. */
export function isoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function bounds(period: Period, now = new Date()): { start: Date; end: Date } {
  switch (period.unit) {
    case "day": {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + period.offset);
      return { start, end: new Date(start) };
    }
    case "week": {
      const start = mondayOf(now);
      start.setDate(start.getDate() + 7 * period.offset);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return { start, end };
    }
    case "month": {
      const start = new Date(now.getFullYear(), now.getMonth() + period.offset, 1);
      return { start, end: new Date(start.getFullYear(), start.getMonth() + 1, 0) };
    }
    case "quarter": {
      const q = Math.floor(now.getMonth() / 3) + period.offset;
      const start = new Date(now.getFullYear(), q * 3, 1);
      return { start, end: new Date(start.getFullYear(), start.getMonth() + 3, 0) };
    }
    case "year": {
      const start = new Date(now.getFullYear() + period.offset, 0, 1);
      return { start, end: new Date(start.getFullYear(), 11, 31) };
    }
    case "custom": {
      const today = toLocalISO(now);
      const from = period.from ?? today;
      const to = period.to && period.to >= from ? period.to : from;
      const [fy, fm, fd] = from.split("-").map(Number);
      const [ty, tm, td] = to.split("-").map(Number);
      return { start: new Date(fy, fm - 1, fd), end: new Date(ty, tm - 1, td) };
    }
  }
}

/** Ganze Tage zwischen zwei Kalenderdaten (sommerzeitfest). */
function dayDiff(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 86400000);
}

/** Zeitraum der Einheit, der das Datum enthält (für die Auswahl per Kalender). */
export function periodContaining(unit: Exclude<PeriodUnit, "custom">, date: Date, now = new Date()): Period {
  switch (unit) {
    case "day":
      return { unit, offset: dayDiff(now, date) };
    case "week":
      return { unit, offset: Math.round(dayDiff(mondayOf(now), mondayOf(date)) / 7) };
    case "month":
      return { unit, offset: (date.getFullYear() - now.getFullYear()) * 12 + date.getMonth() - now.getMonth() };
    case "quarter":
      return {
        unit,
        offset:
          (date.getFullYear() - now.getFullYear()) * 4 +
          Math.floor(date.getMonth() / 3) -
          Math.floor(now.getMonth() / 3),
      };
    case "year":
      return { unit, offset: date.getFullYear() - now.getFullYear() };
  }
}

/** Erster Tag des Zeitraums als Datum (Startpunkt für die Kalenderauswahl). */
export function periodStart(period: Period, now = new Date()): Date {
  return bounds(period, now).start;
}

export function getRange(period: Period, now = new Date()): { from: string; to: string } {
  const { start, end } = bounds(period, now);
  return { from: toLocalISO(start), to: toLocalISO(end) };
}

const dm = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}.`;
const dmy = (d: Date) => `${dm(d)}${d.getFullYear()}`;

export function periodLabel(period: Period, now = new Date()): string {
  const { start, end } = bounds(period, now);
  switch (period.unit) {
    case "day": {
      const weekday = (start.getDay() || 7) as keyof typeof t.plans.weekdaysShort;
      const label = `${t.plans.weekdaysShort[weekday]}, ${dm(start)}`;
      return start.getFullYear() === now.getFullYear() ? label : `${label}${start.getFullYear()}`;
    }
    case "week": {
      const label = fillTemplate(t.period.weekLabel, {
        week: isoWeek(start),
        from: dm(start),
        to: dm(end),
      });
      return start.getFullYear() === now.getFullYear() ? label : `${label}${end.getFullYear()}`;
    }
    case "month":
      return `${t.period.months[start.getMonth()]} ${start.getFullYear()}`;
    case "quarter":
      return fillTemplate(t.period.quarterLabel, {
        quarter: Math.floor(start.getMonth() / 3) + 1,
        year: start.getFullYear(),
      });
    case "year":
      return String(start.getFullYear());
    case "custom":
      return `${dmy(start)}–${dmy(end)}`;
  }
}

/**
 * Platzhalter mit der größtmöglichen Breite des Labels je Einheit. Unsichtbar unter das Label
 * gelegt, damit die Steuerung beim Blättern nicht breiter oder schmaler wird (Ziffern sind tabular).
 */
export function widestPeriodLabel(unit: PeriodUnit): string {
  switch (unit) {
    case "day":
      return `${t.plans.weekdaysShort[1]}, 88.88.8888`;
    case "week":
      return fillTemplate(t.period.weekLabel, { week: 88, from: "88.88.", to: "88.88.8888" });
    case "month": {
      const longest = t.period.months.reduce((a, b) => (b.length > a.length ? b : a));
      return `${longest} 8888`;
    }
    case "quarter":
      return fillTemplate(t.period.quarterLabel, { quarter: 8, year: 8888 });
    case "year":
      return "8888";
    case "custom":
      return "88.88.8888–88.88.8888";
  }
}

/** Alle Tage im Zeitraum (für Listen über Tag, Woche, Monat, Quartal, Jahr). */
export function getDaysInRange(
  period: Period,
  now = new Date(),
): { weekday: number; isoDate: string; isToday: boolean }[] {
  const { start, end } = bounds(period, now);
  const today = toLocalISO(now);
  const days: { weekday: number; isoDate: string; isToday: boolean }[] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const isoDate = toLocalISO(d);
    days.push({ weekday: d.getDay() === 0 ? 7 : d.getDay(), isoDate, isToday: isoDate === today });
  }
  return days;
}

/** Einheiten, die der Kurs-Kalender anbietet (Quartal und Jahr gibt es nur in der Liste). */
export const CALENDAR_UNITS = ["day", "week", "month"] as const;

/**
 * Zeitraum für den Kalender: Tag, Woche und Monat bleiben, Quartal/Jahr/eigener Zeitraum werden zum
 * Monat (der aktuelle, falls heute im Zeitraum liegt, sonst der erste Monat des Zeitraums).
 */
export function toCalendarPeriod(period: Period, now = new Date()): Period {
  if ((CALENDAR_UNITS as readonly string[]).includes(period.unit)) return period;
  const { start, end } = bounds(period, now);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (start <= today && today <= end) return { unit: "month", offset: 0 };
  return periodContaining("month", start, now);
}
