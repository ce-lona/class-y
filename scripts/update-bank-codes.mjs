#!/usr/bin/env node
// Erzeugt lib/data/bank-codes-de.json aus der Bankleitzahlendatei der Deutschen Bundesbank.
//
// 1. Datei „Bankleitzahlendateien ungepackt“ als TXT herunterladen:
//    https://www.bundesbank.de/de/aufgaben/unbarer-zahlungsverkehr/serviceangebot/bankleitzahlen
// 2. node scripts/update-bank-codes.mjs ~/Downloads/blz-aktuell-txt-data.txt
//
// Format (feste Spaltenbreiten, ISO-8859-1): BLZ 1–8, Merkmal 9 (1 = Hauptstelle),
// Bezeichnung 10–67, Kurzbezeichnung 108–134, BIC 140–150.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("Aufruf: node scripts/update-bank-codes.mjs <blz-aktuell-txt-data.txt>");
  process.exit(1);
}

const rows = readFileSync(file, "latin1").split(/\r?\n/).filter((l) => l.length >= 150);
const out = {};
// Hauptstellen zuerst, damit sie Namen und BIC liefern; Filialen füllen nur fehlende BICs.
rows.sort((a, b) => (a[8] === "1" ? 0 : 1) - (b[8] === "1" ? 0 : 1));
for (const line of rows) {
  const blz = line.slice(0, 8);
  const name = line.slice(9, 67).trim();
  const bic = line.slice(139, 150).trim();
  if (!out[blz]) out[blz] = [bic, name];
  else if (!out[blz][0] && bic) out[blz][0] = bic;
}
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(new URL("../lib/data/bank-codes-de.json", import.meta.url), JSON.stringify(sorted));
console.log(`${Object.keys(sorted).length} Bankleitzahlen geschrieben.`);
