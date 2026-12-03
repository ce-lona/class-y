"use client";

import { useState, type ReactNode } from "react";

/**
 * Formular der Zwischenseite, das nur einmal abschickt. Ein Doppelklick würde den Einmal-Token
 * zweimal einlösen: Der erste POST meldet an, der zweite scheitert, und dessen Antwort („Link
 * ungültig“) bekäme die Person zu sehen.
 */
export function AcceptForm({ className, children }: { className?: string; children: ReactNode }) {
  const [sent, setSent] = useState(false);
  return (
    <form
      method="post"
      action="/auth/confirm"
      className={className}
      aria-busy={sent}
      onSubmit={(event) => {
        if (sent) {
          event.preventDefault();
          return;
        }
        setSent(true);
      }}
    >
      {children}
    </form>
  );
}
