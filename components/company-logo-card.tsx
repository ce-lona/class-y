"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ImageIcon, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCompany, useCompanyLogoBlob, useRemoveCompanyLogo, useUploadCompanyLogo } from "@/hooks/useCompanies";
import { CompanyLogoError, LOGO_ACCEPTED_TYPES } from "@/lib/companyLogo";
import { t } from "@/i18n/de";

const L = t.companyLogo;

/**
 * Firmenlogo für Gutschriften und Tätigkeitsnachweise. Hochladen/Entfernen dürfen Company-Admins
 * und Plattform-Admins; Bucket-Policies und companies-RLS prüfen das serverseitig.
 */
export function CompanyLogoCard({
  companyId,
  canEdit,
  variant = "company",
}: {
  companyId: string;
  canEdit: boolean;
  variant?: "company" | "platform";
}) {
  const { data: company } = useCompany(companyId);
  const path = company?.logo_path ?? null;
  const { data: blob } = useCompanyLogoBlob(path);
  const upload = useUploadCompanyLogo(companyId);
  const remove = useRemoveCompanyLogo(companyId);
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const previewUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      await upload.mutateAsync({ file, previousPath: path });
      setNotice(L.saved);
    } catch (e) {
      setError(e instanceof CompanyLogoError ? L.errors[e.code] : L.errors.generic);
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function onRemove() {
    if (!path) return;
    setError(null);
    setNotice(null);
    try {
      await remove.mutateAsync(path);
      setNotice(L.removed);
    } catch {
      setError(L.errors.generic);
    }
  }

  const busy = upload.isPending || remove.isPending;
  const showPreview = !!path && !!previewUrl;

  return (
    <section id="company-logo" className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="mb-4 flex items-start gap-3.5">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <ImageIcon className="size-4" />
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold">{L.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {variant === "platform" ? L.hintPlatform : L.hint}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex h-24 w-full max-w-[280px] items-center justify-center rounded-lg border border-border bg-white p-3">
          {showPreview ? (
            // eslint-disable-next-line @next/next/no-img-element -- Blob-URL aus privatem Bucket
            <img src={previewUrl} alt={L.previewAlt} className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-center text-sm text-neutral-500">{path ? t.common.loading : L.empty}</span>
          )}
        </div>

        {canEdit && (
          <div className="flex flex-col gap-2">
            <input
              ref={inputRef}
              type="file"
              accept={LOGO_ACCEPTED_TYPES.join(",")}
              className="hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => inputRef.current?.click()} disabled={busy}>
                <Upload className="size-4" />
                {upload.isPending ? L.uploading : path ? L.replace : L.upload}
              </Button>
              {path && (
                <Button type="button" variant="outline" onClick={onRemove} disabled={busy}>
                  <Trash2 className="size-4" />
                  {L.remove}
                </Button>
              )}
            </div>
            <p className="max-w-md text-xs text-muted-foreground">{L.rules}</p>
          </div>
        )}
      </div>

      {notice && (
        <p className="mt-3 flex items-center gap-2 text-sm font-medium text-success">
          <CheckCircle2 className="size-4" />
          {notice}
        </p>
      )}
      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
    </section>
  );
}
