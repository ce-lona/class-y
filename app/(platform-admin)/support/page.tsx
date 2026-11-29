"use client";

import { SupportInbox } from "@/components/help/support-inbox";
import { SupportRecipientsBar } from "@/components/help/support-recipients-bar";
import { PlatformPage } from "@/components/platform/platform-page";
import { t } from "@/i18n";

export default function SupportPage() {
  return (
    <PlatformPage title={t.shell.support} actions={<SupportRecipientsBar />}>
      <SupportInbox />
    </PlatformPage>
  );
}
