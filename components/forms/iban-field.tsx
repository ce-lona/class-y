"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldValues, Path, PathValue, UseFormGetValues, UseFormRegisterReturn, UseFormSetValue } from "react-hook-form";
import { CheckCircle2 } from "lucide-react";
import { FormField, type FieldSpan } from "@/components/forms/form-section";
import { Input } from "@/components/ui/input";
import { checkIban, formatIbanInput, type BankInfo, type IbanCheck } from "@/lib/bankCodes";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n/de";

const I = t.forms.iban;

/**
 * IBAN-Eingabe: formatiert in Vierergruppen, prüft die Prüfziffer schon beim Tippen und
 * erkennt bei deutschen IBANs die Bank (statische Bundesbank-Tabelle, nichts geht nach außen).
 * `onBank` meldet die erkannte Bank nur nach einer Eingabe, nie beim Laden gespeicherter Werte.
 */
export function IbanField({
  id,
  label,
  registration,
  error,
  span,
  className,
  autofillsBank = false,
  onBank,
  savedValue,
}: {
  id: string;
  label: string;
  registration: UseFormRegisterReturn;
  error?: string;
  span?: FieldSpan;
  className?: string;
  /** Zeigt den Hinweis, dass BIC und Bank ergänzt werden (nur wenn es die Felder gibt). */
  autofillsBank?: boolean;
  onBank?: (bank: BankInfo) => boolean | void;
  /** Gespeicherter Wert: wird nach dem Laden geprüft, damit die Bank angezeigt wird. */
  savedValue?: string | null;
}) {
  const [check, setCheck] = useState<IbanCheck>({ kind: "empty" });
  const [filled, setFilled] = useState(false);
  const seq = useRef(0);

  const run = useCallback(
    async (value: string) => {
      const n = ++seq.current;
      const result = await checkIban(value);
      if (n !== seq.current) return;
      setCheck(result);
      setFilled(result.kind === "valid" && !!result.bank && !!onBank && onBank(result.bank) !== false);
    },
    [onBank],
  );

  // Gespeicherten Wert nach dem Laden prüfen (zeigt die Bank an, füllt aber nichts aus).
  useEffect(() => {
    if (!savedValue) return;
    const n = ++seq.current;
    void checkIban(savedValue).then((result) => {
      if (n === seq.current) setCheck(result);
    });
  }, [savedValue]);

  const hint = (() => {
    switch (check.kind) {
      case "incomplete":
        return fillTemplate(I.remaining, { count: check.remaining });
      case "valid":
        if (check.country !== "DE") return autofillsBank ? I.foreign : I.valid;
        if (!check.bank) return I.valid;
        return fillTemplate(filled ? I.filled : I.validBank, { bank: check.bank.name });
      default:
        return autofillsBank ? I.hintAutofill : I.hintPlain;
    }
  })();
  const ok = check.kind === "valid";
  const bad = check.kind === "invalid";

  return (
    <FormField
      id={id}
      label={label}
      span={span}
      className={className}
      error={error ?? (bad ? I.checksum : undefined)}
      hint={
        <span className={cn("inline-flex items-start gap-1", ok && "text-success")}>
          {ok && <CheckCircle2 className="mt-px size-3.5 shrink-0" />}
          {hint}
        </span>
      }
    >
      <Input
        id={id}
        autoComplete="off"
        spellCheck={false}
        inputMode="text"
        maxLength={42}
        aria-invalid={bad || !!error || undefined}
        className="tracking-wide tabular-nums"
        {...registration}
        onChange={(e) => {
          const el = e.target;
          // Cursor hinter derselben Anzahl Zeichen halten, auch wenn Leerzeichen dazukommen.
          const caret = el.selectionStart ?? el.value.length;
          const before = el.value.slice(0, caret).replace(/[^A-Za-z0-9]/g, "").length;
          const formatted = formatIbanInput(el.value);
          el.value = formatted;
          let pos = 0;
          for (let seen = 0; pos < formatted.length && seen < before; pos++) {
            if (formatted[pos] !== " ") seen++;
          }
          if (document.activeElement === el) el.setSelectionRange(pos, pos);
          void registration.onChange(e);
          void run(formatted);
        }}
      />
    </FormField>
  );
}

/**
 * Liefert `onBank` für ein Formular mit BIC- und (optional) Bank-Feld: trägt die erkannte Bank ein, wenn
 * beide Felder leer sind oder noch die zuletzt automatisch eingetragenen Werte enthalten.
 * Von Hand eingetragene Werte bleiben stehen.
 */
export function useBankAutofill<T extends FieldValues>(
  getValues: UseFormGetValues<T>,
  setValue: UseFormSetValue<T>,
  bicField: Path<T>,
  bankField?: Path<T>,
) {
  const last = useRef<BankInfo | null>(null);
  return useCallback(
    (bank: BankInfo) => {
      const bic = String(getValues(bicField) ?? "").trim();
      const name = bankField ? String(getValues(bankField) ?? "").trim() : "";
      const lastName = bankField ? last.current?.name : "";
      const untouched = (!bic && !name) || (last.current && bic === last.current.bic && name === lastName);
      if (!untouched) return false;
      const opts = { shouldDirty: true, shouldValidate: true } as const;
      setValue(bicField, bank.bic as PathValue<T, Path<T>>, opts);
      if (bankField) setValue(bankField, bank.name as PathValue<T, Path<T>>, opts);
      last.current = bank;
      return true;
    },
    [getValues, setValue, bicField, bankField],
  );
}
