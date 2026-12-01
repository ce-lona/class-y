"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { useActingProfile } from "@/hooks/useProfile";
import { useMyContracts } from "@/hooks/useContracts";
import { countContractsNeedingAction } from "@/components/profile/profile-parts";
import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Avatar oben rechts in der mobilen Kopfzeile der Trainer:innen: öffnet das Profil (Stammdaten,
 * Vereinbarungen, Darstellung, Abmelden). Zähler = offene Vereinbarungen bzw. fehlende Stammdaten.
 * Prototyp: design/prototypes/trainer-start-mobil.html (Leiste B).
 */
export function ProfileAvatarLink() {
  const pathname = usePathname() ?? "";
  const session = useAuthStore((s) => s.session);
  const { data: profile } = useActingProfile();
  const { data: contracts } = useMyContracts();
  const open = countContractsNeedingAction(contracts);
  const active = pathname.startsWith("/profile");
  const label = open > 0 ? `${t.shell.bottomProfile} (${open})` : t.shell.bottomProfile;

  return (
    <Link
      href="/profile"
      aria-label={label}
      title={t.shell.bottomProfile}
      aria-current={active ? "page" : undefined}
      data-testid="mobile-avatar"
      className={cn(
        "relative ml-1 grid size-8 place-items-center rounded-full bg-primary-100 text-[12px] font-bold text-primary-700 dark:bg-primary-900/60 dark:text-primary-200",
        active && "ring-2 ring-primary ring-offset-2 ring-offset-sidebar",
      )}
    >
      {getInitials(profile?.full_name, session?.user.email)}
      {open > 0 && (
        <span
          data-testid="mobile-avatar-count"
          className="absolute -top-1.5 -right-1.5 rounded-full bg-warning-bg px-1 text-[10px] leading-[14px] font-bold text-warning"
        >
          {open}
        </span>
      )}
    </Link>
  );
}
