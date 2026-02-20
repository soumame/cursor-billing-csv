import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join, basename, extname } from "node:path";
import type { BillingCsvRow, BillingColumn } from "../types/billing";
import { REQUIRED_COLUMNS } from "../types/billing";

const INPUT_DIR = join(process.cwd(), "input");
const OUTPUT_DIR = join(process.cwd(), "output");

function parseCsvLine(line: string, delimiter: "," | "\t"): string[] {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      const next = line[i + 1];
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === delimiter && !inQuotes) {
      values.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  values.push(current);
  return values;
}

function detectDelimiter(headerLine: string): "," | "\t" {
  const tabCount = (headerLine.match(/\t/g) ?? []).length;
  const commaCount = (headerLine.match(/,/g) ?? []).length;
  return tabCount > commaCount ? "\t" : ",";
}

function toNumber(raw: string): number {
  const v = Number(raw.trim());
  return Number.isFinite(v) ? v : 0;
}

function normalizeHeader(value: string): string {
  return value.replace(/^\uFEFF/, "").trim();
}

export async function ensureIoDirs(): Promise<void> {
  await mkdir(INPUT_DIR, { recursive: true });
  await mkdir(OUTPUT_DIR, { recursive: true });
}

export async function listInputCsvFiles(): Promise<string[]> {
  await ensureIoDirs();
  const entries = await readdir(INPUT_DIR, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && extname(entry.name).toLowerCase() === ".csv")
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function validateHeaders(headers: string[]): void {
  const missing = REQUIRED_COLUMNS.filter((column) => !headers.includes(column));
  if (missing.length > 0) {
    throw new Error(`CSVヘッダーが不足しています: ${missing.join(", ")}`);
  }
}

function rowFromRecord(record: Record<string, string>): BillingCsvRow {
  return {
    Date: record.Date ?? "",
    Kind: record.Kind ?? "",
    Model: record.Model ?? "",
    "Max Mode": record["Max Mode"] ?? "",
    "Input (w/ Cache Write)": toNumber(record["Input (w/ Cache Write)"] ?? "0"),
    "Input (w/o Cache Write)": toNumber(record["Input (w/o Cache Write)"] ?? "0"),
    "Cache Read": toNumber(record["Cache Read"] ?? "0"),
    "Output Tokens": toNumber(record["Output Tokens"] ?? "0"),
    "Total Tokens": toNumber(record["Total Tokens"] ?? "0"),
    Cost: toNumber(record.Cost ?? "0"),
  };
}

export async function readBillingCsv(fileName: string): Promise<BillingCsvRow[]> {
  const fullPath = join(INPUT_DIR, fileName);
  const text = await Bun.file(fullPath).text();
  const rawLines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (rawLines.length === 0) {
    return [];
  }

  const delimiter = detectDelimiter(rawLines[0] ?? "");
  const headers = parseCsvLine(rawLines[0] ?? "", delimiter).map(normalizeHeader);
  validateHeaders(headers);

  const rows: BillingCsvRow[] = [];
  for (const line of rawLines.slice(1)) {
    const values = parseCsvLine(line, delimiter);
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = (values[index] ?? "").trim();
    });
    rows.push(rowFromRecord(record));
  }
  return rows;
}

function escapeCsvCell(value: string | number): string {
  const text = String(value);
  if (text.includes('"') || text.includes(",") || text.includes("\n")) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

export async function writeFilteredCsv(
  sourceFileName: string,
  rows: BillingCsvRow[],
  timestamp: string,
): Promise<string> {
  await ensureIoDirs();
  const sourceBase = basename(sourceFileName, ".csv");
  const outName = `filtered-${sourceBase}-${timestamp}.csv`;
  const outPath = join(OUTPUT_DIR, outName);

  const header = REQUIRED_COLUMNS.join(",");
  const lines = rows.map((row) =>
    REQUIRED_COLUMNS.map((column: BillingColumn) => escapeCsvCell(row[column])).join(","),
  );
  const content = [header, ...lines].join("\n");
  await writeFile(outPath, content, "utf8");
  return outPath;
}

export async function writeStatsJson(
  sourceFileName: string,
  stats: unknown,
  timestamp: string,
): Promise<string> {
  await ensureIoDirs();
  const sourceBase = basename(sourceFileName, ".csv");
  const outName = `stats-${sourceBase}-${timestamp}.json`;
  const outPath = join(OUTPUT_DIR, outName);
  await writeFile(outPath, JSON.stringify(stats, null, 2), "utf8");
  return outPath;
}

export async function writeReceiptHtml(
  sourceFileName: string,
  html: string,
  timestamp: string,
): Promise<string> {
  await ensureIoDirs();
  const sourceBase = basename(sourceFileName, ".csv");
  const outName = `receipt-${sourceBase}-${timestamp}.html`;
  const outPath = join(OUTPUT_DIR, outName);
  await writeFile(outPath, html, "utf8");
  return outPath;
}
