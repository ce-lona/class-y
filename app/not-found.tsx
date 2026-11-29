import type { Metadata } from "next";
import Link from "next/link";
import { House } from "lucide-react";
import { ErrorState } from "@/components/error-state";
import { buttonVariants } from "@/components/ui/button";
import { getServerT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: `${t.errors.notFoundTitle} · ${t.common.appName}` };
}

export default async function NotFound() {
  const t = await getServerT();
  return (
    <ErrorState
      code={t.errors.notFoundCode}
      title={t.errors.notFoundTitle}
      text={t.errors.notFoundText}
    >
      <Link href="/" className={buttonVariants({ size: "lg" })}>
        <House />
        <span>{t.errors.backHome}</span>
      </Link>
    </ErrorState>
  );
}
