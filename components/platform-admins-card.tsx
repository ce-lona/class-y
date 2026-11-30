"use client";

import { useState } from "react";
import { Shield, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HeadingCount, MiniCard, StatusPill, rowClass } from "@/components/platform/compact";
import {
  useAddPlatformAdmin,
  usePlatformAdmins,
  useRemovePlatformAdmin,
} from "@/hooks/usePlatformAdmins";
import { useAuthStore } from "@/store/authStore";
import { formatDateDE } from "@/lib/format";
import { t } from "@/i18n";

/** Plattform-Einstellungen: weitere Plattform-Admins (z. B. Mitarbeiter:innen) verwalten. */
export function PlatformAdminsCard() {
  const userId = useAuthStore((state) => state.session?.user.id);
  const { data: admins, isLoading } = usePlatformAdmins();
  const add = useAddPlatformAdmin();
  const remove = useRemovePlatformAdmin();
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const list = admins ?? [];

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (!email.trim()) return;
    try {
      const result = await add.mutateAsync(email);
      setEmail("");
      setAdding(false);
      setMessage({
        text: result.invited ? t.roleModel.platformAdminInvited : t.roleModel.platformAdminAdded,
        error: false,
      });
    } catch (error) {
      console.error(error);
      setMessage({ text: t.roleModel.platformAdminAddError, error: true });
    }
  }

  async function handleRemove(id: string) {
    setMessage(null);
    try {
      await remove.mutateAsync(id);
    } catch (error) {
      console.error(error);
      setMessage({ text: t.roleModel.platformAdminRemoveError, error: true });
    }
  }

  return (
    <MiniCard
      icon={Shield}
      title={t.roleModel.platformAdminsTitle}
      meta={list.length > 0 ? <HeadingCount value={list.length} /> : undefined}
      testId="platform-admins"
      action={
        !adding && (
          <Button type="button" size="sm" variant="ghost" className="text-primary" onClick={() => setAdding(true)}>
            <UserPlus />
            {t.platformAdmin.invite}
          </Button>
        )
      }
    >
      <p className="mb-1 text-[12.5px] text-muted-foreground">{t.roleModel.platformAdminsHint}</p>
      {isLoading ? (
        <p className="py-2 text-muted-foreground">{t.common.loading}</p>
      ) : (
        <ul>
          {list.map((admin) => (
            <li key={admin.user_id} className={rowClass}>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{admin.full_name || admin.email}</span>
                <span className="block truncate text-[12.5px] text-muted-foreground">
                  {[admin.full_name ? admin.email : null, `${t.platformAdmin.since} ${formatDateDE(admin.created_at.slice(0, 10))}`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {admin.user_id === userId ? (
                <StatusPill tone="muted">{t.roleModel.platformAdminYou}</StatusPill>
              ) : (
                list.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={remove.isPending}
                    onClick={() => handleRemove(admin.user_id)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    {t.roleModel.platformAdminRemove}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <form onSubmit={handleAdd} className="mt-2 flex flex-col gap-2 border-t border-border/60 pt-3">
          <Label htmlFor="platform-admin-email">{t.roleModel.platformAdminEmail}</Label>
          <Input
            id="platform-admin-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            autoFocus
          />
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={add.isPending || !email.trim()}
              disabledReason={!email.trim() ? t.hints.emailEmpty : null}
            >
              {t.roleModel.platformAdminAdd}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setAdding(false);
                setEmail("");
              }}
            >
              {t.common.cancel}
            </Button>
          </div>
        </form>
      )}

      {message && (
        <p className={message.error ? "mt-2 text-sm text-destructive" : "mt-2 text-sm text-muted-foreground"}>
          {message.text}
        </p>
      )}
    </MiniCard>
  );
}
