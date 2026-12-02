/**
 * Statische Assets für PDF/A-3b-Belege (Liberation Sans Regular/Bold + sRGB-ICC-v2-Profil).
 * Im Browser werden die Dateien einmalig von public/ geladen und im Modul gecacht;
 * in Node.js (CI-Validierung) lassen sich die Bytes direkt übergeben.
 */

export interface PdfA3Assets {
  fontRegular: Uint8Array;
  fontBold: Uint8Array;
  srgbIcc: Uint8Array;
}

export const PDF_ASSET_URLS = {
  fontRegular: "/pdfjs/standard_fonts/LiberationSans-Regular.ttf",
  fontBold: "/pdfjs/standard_fonts/LiberationSans-Bold.ttf",
  srgbIcc: "/pdf/srgb.icc",
} as const;

let cachedAssets: Promise<PdfA3Assets> | null = null;

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`pdf_asset_load_failed:${url}:${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Lädt Fonts und sRGB-ICC-Profil einmalig im Browser (gecacht). */
export function loadPdfA3Assets(): Promise<PdfA3Assets> {
  if (!cachedAssets) {
    cachedAssets = Promise.all([
      fetchBytes(PDF_ASSET_URLS.fontRegular),
      fetchBytes(PDF_ASSET_URLS.fontBold),
      fetchBytes(PDF_ASSET_URLS.srgbIcc),
    ])
      .then(([fontRegular, fontBold, srgbIcc]) => ({ fontRegular, fontBold, srgbIcc }))
      .catch((err) => {
        cachedAssets = null;
        throw err;
      });
  }
  return cachedAssets;
}
