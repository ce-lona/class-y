#!/usr/bin/env node
/**
 * Erzeugt eine vollständige Testmatrix von ZUGFeRD-2.3-Gutschriften, Stornogutschriften,
 * Tätigkeitsnachweisen und Entwürfen aus den produktiven Funktionen (lib/creditNotePdf.ts +
 * lib/zugferdXml.ts) und prüft Determinismus, PDF/A-3b-Struktur, eingebettete factur-x.xml
 * und EN-16931-Invarianten.
 *
 * Verwendung:
 *   node scripts/validate-zugferd.mjs
 *   node scripts/validate-zugferd.mjs --out /tmp/zugferd-samples
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from "pdf-lib";

const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const outArgIndex = process.argv.indexOf("--out");
const outDir = outArgIndex >= 0 ? path.resolve(process.argv[outArgIndex + 1]) : null;
if (outDir) fs.mkdirSync(outDir, { recursive: true });

const jiti = createJiti(import.meta.url, {
  alias: { "@": rootDir },
});

const { buildCreditNotePdf } = await jiti.import(path.join(rootDir, "lib/creditNotePdf.ts"));
const { parseJpeg } = await jiti.import(path.join(rootDir, "lib/pdf.ts"));

const assets = {
  fontRegular: new Uint8Array(fs.readFileSync(path.join(rootDir, "public/pdfjs/standard_fonts/LiberationSans-Regular.ttf"))),
  fontBold: new Uint8Array(fs.readFileSync(path.join(rootDir, "public/pdfjs/standard_fonts/LiberationSans-Bold.ttf"))),
  srgbIcc: new Uint8Array(fs.readFileSync(path.join(rootDir, "public/pdf/srgb.icc"))),
};

const logoBytes = new Uint8Array(fs.readFileSync(path.join(rootDir, "public/brand/class-y-logo.jpg")));
const sampleLogo = parseJpeg(logoBytes);
assert.ok(sampleLogo, "Test-Logo public/brand/class-y-logo.jpg muss ein gültiges JPEG sein");

const baseIssuer = {
  name: "beneFit Studio",
  legal_name: "beneFit Studio GmbH",
  legal_form: "GmbH",
  registered_office: "Hamburg",
  register_court: "Amtsgericht Hamburg",
  register_number: "HRB 12345",
  managing_directors: "Erika Muster",
  vat_id: "DE123456789",
  invoice_email: "buchhaltung@benefit-studio.example",
  street: "Musterstraße",
  house_number: "12",
  postal_code: "20095",
  city: "Hamburg",
  country: "DE",
};

const baseRecipient = {
  name: "Max Mustermann",
  street: "Trainerweg",
  house_number: "5a",
  postal_code: "20253",
  city: "Hamburg",
  country: "DE",
  email: "max.mustermann@trainer.example",
  tax_number: "42/123/45678",
  vat_id: "DE987654321",
  iban: "DE89370400440532013000",
  kleinunternehmer: false,
  company_name: null,
  supplier_number: "1042",
};

const baseLines = [
  {
    key: "s1",
    date: "2026-11-04",
    start: "18:00",
    end: "19:00",
    minutes: 60,
    studio_id: "st1",
    studio: "City Nord",
    course: "YOGA",
    substitution: false,
    ad_hoc: false,
    rate_model: "per_course",
    fee: 45,
  },
  {
    key: "s2",
    date: "2026-11-11",
    start: "17:00",
    end: "17:45",
    minutes: 45,
    studio_id: "st2",
    studio: "Eimsbüttel",
    course: "BODY PUMP",
    substitution: true,
    ad_hoc: false,
    rate_model: "hourly",
    fee: 45, // mit 45-Min-Rundung wie 1 Std. vergütet
  },
  {
    key: "s3",
    date: "2026-11-18",
    start: "19:00",
    end: "19:50",
    minutes: 50,
    studio_id: "st1",
    studio: "City Nord",
    course: "PILATES",
    substitution: false,
    ad_hoc: true,
    rate_model: "per_minute",
    fee: 37.5,
  },
];

function makeDoc(overrides) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    kind: "credit_note",
    number: "G-2026-11-0001",
    version: 1,
    issue_date: "2026-12-01",
    status: "open",
    review_due: "2026-12-04",
    net: 127.5,
    vat_rate: 0.19,
    vat: 24.23,
    gross: 151.73,
    snapshot: {
      issuer: { ...baseIssuer },
      recipient: { ...baseRecipient },
      studio_name: null,
      employment_type: "freelancer",
      rate_model: "per_course",
      rate_amount: 45,
      consent_at: "2026-01-15T10:00:00Z",
      period_from: "2026-11-01",
      period_to: "2026-11-30",
      payment_due: "2026-12-11",
      payment_days: 10,
      lines: baseLines,
      fixed_amount: null,
      course_count: 3,
      minutes: 155,
    },
    ...overrides,
  };
}

/** @type {Array<{ file: string; doc: any; logo?: any; expectXml: boolean; expectedType?: string; expectedTaxCat?: string; expectAllowance?: boolean; expectRef?: string; expectPeriodStart?: string }>} */
const fixtures = [
  {
    file: "01_gutschrift_19pct_kurse_logo.pdf",
    doc: makeDoc({ id: "fix-01", number: "G-2026-11-0001" }),
    logo: sampleLogo,
    expectXml: true,
    expectedType: "389",
    expectedTaxCat: "S",
  },
  {
    file: "02_gutschrift_kleinunternehmer.pdf",
    doc: makeDoc({
      id: "fix-02",
      number: "G-2026-11-0002",
      net: 127.5,
      vat_rate: 0,
      vat: 0,
      gross: 127.5,
      snapshot: {
        ...makeDoc({}).snapshot,
        recipient: { ...baseRecipient, kleinunternehmer: true, vat_id: null },
      },
    }),
    expectXml: true,
    expectedType: "389",
    expectedTaxCat: "E",
  },
  {
    file: "03_gutschrift_19pct_abzug_provision_koord.pdf",
    // pre_net = 127.50 + 15.00 (provision) + 80.00 (coord) = 222.50; deduction = 2.50 -> net = 220.00; vat = 41.80; gross = 261.80
    doc: makeDoc({
      id: "fix-03",
      number: "G-2026-11-0003",
      net: 220,
      vat_rate: 0.19,
      vat: 41.8,
      gross: 261.8,
      snapshot: {
        ...makeDoc({}).snapshot,
        extras: {
          provision: { amount: 15, count: 3, hours: 3, rate: 5 },
          coordination: [{ studio_id: "st1", studio: "City Nord", amount: 80 }],
          deduction: { label: "Verwaltungspauschale", amount: 2.5 },
        },
      },
    }),
    expectXml: true,
    expectedType: "389",
    expectedTaxCat: "S",
    expectAllowance: true,
  },
  {
    file: "04_gutschrift_summenzeile_nachmeldung_firma.pdf",
    // summary = 400.00; deduction = 10.00 -> net = 390.00; vat = 74.10; gross = 464.10
    doc: makeDoc({
      id: "fix-04",
      number: "G-2026-11-0004",
      net: 390,
      vat_rate: 0.19,
      vat: 74.1,
      gross: 464.1,
      snapshot: {
        ...makeDoc({}).snapshot,
        recipient: { ...baseRecipient, company_name: "Muster.Fit GmbH", name: "Erika Beispiel" },
        extras: {
          summary: { label: "Kurskoordination & Kurse", amount: 400 },
          deduction: { label: "Bearbeitungsgebühr (§ 3)", amount: 10 },
          late: { count: 1, from: "2026-10-22", months: ["2026-10"] },
        },
      },
    }),
    expectXml: true,
    expectedType: "389",
    expectedTaxCat: "S",
    expectAllowance: true,
    expectPeriodStart: "20261022",
  },
  {
    file: "05_storno_19pct.pdf",
    // DB speichert Stornos negativ (-220 / -41.80 / -261.80); XML 261 muss positive Beträge ausgeben!
    doc: makeDoc({
      id: "fix-05",
      kind: "cancellation",
      number: "G-2026-11-0003-S1",
      status: "issued",
      net: -220,
      vat_rate: 0.19,
      vat: -41.8,
      gross: -261.8,
      snapshot: {
        ...makeDoc({}).snapshot,
        cancels: { number: "G-2026-11-0003", issue_date: "2026-12-01" },
        extras: {
          provision: { amount: 15, count: 3, hours: 3, rate: 5 },
          coordination: [{ studio_id: "st1", studio: "City Nord", amount: 80 }],
          deduction: { label: "Verwaltungspauschale", amount: 2.5 },
        },
      },
    }),
    expectXml: true,
    expectedType: "261",
    expectedTaxCat: "S",
    expectAllowance: true,
    expectRef: "G-2026-11-0003",
  },
  {
    file: "06_storno_kleinunternehmer.pdf",
    doc: makeDoc({
      id: "fix-06",
      kind: "cancellation",
      number: "G-2026-11-0002-S1",
      status: "issued",
      net: -127.5,
      vat_rate: 0,
      vat: 0,
      gross: -127.5,
      snapshot: {
        ...makeDoc({}).snapshot,
        recipient: { ...baseRecipient, kleinunternehmer: true, vat_id: null },
        cancels: { number: "G-2026-11-0002", issue_date: "2026-12-01" },
      },
    }),
    expectXml: true,
    expectedType: "261",
    expectedTaxCat: "E",
    expectRef: "G-2026-11-0002",
  },
  {
    file: "07_gutschrift_monatspauschale_korrektur.pdf",
    doc: makeDoc({
      id: "fix-07",
      number: "G-2026-11-0001-01",
      net: 650,
      vat_rate: 0.19,
      vat: 123.5,
      gross: 773.5,
      snapshot: {
        ...makeDoc({}).snapshot,
        rate_model: "fixed",
        rate_amount: 650,
        fixed_amount: 650,
        lines: baseLines.map((l) => ({ ...l, rate_model: "fixed", fee: null })),
        replaces: {
          number: "G-2026-11-0001",
          issue_date: "2026-12-01",
          gross: 700,
          cancellation_number: "G-2026-11-0001-S1",
          cancellation_date: "2026-12-02",
        },
      },
    }),
    expectXml: true,
    expectedType: "389",
    expectedTaxCat: "S",
    expectRef: "G-2026-11-0001",
  },
  {
    file: "08_gutschrift_koordination_eigen.pdf",
    doc: makeDoc({
      id: "fix-08",
      number: "GK-2026-11-0001",
      net: 350,
      vat_rate: 0.19,
      vat: 66.5,
      gross: 416.5,
      snapshot: {
        ...makeDoc({}).snapshot,
        purpose: "coordination",
        lines: [],
        course_count: 0,
        minutes: 0,
        extras: {
          coordination: [
            { studio_id: "st1", studio: "City Nord", amount: 200 },
            { studio_id: "st2", studio: "Eimsbüttel", amount: 150 },
          ],
        },
      },
    }),
    expectXml: true,
    expectedType: "389",
    expectedTaxCat: "S",
  },
  {
    file: "09_gutschrift_null_netto_abzug.pdf",
    // pre_net = 45.00; deduction = 45.00 -> net = 0, vat = 0, gross = 0
    doc: makeDoc({
      id: "fix-09",
      number: "G-2026-11-0009",
      net: 0,
      vat_rate: 0.19,
      vat: 0,
      gross: 0,
      snapshot: {
        ...makeDoc({}).snapshot,
        lines: [baseLines[0]],
        course_count: 1,
        minutes: 60,
        extras: {
          deduction: { label: "Verwaltungspauschale", amount: 45 },
        },
      },
    }),
    expectXml: true,
    expectedType: "389",
    expectedTaxCat: "S",
    expectAllowance: true,
  },
  {
    file: "10_gutschrift_legacy_snapshot.pdf",
    // Alt-Beleg ohne email, invoice_email, legal_name, supplier_number, country
    doc: makeDoc({
      id: "fix-10",
      number: "GS-2026-00001",
      snapshot: {
        ...makeDoc({}).snapshot,
        issuer: {
          name: "Altes Studio",
          street: "Altweg",
          house_number: "1",
          postal_code: "10115",
          city: "Berlin",
          country: null,
        },
        recipient: {
          name: "Anna Alt",
          street: "Nebenstraße",
          house_number: "9",
          postal_code: "10115",
          city: "Berlin",
          country: null,
          tax_number: "11/222/33333",
          vat_id: null,
          iban: "DE89370400440532013000",
          kleinunternehmer: false,
        },
      },
    }),
    expectXml: true,
    expectedType: "389",
    expectedTaxCat: "S",
  },
  {
    file: "11_taetigkeitsnachweis_ohne_xml.pdf",
    doc: makeDoc({
      id: "fix-11",
      kind: "statement",
      number: "TN-2026-11-0001",
      net: 127.5,
      vat_rate: 0,
      vat: 0,
      gross: 127.5,
      snapshot: {
        ...makeDoc({}).snapshot,
        employment_type: "minijob",
      },
    }),
    expectXml: false,
  },
  {
    file: "12_entwurf_ohne_xml.pdf",
    doc: makeDoc({
      id: "draft",
      kind: "credit_note",
      number: "Entwurf",
    }),
    expectXml: false,
  },
];

