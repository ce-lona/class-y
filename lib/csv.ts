/**
 * CSV im Browser herunterladen. Standard: Semikolon, UTF-8 mit BOM für Excel. Für Bank-Importe
 * (z. B. Qonto) `{ separator: ",", bom: false }`.
 */
export function downloadCsv(
  fileName: string,
  header: string[],
  rows: (string | number | null | undefined)[][],
  { separator = ";", bom = true }: { separator?: string; bom?: boolean } = {},
) {
  const escape = (value: string | number | null | undefined) => {
    const text = value == null ? "" : String(value);
    return text.includes(separator) || /["\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const body = [header, ...rows].map((row) => row.map(escape).join(separator)).join("\r\n");
  const blob = new Blob([(bom ? "﻿" : "") + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName.endsWith(".csv") ? fileName : `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
