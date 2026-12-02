/**
 * PDF/A-3b-Writer (ISO 19005-3) auf Basis von pdf-lib + @pdf-lib/fontkit.
 *
 * - Dieselbe Zeichen-API wie PdfDocument (lib/pdf.ts), Koordinaten in pt, Ursprung oben links.
 * - Eingebettete TrueType-Fonts (Liberation Sans Regular/Bold, deterministische Subset-Tags).
 * - Einheitlicher DeviceRGB-Farbraum + sRGB-ICC-v2-OutputIntent (GTS_PDFA1).
 * - Unkomprimierter XMP-Metadaten-Stream (pdfaid 3/B, optional Factur-X / ZUGFeRD 2.3 Schema),
 *   exakt synchron zum PDF-/Info-Dictionary.
 * - Optionale Einbettung von factur-x.xml als PDF/A-3 Associated File (/AF, /AFRelationship /Alternative,
 *   /Names/EmbeddedFiles, MIME-Type text/xml).
 * - 100 % deterministische Byte-Ausgabe bei identischen Eingaben (feste Zeitstempel, deterministische
 *   Trailer-/ID und Objekt-Suffixe).
 */

import type { PDFDocument, PDFFont, PDFImage, PDFPage } from "pdf-lib";
import { A4_HEIGHT, A4_WIDTH, type PdfJpeg, type TextOptions } from "@/lib/pdf";
import { loadPdfA3Assets, type PdfA3Assets } from "@/lib/pdfAssets";

export interface PdfA3Metadata {
  title: string;
  author: string;
  subject?: string;
  /** Deterministisches Dokumentdatum (YYYY-MM-DD); landet in CreationDate/ModDate und XMP. */
  dateIso: string;
  /** Stabile Kennung zur deterministischen Ableitung der Trailer-/ID (z. B. Beleg-ID + Nummer). */
  documentSeed: string;
  /** Optionales ZUGFeRD-/Factur-X-XML (UTF-8), das als factur-x.xml eingebettet wird. */
  zugferdXml?: string;
  /** Factur-X ConformanceLevel im XMP-Schema (Standard: EN 16931). */
  conformanceLevel?: "EN 16931" | "BASIC" | "EXTENDED" | "XRECHNUNG";
}

export interface PdfA3Options {
  assets?: PdfA3Assets;
}

const PRODUCER = "class-y PDF/A-3b Writer";
const CREATOR_TOOL = "class-y";
const FACTURX_FILENAME = "factur-x.xml";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Parst YYYY-MM-DD deterministisch als UTC-Mitternacht (Fallback 2026-01-01). */
function parseIsoDateUtc(iso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return new Date(Date.UTC(2026, 0, 1, 0, 0, 0));
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0));
}

function formatXmpDateUtc(date: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return (
    `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}Z`
  );
}

