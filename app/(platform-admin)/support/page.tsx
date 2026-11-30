"use client";

import { useState } from "react";
import { SupportInbox } from "@/components/help/support-inbox";
import { PlatformPage } from "@/components/platform/platform-page";
import { t } from "@/i18n";

/** `?m=<id>` öffnet eine bestimmte Nachricht im Seitenpanel. */
function initialMessage(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("m");
}

export default function SupportPage() {
  const [selected] = useState(initialMessage);
  return (
    <PlatformPage title={t.shell.support} subtitle={t.platformAdmin.supportSubtitle} listWidth={1120}>
      <SupportInbox initialSelected={selected} />
    </PlatformPage>
  );
}