function decodeStreamBytes(stream) {
  if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
  if (stream instanceof PDFStream) return stream.getContents();
  throw new Error("Unexpected PDF stream type");
}

function checkXmlWellFormed(xml, label) {
  try {
    execFileSync("xmllint", ["--noout", "-"], { input: xml, stdio: ["pipe", "pipe", "pipe"] });
  } catch (err) {
    if (err && err.code === "ENOENT") return; // xmllint optional
    throw new Error(`xmllint Fehler in ${label}: ${err.stderr?.toString() ?? err.message}`);
  }
}

let passed = 0;

for (const fx of fixtures) {
  const bytes1 = await buildCreditNotePdf(fx.doc, fx.logo ?? null, { assets });
  const bytes2 = await buildCreditNotePdf(fx.doc, fx.logo ?? null, { assets });

  // 1. Determinismus: identische Eingaben → byte-identische PDF-Ausgabe
  assert.equal(
    Buffer.compare(Buffer.from(bytes1), Buffer.from(bytes2)),
    0,
    `${fx.file}: PDF ist nicht deterministisch!`,
  );

  // 2. PDF-Header & binäre Kommentarzeile (ISO 19005-3 § 6.1.2)
  const headerStr = Buffer.from(bytes1.subarray(0, 16)).toString("latin1");
  assert.ok(headerStr.startsWith("%PDF-1.7\n%"), `${fx.file}: Ungültiger PDF-Header`);
  assert.ok(bytes1[10] > 127 && bytes1[11] > 127 && bytes1[12] > 127 && bytes1[13] > 127, `${fx.file}: Binärkommentar fehlt`);

  // 3. PDF-Struktur via pdf-lib prüfen
  const pdf = await PDFDocument.load(bytes1);
  const ctx = pdf.context;

  // Trailer /ID vorhanden
  const trailerId = ctx.trailerInfo.ID;
  assert.ok(trailerId instanceof PDFArray && trailerId.size() === 2, `${fx.file}: Trailer /ID fehlt`);

  // OutputIntents mit GTS_PDFA1 + sRGB ICC
  const oi = pdf.catalog.lookup(PDFName.of("OutputIntents"), PDFArray);
  assert.ok(oi.size() >= 1, `${fx.file}: OutputIntents fehlt`);
  const oiDict = oi.lookup(0, PDFDict);
  assert.equal(oiDict.get(PDFName.of("S"))?.toString(), "/GTS_PDFA1", `${fx.file}: /S /GTS_PDFA1 fehlt`);
  const iccStream = oiDict.lookup(PDFName.of("DestOutputProfile"));
  assert.ok(iccStream instanceof PDFStream, `${fx.file}: DestOutputProfile ICC-Stream fehlt`);
  assert.equal(iccStream.dict.get(PDFName.of("N"))?.toString(), "3", `${fx.file}: ICC /N 3 fehlt`);

  // XMP-Metadaten unkomprimiert + pdfaid 3/B
  const metaStream = pdf.catalog.lookup(PDFName.of("Metadata"));
  assert.ok(metaStream instanceof PDFRawStream, `${fx.file}: XMP Metadata Stream fehlt`);
  assert.equal(metaStream.dict.get(PDFName.of("Filter")), undefined, `${fx.file}: XMP darf nicht komprimiert sein`);
  const xmp = Buffer.from(metaStream.contents).toString("utf8");
  assert.ok(xmp.includes("<pdfaid:part>3</pdfaid:part>"), `${fx.file}: pdfaid:part=3 fehlt`);
  assert.ok(xmp.includes("<pdfaid:conformance>B</pdfaid:conformance>"), `${fx.file}: pdfaid:conformance=B fehlt`);

  // Keine unembedded Type1 Standardfonts (Helvetica etc.)
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of("Type"))?.toString() === "/Font") {
      const subtype = obj.get(PDFName.of("Subtype"))?.toString();
      assert.notEqual(subtype, "/Type1", `${fx.file}: Unembedded Type1-Font gefunden!`);
    }
  }

  // Associated Files (/AF) & factur-x.xml prüfen
  const af = pdf.catalog.get(PDFName.of("AF"));
  if (!fx.expectXml) {
    assert.equal(af, undefined, `${fx.file}: Darf kein /AF enthalten`);
    assert.ok(!xmp.includes("fx:DocumentFileName"), `${fx.file}: Darf kein fx:-XMP-Schema enthalten`);
  } else {
    assert.ok(xmp.includes("<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>"), `${fx.file}: fx:DocumentFileName fehlt`);
    assert.ok(xmp.includes("<fx:Version>1.0</fx:Version>"), `${fx.file}: fx:Version=1.0 fehlt`);
    assert.ok(xmp.includes("<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>"), `${fx.file}: fx:ConformanceLevel fehlt`);

    const afArr = pdf.catalog.lookup(PDFName.of("AF"), PDFArray);
    assert.equal(afArr.size(), 1, `${fx.file}: /AF muss genau 1 FileSpec enthalten`);
    const fileSpec = afArr.lookup(0, PDFDict);
    assert.equal(fileSpec.get(PDFName.of("AFRelationship"))?.toString(), "/Alternative", `${fx.file}: /AFRelationship /Alternative fehlt`);
    const efDict = fileSpec.lookup(PDFName.of("EF"), PDFDict);
    const efRef = efDict.get(PDFName.of("F"));
    assert.ok(efRef instanceof PDFRef, `${fx.file}: /EF /F Referenz fehlt`);
    const efStream = ctx.lookup(efRef);
    assert.equal(efStream.dict.get(PDFName.of("Subtype"))?.toString(), "/text#2Fxml", `${fx.file}: MIME-Type text/xml fehlt`);

    const xml = Buffer.from(decodeStreamBytes(efStream)).toString("utf8");
    checkXmlWellFormed(xml, fx.file);

    assert.ok(xml.includes("urn:cen.eu:en16931:2017"), `${fx.file}: EN-16931-Guideline fehlt`);
    assert.ok(xml.includes(`<ram:TypeCode>${fx.expectedType}</ram:TypeCode>`), `${fx.file}: TypeCode ${fx.expectedType} fehlt`);
    assert.ok(xml.includes(`<ram:CategoryCode>${fx.expectedTaxCat}</ram:CategoryCode>`), `${fx.file}: CategoryCode ${fx.expectedTaxCat} fehlt`);
    if (fx.expectedTaxCat === "E") {
      assert.ok(xml.includes("Kleinunternehmer gemäß § 19 UStG"), `${fx.file}: BT-120 Kleinunternehmer-Text fehlt`);
    }
    if (fx.expectAllowance) {
      assert.ok(xml.includes("<ram:SpecifiedTradeAllowanceCharge>"), `${fx.file}: BG-20 Abzug fehlt`);
      assert.ok(xml.includes("<ram:AllowanceTotalAmount>"), `${fx.file}: BT-107 AllowanceTotalAmount fehlt`);
    }
    if (fx.expectRef) {
      assert.ok(xml.includes(`<ram:IssuerAssignedID>${fx.expectRef}</ram:IssuerAssignedID>`), `${fx.file}: BG-3 Referenz ${fx.expectRef} fehlt`);
    }
    if (fx.expectPeriodStart) {
      assert.ok(xml.includes(`<udt:DateTimeString format="102">${fx.expectPeriodStart}</udt:DateTimeString>`), `${fx.file}: BT-73 ${fx.expectPeriodStart} fehlt`);
    }
    // Keine negativen Beträge in EN 16931 (auch nicht bei Stornogutschrift 261!)
    assert.ok(
      !/<(?:ram:ChargeAmount|ram:LineTotalAmount|ram:ActualAmount|ram:AllowanceTotalAmount|ram:TaxBasisTotalAmount|ram:TaxTotalAmount|ram:CalculatedAmount|ram:BasisAmount|ram:GrandTotalAmount|ram:DuePayableAmount)[^>]*>-/.test(
        xml,
      ),
      `${fx.file}: Negativer Geldbetrag im XML gefunden!`,
    );
    // Rollen: Seller = Trainer (recipient), Buyer = Company (issuer)
    const sellerSection = xml.slice(xml.indexOf("<ram:SellerTradeParty>"), xml.indexOf("</ram:SellerTradeParty>"));
    const buyerSection = xml.slice(xml.indexOf("<ram:BuyerTradeParty>"), xml.indexOf("</ram:BuyerTradeParty>"));
    const expectedSeller = fx.doc.snapshot.recipient.company_name || fx.doc.snapshot.recipient.name;
    assert.ok(sellerSection.includes(expectedSeller), `${fx.file}: Seller muss Trainer:in/Firma (${expectedSeller}) sein`);
    assert.ok(buyerSection.includes(fx.doc.snapshot.issuer.legal_name || fx.doc.snapshot.issuer.name), `${fx.file}: Buyer muss Studio-Company sein`);

    if (outDir) {
      fs.writeFileSync(path.join(outDir, fx.file.replace(/\.pdf$/, ".xml")), xml, "utf8");
    }
  }

  // 4. pdf.js-Vorschau-Kompatibilität prüfen (identische Engine wie lib/pdfPreview.ts)
  const loadingTask = pdfjs.getDocument({ data: bytes1.slice(), useWasm: false, isEvalSupported: false });
  const pdfJsDoc = await loadingTask.promise;
  assert.ok(pdfJsDoc.numPages >= 1, `${fx.file}: pdf.js meldet 0 Seiten`);
  const firstPage = await pdfJsDoc.getPage(1);
  const textContent = await firstPage.getTextContent();
  assert.ok(textContent.items.length > 0, `${fx.file}: pdf.js findet keinen Text auf Seite 1`);
  const attachments = await pdfJsDoc.getAttachments();
  if (fx.expectXml) {
    const hasFacturX =
      attachments instanceof Map ? attachments.has("factur-x.xml") : Boolean(attachments?.["factur-x.xml"]);
    assert.ok(hasFacturX, `${fx.file}: pdf.js findet Anhang factur-x.xml nicht`);
  } else {
    const count = attachments instanceof Map ? attachments.size : Object.keys(attachments ?? {}).length;
    assert.equal(count, 0, `${fx.file}: pdf.js findet unerwartete Anhänge`);
  }
  await loadingTask.destroy();

  if (outDir) {
    fs.writeFileSync(path.join(outDir, fx.file), bytes1);
  }

  passed += 1;
  console.log(`✓ ${fx.file} (${bytes1.length.toLocaleString("en-US")} bytes${fx.expectXml ? `, ZUGFeRD ${fx.expectedType}/${fx.expectedTaxCat}` : ", PDF/A-3b ohne XML"})`);
}

console.log(`\nAlle ${passed}/${fixtures.length} ZUGFeRD-/PDF/A-3b-Prüffälle bestanden.`);
if (outDir) {
  console.log(`Musterdateien geschrieben nach: ${outDir}`);
}
