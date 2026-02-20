import { basename } from "node:path";
import {
  ensureIoDirs,
  listInputCsvFiles,
  readBillingCsv,
  writeFilteredCsv,
  writeReceiptHtml,
  writeStatsJson,
} from "./lib/csv";
import { fetchUsdJpySummary } from "./lib/exchange";
import type { ExchangeRateSummary } from "./lib/exchange";
import { buildReceiptHtml } from "./lib/receiptHtml";
import { buildStats, filterRowsByLocalDates, uniqueLocalDates } from "./lib/stats";

type SingleSelectState = {
  cursor: number;
};

type MultiSelectState = {
  cursor: number;
  selected: Set<number>;
};

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  magenta: "\x1b[35m",
  gray: "\x1b[90m",
};

function clearScreen(): void {
  process.stdout.write("\x1Bc");
}

function style(text: string, ...codes: string[]): string {
  return `${codes.join("")}${text}${ANSI.reset}`;
}

function terminalWidth(): number {
  return Math.max(Math.min(process.stdout.columns ?? 100, 140), 80);
}

function clip(text: string, width: number): string {
  if (text.length <= width) {
    return text;
  }
  if (width <= 3) {
    return ".".repeat(width);
  }
  return `${text.slice(0, width - 3)}...`;
}

function padRight(text: string, width: number): string {
  const clipped = clip(text, width);
  return clipped + " ".repeat(Math.max(width - clipped.length, 0));
}

function renderCard(title: string, subtitle: string, lines: string[], footer: string[]): void {
  clearScreen();
  const width = terminalWidth();
  const inner = width - 4;
  const horizontal = "-".repeat(width - 2);

  process.stdout.write(`${style("Cursor Billing CSV", ANSI.bold, ANSI.cyan)}\n`);
  process.stdout.write(`${style("interactive invoice extractor", ANSI.dim)}\n\n`);
  process.stdout.write(`+${horizontal}+\n`);
  process.stdout.write(`| ${padRight(style(title, ANSI.bold), inner)} |\n`);
  process.stdout.write(`| ${padRight(style(subtitle, ANSI.gray), inner)} |\n`);
  process.stdout.write(`+${horizontal}+\n`);
  lines.forEach((line) => {
    process.stdout.write(`| ${padRight(line, inner)} |\n`);
  });
  process.stdout.write(`+${horizontal}+\n`);
  footer.forEach((line) => {
    process.stdout.write(`${style(line, ANSI.dim)}\n`);
  });
}

function windowed<T>(items: T[], cursor: number, maxItems = 14): { start: number; end: number } {
  if (items.length <= maxItems) {
    return { start: 0, end: items.length };
  }
  const half = Math.floor(maxItems / 2);
  let start = Math.max(cursor - half, 0);
  let end = start + maxItems;
  if (end > items.length) {
    end = items.length;
    start = end - maxItems;
  }
  return { start, end };
}

function formatTimestampForFile(): string {
  const iso = new Date().toISOString();
  return iso.replaceAll(":", "-").replaceAll(".", "-");
}

async function readKeypress(): Promise<string> {
  return new Promise((resolve) => {
    const onData = (buffer: Buffer) => {
      process.stdin.off("data", onData);
      resolve(buffer.toString("utf8"));
    };
    process.stdin.on("data", onData);
  });
}

function renderSingleSelect(title: string, files: string[], state: SingleSelectState): void {
  const { start, end } = windowed(files, state.cursor);
  const lines: string[] = [];
  lines.push(style(`CSV files: ${files.length}`, ANSI.yellow));
  lines.push("");

  files.slice(start, end).forEach((file, offset) => {
    const index = start + offset;
    const marker = state.cursor === index ? ">" : " ";
    const text =
      state.cursor === index
        ? style(`${marker} ${file}`, ANSI.bold, ANSI.green)
        : `${marker} ${file}`;
    lines.push(text);
  });

  if (start > 0 || end < files.length) {
    lines.push("");
    lines.push(style(`表示範囲: ${start + 1}-${end} / ${files.length}`, ANSI.gray));
  }

  renderCard(
    title,
    "入力CSVを1つ選択",
    lines,
    ["操作: ↑/↓ or j/k 移動 | Enter 決定 | q 終了"],
  );
}