/** Deterministischer 128-Bit-Hex-Hash (32 Hex-Zeichen) für PDF Trailer /ID (4×32-Bit FNV-1a). */
function deterministicPdfIdHex(seed: string): string {
  const bytes = new TextEncoder().encode(seed);
  const fnv32 = (init: number, salt: number): string => {
    let h = init >>> 0;
    h ^= salt;
    h = Math.imul(h, 0x01000193) >>> 0;
    for (const b of bytes) {
      h ^= b;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0").toUpperCase();
  };
  return (
    fnv32(0x811c9dc5, 0x31) +
    fnv32(0x9e3779b9, 0x57) +
    fnv32(0x243f6a88, 0x73) +
    fnv32(0xb7e15162, 0x9d)
  );
}

function buildXmpMetadata(meta: PdfA3Metadata, xmpDate: string): string {
  const title = escapeXml(meta.title);
  const author = escapeXml(meta.author);
  const subject = escapeXml(meta.subject ?? meta.title);
  const hasZugferd = Boolean(meta.zugferdXml);
  const conformance = escapeXml(meta.conformanceLevel ?? "EN 16931");

  const facturxSchema = hasZugferd
    ? `
    <rdf:Description rdf:about=""
      xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
      xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"
      xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
      <pdfaExtension:schemas>
        <rdf:Bag>
          <rdf:li rdf:parseType="Resource">
            <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
            <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
            <pdfaSchema:prefix>fx</pdfaSchema:prefix>
            <pdfaSchema:property>
              <rdf:Seq>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>DocumentFileName</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>The name of the embedded XML document</pdfaProperty:description>
                </rdf:li>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>DocumentType</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>The type of the hybrid document in capital letters, e.g. INVOICE or ORDER</pdfaProperty:description>
                </rdf:li>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>Version</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>The actual version of the standard applying to the embedded XML document</pdfaProperty:description>
                </rdf:li>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>ConformanceLevel</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>The conformance level of the embedded XML document</pdfaProperty:description>
                </rdf:li>
              </rdf:Seq>
            </pdfaSchema:property>
          </rdf:li>
        </rdf:Bag>
      </pdfaExtension:schemas>
    </rdf:Description>
    <rdf:Description rdf:about=""
      xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
      <fx:DocumentType>INVOICE</fx:DocumentType>
      <fx:DocumentFileName>${FACTURX_FILENAME}</fx:DocumentFileName>
      <fx:Version>1.0</fx:Version>
      <fx:ConformanceLevel>${conformance}</fx:ConformanceLevel>
    </rdf:Description>`
    : "";

  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
      <pdfaid:part>3</pdfaid:part>
      <pdfaid:conformance>B</pdfaid:conformance>
    </rdf:Description>
    <rdf:Description rdf:about=""
      xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:format>application/pdf</dc:format>
      <dc:title>
        <rdf:Alt>
          <rdf:li xml:lang="x-default">${title}</rdf:li>
        </rdf:Alt>
      </dc:title>
      <dc:creator>
        <rdf:Seq>
          <rdf:li>${author}</rdf:li>
        </rdf:Seq>
      </dc:creator>
      <dc:description>
        <rdf:Alt>
          <rdf:li xml:lang="x-default">${subject}</rdf:li>
        </rdf:Alt>
      </dc:description>
    </rdf:Description>
    <rdf:Description rdf:about=""
      xmlns:xmp="http://ns.adobe.com/xap/1.0/">
      <xmp:CreatorTool>${CREATOR_TOOL}</xmp:CreatorTool>
      <xmp:CreateDate>${xmpDate}</xmp:CreateDate>
      <xmp:ModifyDate>${xmpDate}</xmp:ModifyDate>
    </rdf:Description>
    <rdf:Description rdf:about=""
      xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
      <pdf:Producer>${PRODUCER}</pdf:Producer>
    </rdf:Description>${facturxSchema}
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

type PdfLibModule = typeof import("pdf-lib");

interface PendingImageDraw {
  pageIndex: number;
  img: PdfJpeg;
  x: number;
  y: number;
  w: number;
  h: number;
}

export class PdfA3Document {
  private readonly pdfLib: PdfLibModule;
  private readonly doc: PDFDocument;
  private readonly fontRegular: PDFFont;
  private readonly fontBold: PDFFont;
  private readonly srgbIcc: Uint8Array;
  private readonly pages: PDFPage[] = [];
  private readonly pendingImages: PendingImageDraw[] = [];
  private pageIndex = 0;

  private constructor(
    pdfLib: PdfLibModule,
    doc: PDFDocument,
    fontRegular: PDFFont,
    fontBold: PDFFont,
    srgbIcc: Uint8Array,
  ) {
    this.pdfLib = pdfLib;
    this.doc = doc;
    this.fontRegular = fontRegular;
    this.fontBold = fontBold;
    this.srgbIcc = srgbIcc;
    this.addPage();
  }

  static async create(options: PdfA3Options = {}): Promise<PdfA3Document> {
    const [pdfLib, fontkitMod, assets] = await Promise.all([
      import("pdf-lib"),
      import("@pdf-lib/fontkit"),
      options.assets ? Promise.resolve(options.assets) : loadPdfA3Assets(),
    ]);
    const fontkit = "default" in fontkitMod ? fontkitMod.default : fontkitMod;

    const doc = await pdfLib.PDFDocument.create();

    // Deterministische Ressourcen-Schlüssel statt Math.random() in pdf-lib.
    let suffixSeq = 0;
    doc.context.addRandomSuffix = (prefix: string) => `${prefix}-${++suffixSeq}`;

    doc.registerFontkit(fontkit);
    const [fontRegular, fontBold] = await Promise.all([
      doc.embedFont(assets.fontRegular, { subset: true, customName: "CLSYRG+LiberationSans" }),
      doc.embedFont(assets.fontBold, { subset: true, customName: "CLSYBD+LiberationSans" }),
    ]);

    return new PdfA3Document(pdfLib, doc, fontRegular, fontBold, assets.srgbIcc);
  }

  get pageCount(): number {
    return this.pages.length;
  }

  addPage(): void {
    const page = this.doc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.pages.push(page);
    this.pageIndex = this.pages.length - 1;
  }

  goToPage(index: number): void {
    if (index < 0 || index >= this.pages.length) throw new Error("page_out_of_range");
    this.pageIndex = index;
  }

  private get current(): PDFPage {
    return this.pages[this.pageIndex];
  }

  private toRgbColor(color: number | [number, number, number]) {
    const { rgb } = this.pdfLib;
    if (typeof color === "number") return rgb(color, color, color);
    return rgb(color[0], color[1], color[2]);
  }

  textWidth(text: string, size: number, bold = false): number {
    if (!text) return 0;
    return (bold ? this.fontBold : this.fontRegular).widthOfTextAtSize(text, size);
  }

  truncate(text: string, maxWidth: number, size: number, bold = false): string {
    if (this.textWidth(text, size, bold) <= maxWidth) return text;
    const ellipsis = "…";
    let out = "";
    for (const ch of text) {
      if (this.textWidth(out + ch + ellipsis, size, bold) > maxWidth) break;
      out += ch;
    }
    return out + ellipsis;
  }

  text(x: number, y: number, value: string, opts: TextOptions = {}): void {
    if (!value) return;
    const size = opts.size ?? 9;
    const bold = opts.bold ?? false;
    const str = opts.maxWidth ? this.truncate(value, opts.maxWidth, size, bold) : value;
    const width = this.textWidth(str, size, bold);
    let tx = x;
    if (opts.align === "right") tx = x - width;
    else if (opts.align === "center") tx = x - width / 2;
    this.current.drawText(str, {
      x: tx,
      y: A4_HEIGHT - y,
      size,
      font: bold ? this.fontBold : this.fontRegular,
      color: this.toRgbColor(opts.color ?? 0),
    });
  }

  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    width = 0.5,
    color: number | [number, number, number] = 0.75,
  ): void {
    this.current.drawLine({
      start: { x: x1, y: A4_HEIGHT - y1 },
      end: { x: x2, y: A4_HEIGHT - y2 },
      thickness: width,
      color: this.toRgbColor(color),
    });
  }

  rect(x: number, y: number, w: number, h: number, fill: number | [number, number, number]): void {
    this.current.drawRectangle({
      x,
      y: A4_HEIGHT - y - h,
      width: w,
      height: h,
      color: this.toRgbColor(fill),
    });
  }

  /**
   * Merkt ein JPEG zum Zeichnen vor (Einbettung erfolgt dedupliziert in toBytes()).
   * So bleibt die Layout-Zeichen-API synchron wie bei PdfDocument.
   */
  image(img: PdfJpeg, x: number, y: number, w: number, h: number): void {
    this.pendingImages.push({ pageIndex: this.pageIndex, img, x, y, w, h });
  }

  private async flushImages(): Promise<void> {
    if (this.pendingImages.length === 0) return;
    const embedded = new Map<PdfJpeg, PDFImage>();
    for (const draw of this.pendingImages) {
      let image = embedded.get(draw.img);
      if (!image) {
        image = await this.doc.embedJpg(draw.img.bytes);
        embedded.set(draw.img, image);
      }
      this.pages[draw.pageIndex].drawImage(image, {
        x: draw.x,
        y: A4_HEIGHT - draw.y - draw.h,
        width: draw.w,
        height: draw.h,
      });
    }
  }

  private attachOutputIntent(): void {
    const { PDFName, PDFString } = this.pdfLib;
    const ctx = this.doc.context;

    const iccStream = ctx.flateStream(this.srgbIcc, { N: 3 });
    const iccRef = ctx.register(iccStream);

    const outputIntent = ctx.obj({
      Type: PDFName.of("OutputIntent"),
      S: PDFName.of("GTS_PDFA1"),
      OutputConditionIdentifier: PDFString.of("sRGB IEC61966-2.1"),
      RegistryName: PDFString.of("http://www.color.org"),
      Info: PDFString.of("sRGB IEC61966-2.1"),
      DestOutputProfile: iccRef,
    });
    const outputIntentRef = ctx.register(outputIntent);

    this.doc.catalog.set(PDFName.of("OutputIntents"), ctx.obj([outputIntentRef]));
  }

  private attachXmpMetadata(meta: PdfA3Metadata, date: Date): void {
    const { PDFName } = this.pdfLib;
    const ctx = this.doc.context;

    // PDF/A-3b verlangt einen unkomprimierten XMP-Stream (/Type /Metadata /Subtype /XML).
    const xmpString = buildXmpMetadata(meta, formatXmpDateUtc(date));
    const xmpBytes = new TextEncoder().encode(xmpString);
    const metadataStream = ctx.stream(xmpBytes, {
      Type: PDFName.of("Metadata"),
      Subtype: PDFName.of("XML"),
      Length: xmpBytes.length,
    });
    const metadataRef = ctx.register(metadataStream);

    this.doc.catalog.set(PDFName.of("Metadata"), metadataRef);
  }

  private attachZugferdXml(xml: string, date: Date): void {
    const { PDFHexString, PDFName, PDFString } = this.pdfLib;
    const ctx = this.doc.context;

    const xmlBytes = new TextEncoder().encode(xml);
    const pdfDate = PDFString.fromDate(date);

    // MIME-Type "text/xml" als PDF-Name (Slash als #2F kodiert, gem. ISO 32000-1 § 7.3.5).
    const efStream = ctx.flateStream(xmlBytes, {
      Type: PDFName.of("EmbeddedFile"),
      Subtype: PDFName.of("text#2Fxml"),
      Params: ctx.obj({
        Size: xmlBytes.length,
        CreationDate: pdfDate,
        ModDate: pdfDate,
      }),
    });
    const efStreamRef = ctx.register(efStream);

    const fileSpec = ctx.obj({
      Type: PDFName.of("Filespec"),
      F: PDFString.of(FACTURX_FILENAME),
      UF: PDFHexString.fromText(FACTURX_FILENAME),
      Desc: PDFString.of("ZUGFeRD 2.3 / EN 16931 XML invoice"),
      AFRelationship: PDFName.of("Alternative"),
      EF: ctx.obj({
        F: efStreamRef,
        UF: efStreamRef,
      }),
    });
    const fileSpecRef = ctx.register(fileSpec);

    // Catalog /AF (PDF/A-3 Associated Files) + /Names /EmbeddedFiles
    this.doc.catalog.set(PDFName.of("AF"), ctx.obj([fileSpecRef]));

    const efTree = ctx.obj({
      Names: ctx.obj([PDFString.of(FACTURX_FILENAME), fileSpecRef]),
    });
    const efTreeRef = ctx.register(efTree);
    this.doc.catalog.set(PDFName.of("Names"), ctx.obj({ EmbeddedFiles: efTreeRef }));
  }

  /** Erzeugt die fertige, deterministische PDF/A-3b-Datei als Bytes. */
  async toBytes(meta: PdfA3Metadata): Promise<Uint8Array> {
    await this.flushImages();

    const date = parseIsoDateUtc(meta.dateIso);
    const { PDFHexString, PDFName, PDFString } = this.pdfLib;

    // /Info-Dictionary exakt synchron zu XMP-Metadaten (ISO 19005-3 § 6.7.3).
    this.doc.setTitle(meta.title);
    this.doc.setAuthor(meta.author);
    this.doc.setSubject(meta.subject ?? meta.title);
    this.doc.setCreator(CREATOR_TOOL);
    this.doc.setProducer(PRODUCER);
    this.doc.setCreationDate(date);
    this.doc.setModificationDate(date);

    this.doc.catalog.set(PDFName.of("Lang"), PDFString.of("de-DE"));
    this.attachOutputIntent();
    this.attachXmpMetadata(meta, date);
    if (meta.zugferdXml) {
      this.attachZugferdXml(meta.zugferdXml, date);
    }

    // Deterministische Trailer-/ID (Pflicht für PDF/A-3b und byte-identische Reproduzierbarkeit).
    const idHex = deterministicPdfIdHex(`${meta.documentSeed}|${meta.dateIso}|${meta.zugferdXml ? "fx" : "pdfa"}`);
    this.doc.context.trailerInfo.ID = this.doc.context.obj([
      PDFHexString.of(idHex),
      PDFHexString.of(idHex),
    ]);

    return this.doc.save({
      useObjectStreams: false,
      updateFieldAppearances: false,
    });
  }
}
