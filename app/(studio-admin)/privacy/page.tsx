import { redirect } from "next/navigation";

// Datenschutz: Datenexport der Firma steht unter Einstellungen › Firma; Datenauskunft und
// Konto löschen je Person im Personen-Panel unter Personal.
export default function PrivacyPage() {
  redirect("/settings?section=privacy");
}