async function chooseCsvFile(files: string[]): Promise<string | null> {
  const state: SingleSelectState = { cursor: 0 };

  while (true) {
    renderSingleSelect("Cursor Billing CSV を選択してください", files, state);
    const key = await readKeypress();

    if (key === "\u0003" || key.toLowerCase() === "q") {
      return null;
    }
    if (key === "\r" || key === "\n") {
      return files[state.cursor] ?? null;
    }
    if (key === "\u001b[A" || key.toLowerCase() === "k") {
      state.cursor = (state.cursor - 1 + files.length) % files.length;
      continue;
    }
    if (key === "\u001b[B" || key.toLowerCase() === "j") {
      state.cursor = (state.cursor + 1) % files.length;
    }
  }
}

function renderMultiSelect(title: string, options: string[], state: MultiSelectState): void {
  const { start, end } = windowed(options, state.cursor);
  const lines: string[] = [];
  lines.push(
    `${style("選択中", ANSI.yellow)}: ${style(String(state.selected.size), ANSI.bold, ANSI.green)} / ${options.length}`,
  );
  lines.push("");

  options.slice(start, end).forEach((date, offset) => {
    const index = start + offset;
    const cursor = state.cursor === index ? ">" : " ";
    const checked = state.selected.has(index) ? style("x", ANSI.green, ANSI.bold) : " ";
    const label =
      state.cursor === index
        ? style(`${cursor} [${checked}] ${date}`, ANSI.bold, ANSI.magenta)
        : `${cursor} [${checked}] ${date}`;
    lines.push(label);
  });

  if (start > 0 || end < options.length) {
    lines.push("");
    lines.push(style(`表示範囲: ${start + 1}-${end} / ${options.length}`, ANSI.gray));
  }

  renderCard(
    title,
    "複数日付をチェックして実行",
    lines,
    ["操作: ↑/↓ or j/k | Space 切替 | a 全選択/解除 | Enter 実行 | q 終了"],
  );
}

async function chooseDates(dates: string[]): Promise<string[] | null> {
  const state: MultiSelectState = { cursor: 0, selected: new Set<number>() };

  while (true) {
    renderMultiSelect("対象日付をチェックしてください", dates, state);
    const key = await readKeypress();

    if (key === "\u0003" || key.toLowerCase() === "q") {
      return null;
    }
    if (key === "\u001b[A" || key.toLowerCase() === "k") {
      state.cursor = (state.cursor - 1 + dates.length) % dates.length;
      continue;
    }
    if (key === "\u001b[B" || key.toLowerCase() === "j") {
      state.cursor = (state.cursor + 1) % dates.length;
      continue;
    }
    if (key === " ") {
      if (state.selected.has(state.cursor)) {
        state.selected.delete(state.cursor);
      } else {
        state.selected.add(state.cursor);
      }
      continue;
    }
    if (key.toLowerCase() === "a") {
      if (state.selected.size === dates.length) {
        state.selected.clear();
      } else {
        dates.forEach((_, idx) => state.selected.add(idx));
      }
      continue;
    }
    if (key === "\r" || key === "\n") {
      if (state.selected.size === 0) {
        continue;
      }
      return [...state.selected]
        .sort((a, b) => a - b)
        .map((index) => dates[index] ?? "")
        .filter((date) => date.length > 0);
    }
  }
}

