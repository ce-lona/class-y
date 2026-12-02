"use client";

import { useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  EyeOff,
  FileSignature,
  FileUp,
  Lock,
  Pencil,
  Repeat2,
  Trash2,
  Eye,
  ExternalLink,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/date-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DocIcon, DOC_ROW, GroupLabel } from "@/components/settings/document-rows";
import { useCompanyContractActions, useCompanyContracts } from "@/hooks/useCompanyContracts";
import {
  CONTRACT_KINDS,
  canDeleteContract,
  checkContractFile,
  contractStatus,
  getContractUrl,
  type CompanyContract,
  type ContractFields,
  type ContractKind,
  type ContractStatus,
} from "@/lib/companyContracts";
import { fillTemplate, formatDateDE, toLocalISO } from "@/lib/format";
import { t } from "@/i18n";

const C = t.legal.contracts;

function StatusBadge({ status, contract }: { status: ContractStatus; contract: CompanyContract }) {
  if (status === "valid")
    return (
      <Badge variant="secondary" className="bg-success/15 text-[11px] text-success">
        {C.status.valid}
      </Badge>
    );
  if (status === "upcoming")
    return (
      <Badge variant="secondary" className="bg-primary-50 text-[11px] text-primary dark:bg-primary-900/40">
        {fillTemplate(C.status.upcoming, { date: formatDateDE(contract.valid_from).slice(0, 6) })}
      </Badge>
    );
  return (
    <Badge variant="outline" className="text-[11px]">
      {C.status[status]}
    </Badge>
  );
}

function meta(c: CompanyContract, status: ContractStatus): string {
  if (status === "hidden") return fillTemplate(C.metaHidden, { reason: c.hidden_reason ?? "" });
  if (status === "superseded") return C.metaSuperseded;
  return c.valid_until
    ? fillTemplate(C.metaUntil, { from: formatDateDE(c.valid_from), until: formatDateDE(c.valid_until) })
    : fillTemplate(C.metaOpenEnded, { from: formatDateDE(c.valid_from) });
}

async function openContract(c: CompanyContract, download: boolean) {
  // Fenster sofort öffnen (Popup-Blocker), dann den kurzlebigen Link setzen.
  const win = download ? null : window.open("about:blank", "_blank");
  try {
    const url = await getContractUrl(c, download);
    if (win) win.location.href = url;
    else window.location.href = url;
  } catch (e) {
    console.error(e);
    win?.close();
    window.alert(C.openError);
  }
}

/**
 * Gruppe „Verträge“ in der Dokumente-Card (Einstellungen › Firma): unterschriebene Kundenverträge.
 * Firmen-Admins sehen sie erst, wenn mindestens ein Vertrag hinterlegt ist; Plattform-Admins sehen
 * die Gruppe immer und können hochladen, bearbeiten, ausblenden und (24 h) löschen.
 */
