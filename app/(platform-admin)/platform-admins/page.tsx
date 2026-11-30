import { redirect } from "next/navigation";

// Plattform-Admins stehen jetzt in den Plattform-Einstellungen.
export default function PlatformAdminsPage() {
  redirect("/platform-settings");
}
