import { useMutation } from "@tanstack/react-query";
import { sendContactRequest } from "@/lib/contact";

/** Kontaktformular der Startseite (ohne Anmeldung). Keine Queries zu invalidieren. */
export function useSendContactRequest() {
  return useMutation({ mutationFn: sendContactRequest });
}