export function CompanyContractsGroup({
  companyId,
  companyName,
  canManage,
}: {
  companyId: string;
  companyName: string;
  canManage: boolean;
}) {
  const { data: contracts = [] } = useCompanyContracts(companyId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ mode: "upload" | "edit"; contract?: CompanyContract; replaces?: string } | null>(
    null,
  );
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const today = toLocalISO(new Date());

  const withStatus = contracts.map((c) => ({ c, s: contractStatus(c, today) }));
  const current = withStatus.filter((x) => x.s !== "superseded" && x.s !== "hidden");
  const superseded = withStatus.filter((x) => x.s === "superseded");
  const hidden = withStatus.filter((x) => x.s === "hidden");
  const open = contracts.find((c) => c.id === openId) ?? null;

  if (!canManage && contracts.length === 0) return null;

  const rows = [...current, ...(showSuperseded ? superseded : []), ...(showHidden ? hidden : [])];

  return (
    <>
      <GroupLabel>
        <span className="flex items-center gap-2">
          {C.groupTitle}
          <span className="inline-flex items-center gap-1 font-normal" title={C.adminsOnlyHint}>
            <Lock className="size-3" />
            {C.adminsOnly}
          </span>
          {canManage && (
            <button
              type="button"
              data-testid="company-contract-upload"
              onClick={() => setForm({ mode: "upload" })}
              className="ml-auto inline-flex items-center gap-1 font-bold text-primary hover:underline hover:underline-offset-2"
            >
              <FileUp className="size-3.5" />
              {C.uploadButton}
            </button>
          )}
        </span>
      </GroupLabel>

      {contracts.length === 0 ? (
        <p className="mx-4 mb-3 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          {C.empty}
        </p>
      ) : (
        <ul data-testid="company-contracts" className="divide-y divide-border border-t border-border">
          {rows.map(({ c, s }) => (
            <li key={c.id} className="relative">
              <button type="button" onClick={() => setOpenId(c.id)} className={DOC_ROW}>
                <DocIcon tone={s === "valid" || s === "upcoming" ? "primary" : "neutral"}>
                  <FileSignature />
                </DocIcon>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{c.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{meta(c, s)}</span>
                </span>
                <span className="justify-self-start">
                  <StatusBadge status={s} contract={c} />
                </span>
                <span />
              </button>
              <button
                type="button"
                onClick={() => void openContract(c, true)}
                aria-label={fillTemplate(C.downloadAria, { title: c.title })}
                title={fillTemplate(C.downloadAria, { title: c.title })}
                className="absolute top-1/2 right-4 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-primary hover:ring-1 hover:ring-border"
              >
                <Download className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {superseded.length > 0 && (
        <ToggleRow
          open={showSuperseded}
          onClick={() => setShowSuperseded((v) => !v)}
          label={
            showSuperseded
              ? C.hideSuperseded
              : fillTemplate(superseded.length === 1 ? C.showSupersededOne : C.showSupersededMany, {
                  count: superseded.length,
                })
          }
        />
      )}
      {canManage && hidden.length > 0 && (
        <ToggleRow
          open={showHidden}
          onClick={() => setShowHidden((v) => !v)}
          label={
            showHidden
              ? C.hideHidden
              : fillTemplate(hidden.length === 1 ? C.showHiddenOne : C.showHiddenMany, { count: hidden.length })
          }
        />
      )}

      <ContractDrawer
        contract={open}
        companyName={companyName}
        canManage={canManage}
        companyId={companyId}
        onClose={() => setOpenId(null)}
        onEdit={(c) => {
          setOpenId(null);
          setForm({ mode: "edit", contract: c });
        }}
        onNewVersion={(c) => {
          setOpenId(null);
          setForm({ mode: "upload", replaces: c.id, contract: c });
        }}
      />
      {form && (
        <ContractFormDrawer
          key={`${form.mode}-${form.contract?.id ?? "new"}`}
          companyId={companyId}
          companyName={companyName}
          mode={form.mode}
          contract={form.contract}
          replacesId={form.replaces ?? null}
          candidates={current.map((x) => x.c)}
          onClose={() => setForm(null)}
        />
      )}
    </>
  );
}

function ToggleRow({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 border-t border-border px-4 py-2 text-xs text-muted-foreground transition-colors hover:text-primary"
    >
      {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
      {label}
    </button>
  );
}

function ContractDrawer({
  contract,
  companyId,
  companyName,
  canManage,
  onClose,
  onEdit,
  onNewVersion,
}: {
  contract: CompanyContract | null;
  companyId: string;
  companyName: string;
  canManage: boolean;
  onClose: () => void;
  onEdit: (c: CompanyContract) => void;
  onNewVersion: (c: CompanyContract) => void;
}) {
  const actions = useCompanyContractActions(companyId);
  const [confirm, setConfirm] = useState<"hide" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!contract) return null;
  const c = contract;
  const status = contractStatus(c, toLocalISO(new Date()));
  const deletable = canDeleteContract(c);
  const busy = actions.setHidden.isPending || actions.remove.isPending;

  function close() {
    setConfirm(null);
    setReason("");
    setError(null);
    onClose();
  }

  async function run() {
    setError(null);
    try {
      if (confirm === "hide") await actions.setHidden.mutateAsync({ id: c.id, hidden: true, reason: reason.trim() });
      if (confirm === "delete") await actions.remove.mutateAsync({ id: c.id, reason: reason.trim() });
      close();
    } catch (e) {
      console.error(e);
      setError(C.saveError);
    }
  }

  async function unhide() {
    setError(null);
    try {
      await actions.setHidden.mutateAsync({ id: c.id, hidden: false, reason: null });
    } catch (e) {
      console.error(e);
      setError(C.saveError);
    }
  }

  const reasonMissing = reason.trim() ? null : C.reasonMissing;

  const footer = confirm ? (
    <div className="space-y-3" data-testid="company-contract-confirm">
      <div className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
        <p className="font-bold">{confirm === "hide" ? C.hideTitle : C.deleteTitle}</p>
        <p>{confirm === "hide" ? fillTemplate(C.hideText, { company: companyName }) : C.deleteText}</p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="contract-reason">{C.reasonLabel}</Label>
        <Input
          id="contract-reason"
          value={reason}
          placeholder={C.reasonPlaceholder}
          onChange={(e) => setReason(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">{C.logNote}</p>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={() => setConfirm(null)}>
          {C.cancel}
        </Button>
        <Button
          variant="destructive"
          disabled={Boolean(reasonMissing) || busy}
          disabledReason={reasonMissing}
          onClick={() => void run()}
        >
          {confirm === "hide" ? <EyeOff /> : <Trash2 />}
          {confirm === "hide" ? C.hide : C.delete}
        </Button>
      </div>
    </div>
  ) : (
    <div className="space-y-2">
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {canManage && (
          <span className="mr-auto flex flex-wrap gap-2">
            {status === "hidden" ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void unhide()}>
                <Eye />
                {C.unhide}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setConfirm("hide")}>
                <EyeOff />
                {C.hide}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive"
              disabled={!deletable}
              disabledReason={C.deleteWindowOver}
              onClick={() => setConfirm("delete")}
            >
              <Trash2 />
              {C.delete}
            </Button>
          </span>
        )}
        {canManage && (
          <Button variant="outline" size="sm" onClick={() => onEdit(c)}>
            <Pencil />
            {C.edit}
          </Button>
        )}
        {canManage && status !== "superseded" && status !== "hidden" && (
          <Button variant="outline" size="sm" onClick={() => onNewVersion(c)}>
            <Repeat2 />
            {C.newVersion}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => void openContract(c, false)}>
          <ExternalLink />
          {C.open}
        </Button>
        <Button size="sm" onClick={() => void openContract(c, true)}>
          <Download />
          {C.download}
        </Button>
      </div>
    </div>
  );

  return (
    <Drawer open onClose={close} title={c.title} description={meta(c, status)} className="max-w-xl" footer={footer}>
      <div className="space-y-4" data-testid="company-contract-drawer">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="text-[11px]">
            {C.kinds[c.kind]}
          </Badge>
          <StatusBadge status={status} contract={c} />
        </div>
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">{C.fieldSigned}</dt>
          <dd>{formatDateDE(c.signed_on)}</dd>
          <dt className="text-muted-foreground">{C.fieldValid}</dt>
          <dd>
            {c.valid_until
              ? fillTemplate(C.metaUntil, { from: formatDateDE(c.valid_from), until: formatDateDE(c.valid_until) })
              : fillTemplate(C.metaOpenEnded, { from: formatDateDE(c.valid_from) })}
          </dd>
          <dt className="text-muted-foreground">{C.fieldFile}</dt>
          <dd className="break-all">
            {c.file_name} · {Math.max(1, Math.round(c.file_size / 1024))} KB
          </dd>
          <dt className="text-muted-foreground">{C.fieldUploaded}</dt>
          <dd>{formatDateDE(c.uploaded_at.slice(0, 10))}</dd>
          <dt className="text-muted-foreground">{C.fieldHash}</dt>
          <dd className="font-mono text-xs break-all">{c.file_sha256}</dd>
        </dl>
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3 shrink-0" />
          {fillTemplate(C.privacyNote, { company: companyName })}
        </p>
      </div>
    </Drawer>
  );
}

function ContractFormDrawer({
  companyId,
  companyName,
  mode,
  contract,
  replacesId,
  candidates,
  onClose,
}: {
  companyId: string;
  companyName: string;
  mode: "upload" | "edit";
  contract?: CompanyContract;
  replacesId: string | null;
  candidates: CompanyContract[];
  onClose: () => void;
}) {
  const actions = useCompanyContractActions(companyId);
  const fileRef = useRef<HTMLInputElement>(null);
  const isEdit = mode === "edit";
  const base = isEdit ? contract : undefined;
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [kind, setKind] = useState<ContractKind>(contract?.kind ?? "service");
  const [title, setTitle] = useState(contract?.title ?? C.kinds.service);
  const [signedOn, setSignedOn] = useState(base?.signed_on ?? "");
  const [validFrom, setValidFrom] = useState(base?.valid_from ?? "");
  const [validUntil, setValidUntil] = useState(base?.valid_until ?? "");
  const [replaces, setReplaces] = useState<string>(replacesId ?? "");
  const [error, setError] = useState<string | null>(null);
  const busy = actions.upload.isPending || actions.update.isPending;

  const problem = useMemo(() => {
    if (!isEdit && !file) return C.missingFile;
    if (!title.trim()) return C.missingTitle;
    if (!signedOn) return C.missingSigned;
    if (!validFrom) return C.missingValidFrom;
    if (validUntil && validUntil < validFrom) return C.rangeInvalid;
    return null;
  }, [isEdit, file, title, signedOn, validFrom, validUntil]);

  function pick(f: File | undefined) {
    if (!f) return;
    const err = checkContractFile(f);
    setFileError(err === "type" ? C.fileErrorType : err === "size" ? C.fileErrorSize : null);
    setFile(err ? null : f);
  }

  function changeKind(k: ContractKind) {
    // Titel mitziehen, solange er noch der Standardtitel der bisherigen Art ist.
    if (!title.trim() || title === C.kinds[kind]) setTitle(C.kinds[k]);
    setKind(k);
  }

  async function submit() {
    if (problem || busy) return;
    setError(null);
    const fields: ContractFields = {
      kind,
      title: title.trim(),
      signedOn,
      validFrom,
      validUntil: validUntil || null,
    };
    try {
      if (isEdit && contract) await actions.update.mutateAsync({ id: contract.id, fields });
      else if (file) await actions.upload.mutateAsync({ file, fields, replacesId: replaces || null });
      onClose();
    } catch (e) {
      console.error(e);
      setError(C.saveError);
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={isEdit ? C.editTitle : C.uploadTitle}
      description={companyName}
      className="max-w-xl"
      footer={
        <div className="space-y-2">
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              {C.cancel}
            </Button>
            <Button
              data-testid="company-contract-submit"
              disabled={Boolean(problem) || busy}
              disabledReason={problem}
              onClick={() => void submit()}
            >
              {isEdit ? null : <FileUp />}
              {isEdit ? C.saveSubmit : C.uploadSubmit}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4" data-testid="company-contract-form">
        {!isEdit && (
          <div className="space-y-1">
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              data-testid="company-contract-file"
              onChange={(e) => pick(e.target.files?.[0])}
            />
            {file ? (
              <div className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5">
                <FileSignature className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{file.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {Math.max(1, Math.round(file.size / 1024))} KB · PDF
                  </span>
                </span>
                <button
                  type="button"
                  className="shrink-0 text-sm font-bold text-primary"
                  onClick={() => fileRef.current?.click()}
                >
                  {C.fileChange}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  pick(e.dataTransfer.files?.[0]);
                }}
                className="flex w-full items-center gap-3 rounded-lg border-[1.5px] border-dashed border-input px-3 py-3 text-left text-sm text-muted-foreground transition-colors hover:border-primary hover:text-primary"
              >
                <FileUp className="size-4 shrink-0" />
                <span>
                  <span className="block font-bold">{C.filePick}</span>
                  <span className="text-xs">{C.filePickHint}</span>
                </span>
              </button>
            )}
            {fileError && <p className="text-sm text-destructive">{fileError}</p>}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="space-y-1">
            <Label>{C.kindLabel}</Label>
            <Select value={kind} onValueChange={(v) => v && changeKind(v as ContractKind)}>
              <SelectTrigger aria-label={C.kindLabel} className="w-full">
                <SelectValue>{(v: string) => C.kinds[v as ContractKind]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {CONTRACT_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {C.kinds[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="contract-title">{C.titleLabel}</Label>
            <Input id="contract-title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="contract-signed">{C.signedLabel}</Label>
            <DateInput id="contract-signed" value={signedOn} onChange={setSignedOn} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="contract-from">{C.validFromLabel}</Label>
            <DateInput id="contract-from" value={validFrom} onChange={setValidFrom} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="contract-until">{C.validUntilLabel}</Label>
            <DateInput id="contract-until" value={validUntil} onChange={setValidUntil} min={validFrom || undefined} />
            <p className="text-xs text-muted-foreground">{C.validUntilHint}</p>
          </div>
        </div>

        {!isEdit && candidates.length > 0 && (
          <div className="space-y-1">
            <Label>{C.replacesLabel}</Label>
            <Select value={replaces || "none"} onValueChange={(v) => setReplaces(!v || v === "none" ? "" : v)}>
              <SelectTrigger aria-label={C.replacesLabel} className="w-full">
                <SelectValue>
                  {(v: string) => {
                    const c = candidates.find((x) => x.id === v);
                    return c ? `${c.title} (${formatDateDE(c.valid_from)})` : C.replacesNone;
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{C.replacesNone}</SelectItem>
                {candidates.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.title} ({formatDateDE(c.valid_from)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {replaces && <p className="text-xs text-muted-foreground">{C.replacesHint}</p>}
          </div>
        )}

        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3 shrink-0" />
          {fillTemplate(C.privacyNote, { company: companyName })}
        </p>
      </div>
    </Drawer>
  );
}
