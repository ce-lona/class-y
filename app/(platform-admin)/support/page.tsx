"use client";

import { useState } from "react";
import { SupportInbox, SupportStateToggle } from "@/components/help/support-inbox";
import { PlatformPage } from "@/components/platform/platform-page";
import type { SupportInboxState } from "@/lib/support";
import { t } from "@/i18n";

/** `?m=<id>` öffnet eine bestimmte Nachricht (Link aus der Plattform-Übersicht). */
function initialMessage(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("m");
}

export default function SupportPage() {
  const [state, setState] = useState<SupportInboxState>("open");
  const [selected] = useState(initialMessage);
  return (
    <PlatformPage
      title={t.shell.support}
      subtitle={t.platformAdmin.supportSubtitle}
      titleExtra={<SupportStateToggle state={state} onChange={setState} />}
    >
      <SupportInbox state={state} onStateChange={setState} initialSelected={selected} />
    </PlatformPage>
  );
}
