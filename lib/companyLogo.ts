import { createClient } from "@/lib/supabase/client";
import { parseJpeg, type PdfJpeg } from "@/lib/pdf";

/**
 * Firmenlogo für Gutschriften (Migration 20261130121000_company_logos).
 * Jedes hochgeladene Bild wird im Browser in ein JPEG mit weißem Hintergrund umgerechnet
 * (max. LOGO_MAX_WIDTH × LOGO_MAX_HEIGHT px). So bleibt die Datei klein und lässt sich ohne
 * weitere Abhängigkeit direkt ins PDF einbetten.
 */

export const COMPANY_LOGO_BUCKET = "company-logos";
export const LOGO_ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** Grenze für die Originaldatei; gespeichert wird danach ein deutlich kleineres JPEG. */
export const LOGO_MAX_INPUT_BYTES = 5 * 1024 * 1024;
/** Muss zur Bucket-Grenze in der Migration passen. */
const LOGO_MAX_STORED_BYTES = 512 * 1024;
const LOGO_MAX_WIDTH = 800;
const LOGO_MAX_HEIGHT = 300;

/** class-y-Wortmarke für die eigenen Plattform-Rechnungen (statische Datei). */
export const PLATFORM_LOGO_URL = "/brand/class-y-logo.jpg";

export type LogoError = "type" | "size" | "decode";

export class CompanyLogoError extends Error {
  constructor(public readonly code: LogoError) {
    super(code);
  }
}

/** Prüft Typ und Größe und rechnet das Bild in ein JPEG mit weißem Hintergrund um. */
export async function prepareCompanyLogo(file: File): Promise<Blob> {
  if (!(LOGO_ACCEPTED_TYPES as readonly string[]).includes(file.type)) throw new CompanyLogoError("type");
  if (file.size > LOGO_MAX_INPUT_BYTES) throw new CompanyLogoError("size");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new CompanyLogoError("decode");
  }
  const scale = Math.min(1, LOGO_MAX_WIDTH / bitmap.width, LOGO_MAX_HEIGHT / bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new CompanyLogoError("decode");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new CompanyLogoError("decode");
  if (blob.size > LOGO_MAX_STORED_BYTES) throw new CompanyLogoError("size");
  return blob;
}

/** Lädt ein neues Logo hoch, setzt companies.logo_path und entfernt das vorherige Logo. */
export async function uploadCompanyLogo(companyId: string, file: File, previousPath: string | null): Promise<string> {
  const blob = await prepareCompanyLogo(file);
  const supabase = createClient();
  const path = `${companyId}/logo-${Date.now()}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from(COMPANY_LOGO_BUCKET)
    .upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (uploadError) throw uploadError;

  const { error } = await supabase.from("companies").update({ logo_path: path }).eq("id", companyId);
  if (error) {
    await supabase.storage.from(COMPANY_LOGO_BUCKET).remove([path]);
    throw error;
  }
  if (previousPath && previousPath !== path) {
    // Aufräumen ist best effort: Ein liegengebliebenes altes Logo stört nicht.
    await supabase.storage.from(COMPANY_LOGO_BUCKET).remove([previousPath]);
  }
  return path;
}

export async function removeCompanyLogo(companyId: string, path: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("companies").update({ logo_path: null }).eq("id", companyId);
  if (error) throw error;
  await supabase.storage.from(COMPANY_LOGO_BUCKET).remove([path]);
}

/** Logo als Blob (für die Vorschau in den Einstellungen). */
export async function downloadCompanyLogo(path: string): Promise<Blob> {
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(COMPANY_LOGO_BUCKET).download(path);
  if (error) throw error;
  return data;
}

async function blobToPdfJpeg(blob: Blob): Promise<PdfJpeg | null> {
  return parseJpeg(new Uint8Array(await blob.arrayBuffer()));
}

/**
 * Logo der Company zu einem Beleg, fertig fürs PDF. Fehlt es oder lässt es sich nicht laden,
 * kommt null zurück – der Beleg wird dann ohne Logo erzeugt, statt am Logo zu scheitern.
 */
export async function getBillingDocumentLogo(documentId: string): Promise<PdfJpeg | null> {
  try {
    const supabase = createClient();
    const { data: path, error } = await supabase.rpc("get_billing_document_logo_path", {
      target_document_id: documentId,
    });
    if (error || !path) return null;
    return await blobToPdfJpeg(await downloadCompanyLogo(path as string));
  } catch {
    return null;
  }
}

/** Logo der Company über ihren Pfad (PDF-Entwurf vor dem Erstellen); null ohne Logo. */
export async function getCompanyLogo(path: string | null | undefined): Promise<PdfJpeg | null> {
  if (!path) return null;
  try {
    return await blobToPdfJpeg(await downloadCompanyLogo(path));
  } catch {
    return null;
  }
}

/** class-y-Logo für Plattform-Rechnungen; null, falls es nicht geladen werden kann. */
export async function getPlatformLogo(): Promise<PdfJpeg | null> {
  try {
    const res = await fetch(PLATFORM_LOGO_URL);
    if (!res.ok) return null;
    return await blobToPdfJpeg(await res.blob());
  } catch {
    return null;
  }
}

