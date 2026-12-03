"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { DEFAULT_PRICING } from "@/lib/platformInvoices";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

/** Listenpreise wie auf der class-y-Rechnung (Fallback in platform_invoice_compute). */
const P = DEFAULT_PRICING;
const MAX_COUNT = 999;
const MAX_FEE = 10;
const FEE_STEP = 0.5;
/** Vorschlag für die Verwaltungspauschale je Gutschrift. */
const DEFAULT_FEE = 2.5;

export function formatEuro(amount: number): string {
  return new Intl.NumberFormat(intlLocale(), { style: "currency", currency: "EUR" }).format(amount);
}

function formatFee(amount: number): string {
  return new Intl.NumberFormat(intlLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function parseFee(value: string): number {
  const n = parseFloat(value.replace(",", "."));
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(MAX_FEE, Math.max(0, n)) * 100) / 100;
}

function clampCount(value: number, min: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(MAX_COUNT, Math.max(min, Math.floor(value)));
}

type Line = { label: string; amount: number; testId: string };

/** Monatlicher Preis nach Listenpreis; gleiche Regeln wie platform_invoice_compute. */
export function computeMonthlyPrice(input: {
  studios: number;
  freelancers: number;
  employeesDoc: number;
  employees: number;
}) {
  const freeFrom: number | null = P.free_studios_from;
  const extra = Math.max(0, input.studios - 1);
  const paidStudios = freeFrom === null ? extra : Math.max(0, Math.min(input.studios, freeFrom - 1) - 1);
  const freeStudios = extra - paidStudios;
  const people = input.freelancers + input.employeesDoc;
  const total =
    P.base_fee + paidStudios * P.extra_studio_fee + people * P.freelancer_fee + input.employees * P.employee_fee;
  return { paidStudios, freeStudios, people, total };
}

function Stepper({
  id,
  label,
  value,
  display,
  onStep,
  onInput,
  inputMode,
}: {
  id: string;
  label: string;
  value: number;
  display?: string;
  onStep: (delta: 1 | -1) => void;
  onInput: (raw: string) => void;
  inputMode: "numeric" | "decimal";
}) {
  const L = t.landing;
  return (
    <div className="flex flex-none items-center gap-1.5">
      <button
        type="button"
        onClick={() => onStep(-1)}
        aria-label={fillTemplate(L.calcLess, { label })}
        className="flex size-10 items-center justify-center rounded-lg border border-primary-200 bg-card text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-800 dark:text-primary-200"
      >
        <Minus className="size-4" />
      </button>
      <input
        id={id}
        type="text"
        inputMode={inputMode}
        value={display ?? String(value)}
        onChange={(e) => onInput(e.target.value)}
        className="h-10 w-16 rounded-lg border border-border bg-card text-center font-heading text-base font-bold focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      />
      <button
        type="button"
        onClick={() => onStep(1)}
        aria-label={fillTemplate(L.calcMore, { label })}
        className="flex size-10 items-center justify-center rounded-lg border border-primary-200 bg-card text-primary-700 transition-colors hover:border-primary-400 dark:border-primary-800 dark:text-primary-200"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

function CalcRow({ htmlFor, label, hint, children }: { htmlFor?: string; label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <label htmlFor={htmlFor} className="font-heading text-[15px] font-semibold">
        {label}
        <small className="block font-sans text-[13px] font-normal text-muted-foreground">{hint}</small>
      </label>
      {children}
    </div>
  );
}

export function PricingCalculator() {
  const L = t.landing;
  const [studios, setStudios] = useState(1);
  const [freelancers, setFreelancers] = useState(10);
  const [employeesDoc, setEmployeesDoc] = useState(2);
  const [employees, setEmployees] = useState(0);
  const [feeOn, setFeeOn] = useState(true);
  const [feeText, setFeeText] = useState<string | null>(null);
  const fee = feeText === null ? DEFAULT_FEE : parseFee(feeText);

  const { paidStudios, freeStudios, people, total } = computeMonthlyPrice({
    studios,
    freelancers,
    employeesDoc,
    employees,
  });

  const lines: Line[] = [{ label: L.calcLineBase, amount: P.base_fee, testId: "calc-line-base" }];
  if (paidStudios > 0)
    lines.push({
      label: fillTemplate(paidStudios === 1 ? L.calcLineStudiosOne : L.calcLineStudios, { n: paidStudios }),
      amount: paidStudios * P.extra_studio_fee,
      testId: "calc-line-studios",
    });
  if (freeStudios > 0)
    lines.push({
      label: fillTemplate(freeStudios === 1 ? L.calcLineFreeStudiosOne : L.calcLineFreeStudios, { n: freeStudios }),
      amount: 0,
      testId: "calc-line-free-studios",
    });
  if (people > 0)
    lines.push({
      label: fillTemplate(people === 1 ? L.calcLinePeopleOne : L.calcLinePeople, { n: people }),
      amount: people * P.freelancer_fee,
      testId: "calc-line-people",
    });
  if (employees > 0)
    lines.push({
      label: fillTemplate(L.calcLineEmployees, { n: employees }),
      amount: employees * P.employee_fee,
      testId: "calc-line-employees",
    });

  // Die Pauschale ziehen Studios nur von Gutschriften ab, also nur bei Freiberuflichen.
  const covered = freelancers * fee;
  const remaining = Math.max(0, total - covered);
  const minNet = formatEuro(P.freelancer_min_net);

  const counters = [
    { id: "calc-studios", label: L.calcStudios, hint: L.calcStudiosHint, value: studios, set: setStudios, min: 1 },
    {
      id: "calc-freelancers",
      label: L.calcFreelancers,
      hint: fillTemplate(L.calcFreelancersHint, { amount: minNet }),
      value: freelancers,
      set: setFreelancers,
      min: 0,
    },
    { id: "calc-employees-doc", label: L.calcEmployeesDoc, hint: L.calcEmployeesDocHint, value: employeesDoc, set: setEmployeesDoc, min: 0 },
    { id: "calc-employees", label: L.calcEmployees, hint: L.calcEmployeesHint, value: employees, set: setEmployees, min: 0 },
  ];

  return (
    <div className="rounded-2xl border border-primary-100 bg-primary-50 p-5 sm:p-7 dark:border-primary-900 dark:bg-primary-950/40">
      <h3 className="mb-3 font-heading text-xl font-extrabold">{L.calcTitle}</h3>
      {counters.map((c) => (
        <CalcRow key={c.id} htmlFor={c.id} label={c.label} hint={c.hint}>
          <Stepper
            id={c.id}
            label={c.label}
            value={c.value}
            inputMode="numeric"
            onStep={(delta) => c.set(clampCount(c.value + delta, c.min))}
            onInput={(raw) => c.set(clampCount(parseInt(raw, 10), c.min))}
          />
        </CalcRow>
      ))}

      <div className="mt-1.5 border-t border-primary-100 pt-3 dark:border-primary-900">
        <CalcRow label={L.calcFee} hint={L.calcFeeHint}>
          <div
            role="group"
            aria-label={L.calcFee}
            className="flex flex-none rounded-full border border-primary-200 bg-card p-[3px] dark:border-primary-800"
          >
            {[
              { on: false, label: L.calcFeeNo },
              { on: true, label: L.calcFeeYes },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                aria-pressed={feeOn === o.on}
                onClick={() => setFeeOn(o.on)}
                className={cn(
                  "rounded-full px-4 py-2 font-heading text-sm font-semibold text-muted-foreground transition-colors",
                  feeOn === o.on && "bg-primary-700 text-white dark:bg-primary"
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </CalcRow>
        {feeOn && (
          <CalcRow htmlFor="calc-fee" label={L.calcFeeAmount} hint={L.calcFeeAmountHint}>
            <Stepper
              id="calc-fee"
              label={L.calcFeeAmount}
              value={fee}
              display={feeText ?? formatFee(fee)}
              inputMode="decimal"
              onStep={(delta) => setFeeText(formatFee(parseFee(String(fee + delta * FEE_STEP))))}
              onInput={setFeeText}
            />
          </CalcRow>
        )}
      </div>

      <div className="mt-4 rounded-xl border border-primary-100 bg-card p-5 dark:border-primary-900" aria-live="polite">
        <div data-testid="calc-total" className="font-heading text-4xl leading-tight font-extrabold text-primary-700 dark:text-primary-200">
          {formatEuro(total)}
        </div>
        <div className="text-[15px] text-muted-foreground">{L.calcPerMonth}</div>
        <div className="mt-3 grid gap-1 text-sm text-muted-foreground">
          {lines.map((l) => (
            <div key={l.testId} data-testid={l.testId} className="flex justify-between gap-3">
              <span>{l.label}</span>
              <span className="whitespace-nowrap">{formatEuro(l.amount)}</span>
            </div>
          ))}
          {feeOn && (
            <>
              <div className="mt-2 flex justify-between gap-3 border-t border-primary-100 pt-2 font-semibold text-foreground dark:border-primary-900">
                <span>{L.calcCovered}</span>
                <span data-testid="calc-covered" className="whitespace-nowrap">{formatEuro(covered)}</span>
              </div>
              <div className="flex justify-between gap-3 font-semibold text-foreground">
                <span>{L.calcRemaining}</span>
                <span data-testid="calc-remaining" className="whitespace-nowrap">{formatEuro(remaining)}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
