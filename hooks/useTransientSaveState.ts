import { useCallback, useEffect, useRef, useState } from "react";

export type TransientSaveState =
  | { status: "idle" }
  | { status: "saved"; seq: number }
  | { status: "error"; message: string };

const DEFAULT_SAVED_MS = 3000;

/**
 * Kurzes Feedback für direkt speichernde Einstellungen:
 * - `markSaved()` zeigt das Häkchen und blendet es nach `savedMs` wieder aus (mit neuem `seq` je Speichervorgang).
 * - `markError(msg)` bleibt bis zum nächsten Versuch stehen.
 * - `markPending()` setzt vor einer Mutation auf `idle` zurück und bricht laufende Timer ab.
 */
export function useTransientSaveState(savedMs = DEFAULT_SAVED_MS) {
  const [state, setState] = useState<TransientSaveState>({ status: "idle" });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const markPending = useCallback(() => {
    clearTimer();
    setState({ status: "idle" });
  }, [clearTimer]);

  const markSaved = useCallback(() => {
    clearTimer();
    seqRef.current += 1;
    setState({ status: "saved", seq: seqRef.current });
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setState({ status: "idle" });
    }, savedMs);
  }, [clearTimer, savedMs]);

  const markError = useCallback(
    (message: string) => {
      clearTimer();
      setState({ status: "error", message });
    },
    [clearTimer],
  );

  return { state, markPending, markSaved, markError };
}
