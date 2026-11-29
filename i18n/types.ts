import type { de } from "./de";

export type Locale = "de" | "en";

/** Gleiche Struktur wie das deutsche Original, aber mit `string` statt Literal-Typen. */
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : { readonly [K in keyof T]: Widen<T[K]> };

export type Messages = Widen<typeof de>;