function printStatsSummary(stats: ReturnType<typeof buildStats>): void {
  process.stdout.write(`\n${style("=== Stats ===", ANSI.bold, ANSI.cyan)}\n`);
  process.stdout.write(`${style("対象行数", ANSI.yellow)}: ${stats.rowCount}\n`);
  process.stdout.write(`${style("合計Cost(USD)", ANSI.yellow)}: ${stats.totals.totalCost}\n`);
  process.stdout.write(
    `Input Tokens (w/ cache write): ${stats.totals.inputWithCacheWrite}\n`,
  );
  process.stdout.write(
    `Input Tokens (w/o cache write): ${stats.totals.inputWithoutCacheWrite}\n`,
  );
  process.stdout.write(`Cache Read Tokens: ${stats.totals.cacheRead}\n`);
  process.stdout.write(`Output Tokens: ${stats.totals.outputTokens}\n`);
  process.stdout.write(`Total Tokens: ${stats.totals.totalTokens}\n`);
  process.stdout.write(`\n${style("予想コスト（JPY）", ANSI.bold)}:\n`);
  process.stdout.write(`- 最低レート換算: ¥${stats.estimatedCostJpy.minRate}\n`);
  process.stdout.write(`- 平均レート換算: ¥${stats.estimatedCostJpy.averageRate}\n`);
  process.stdout.write(`- 最高レート換算: ¥${stats.estimatedCostJpy.maxRate}\n`);
  process.stdout.write(
    `レート (USD/JPY): min=${stats.exchangeRateUsdJpy.minRate}, avg=${stats.exchangeRateUsdJpy.averageRate}, max=${stats.exchangeRateUsdJpy.maxRate}\n`,
  );

  process.stdout.write(`\n${style("モデルランキング (Cost降順)", ANSI.bold)}:\n`);
  if (stats.modelRanking.length === 0) {
    process.stdout.write("- なし\n");
  } else {
    stats.modelRanking.forEach((item, idx) => {
      process.stdout.write(
        `${idx + 1}. ${item.model} | count=${item.count} | cost=${item.totalCost} | totalTokens=${item.totalTokens}\n`,
      );
    });
  }

  process.stdout.write(`\n${style("Kindごとの費用", ANSI.bold)}:\n`);
  const kinds = Object.entries(stats.costByKind);
  if (kinds.length === 0) {
    process.stdout.write("- なし\n");
  } else {
    for (const [kind, cost] of kinds) {
      process.stdout.write(`- ${kind}: ${cost}\n`);
    }
  }
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY) {
    console.error("このCLIはTTY環境で実行してください。");
    process.exit(1);
  }

  await ensureIoDirs();
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");

  try {
    const files = await listInputCsvFiles();
    if (files.length === 0) {
      clearScreen();
      process.stdout.write("`input` にCSVがありません。CSVを配置して再実行してください。\n");
      return;
    }

    const selectedFile = await chooseCsvFile(files);
    if (!selectedFile) {
      clearScreen();
      process.stdout.write("キャンセルしました。\n");
      return;
    }

    const rows = await readBillingCsv(selectedFile);
    if (rows.length === 0) {
      clearScreen();
      process.stdout.write("CSVにデータ行がありません。\n");
      return;
    }

    const dates = uniqueLocalDates(rows).filter((date) => date !== "Invalid Date");
    if (dates.length === 0) {
      clearScreen();
      process.stdout.write("有効なDate列が見つかりませんでした。\n");
      return;
    }

    const selectedDates = await chooseDates(dates);
    if (!selectedDates) {
      clearScreen();
      process.stdout.write("キャンセルしました。\n");
      return;
    }

    const filteredRows = filterRowsByLocalDates(rows, new Set(selectedDates));
    let exchangeRateUsdJpy: ExchangeRateSummary;
    try {
      renderCard(
        "処理中",
        "為替レートを取得しています",
        [
          "選択した日付の USD/JPY レートを取得中...",
          "",
          `対象日付: ${selectedDates.join(", ")}`,
        ],
        ["この処理には数秒かかる場合があります"],
      );
      exchangeRateUsdJpy = await fetchUsdJpySummary(selectedDates);
    } catch (error) {
      clearScreen();
      const message = error instanceof Error ? error.message : "不明なエラー";
      process.stdout.write(`為替レート取得に失敗しました: ${message}\n`);
      process.stdout.write("ネットワーク接続を確認して再実行してください。\n");
      return;
    }
    const stats = buildStats(filteredRows, selectedFile, selectedDates, exchangeRateUsdJpy);
    const timestamp = formatTimestampForFile();
    const filteredPath = await writeFilteredCsv(selectedFile, filteredRows, timestamp);
    const statsPath = await writeStatsJson(selectedFile, stats, timestamp);
    const receiptHtml = buildReceiptHtml(stats);
    const receiptHtmlPath = await writeReceiptHtml(selectedFile, receiptHtml, timestamp);

    clearScreen();
    process.stdout.write(`${style("出力完了", ANSI.bold, ANSI.green)}\n`);
    process.stdout.write(`- 抽出CSV: ${style(filteredPath, ANSI.cyan)}\n`);
    process.stdout.write(`- Stats JSON: ${style(statsPath, ANSI.cyan)}\n`);
    process.stdout.write(`- Receipt HTML: ${style(receiptHtmlPath, ANSI.cyan)}\n`);
    process.stdout.write(`- 入力CSV: ${basename(selectedFile)}\n`);
    process.stdout.write(`- 選択日付: ${selectedDates.join(", ")}\n`);
    printStatsSummary(stats);
    process.stdout.write("\n");
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
  }
}

void main();
