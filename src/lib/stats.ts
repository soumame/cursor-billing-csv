import type { BillingCsvRow, BillingStats, ModelRankingItem } from "../types/billing";
import type { ExchangeRateSummary } from "./exchange";

const NON_BILLABLE_KINDS = new Set(["Included", "Errored, No Charge"]);

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function toLocalDateKey(dateText: string): string {
  const date = new Date(dateText);
  if (Number.isNaN(date.getTime())) {
    return "Invalid Date";
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toLocalTime(dateText: string): string {
  const date = new Date(dateText);
  if (Number.isNaN(date.getTime())) {
    return "Invalid Time";
  }
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function uniqueLocalDates(rows: BillingCsvRow[]): string[] {
  return [...new Set(rows.map((row) => toLocalDateKey(row.Date)))].sort((a, b) =>
    a.localeCompare(b),
  );
}

export function filterRowsByLocalDates(rows: BillingCsvRow[], selectedDates: Set<string>): BillingCsvRow[] {
  return rows.filter((row) => selectedDates.has(toLocalDateKey(row.Date)));
}

function isBillableKind(kind: string): boolean {
  return !NON_BILLABLE_KINDS.has(kind.trim());
}

function buildDailySummariesFromMap(
  dailyMap: Map<
    string,
    {
      totalTokens: number;
      totalCostUsd: number;
      modelTokens: Map<string, number>;
    }
  >,
): BillingStats["dailySummaries"] {
  return [...dailyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, day]) => {
      const modelTokenShare = [...day.modelTokens.entries()]
        .map(([model, tokens]) => ({
          model,
          tokens,
          sharePercent: day.totalTokens > 0 ? roundCurrency((tokens / day.totalTokens) * 100) : 0,
        }))
        .sort((a, b) => b.tokens - a.tokens);

      const topModelByTokens = modelTokenShare[0]?.model ?? "-";
      return {
        date,
        topModelByTokens,
        totalTokens: day.totalTokens,
        totalCostUsd: roundCurrency(day.totalCostUsd),
        modelTokenShare,
      };
    });
}

export function buildStats(
  rows: BillingCsvRow[],
  sourceFile: string,
  selectedDates: string[],
  exchangeRateUsdJpy: ExchangeRateSummary,
): BillingStats {
  const modelMap = new Map<string, ModelRankingItem>();
  const costByKind: Record<string, number> = {};
  const details: BillingStats["details"] = [];
  const dailyMap = new Map<
    string,
    {
      totalTokens: number;
      totalCostUsd: number;
      modelTokens: Map<string, number>;
    }
  >();
  const dailyBillableMap = new Map<
    string,
    {
      totalTokens: number;
      totalCostUsd: number;
      modelTokens: Map<string, number>;
    }
  >();

  let inputWithCacheWrite = 0;
  let inputWithoutCacheWrite = 0;
  let cacheRead = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let totalCost = 0;
  let inputWithCacheWriteBillable = 0;
  let inputWithoutCacheWriteBillable = 0;
  let cacheReadBillable = 0;
  let outputTokensBillable = 0;
  let totalTokensBillable = 0;
  let totalCostBillable = 0;
  let rowCountBillable = 0;

  for (const row of rows) {
    const current = modelMap.get(row.Model) ?? {
      model: row.Model,
      count: 0,
      totalCost: 0,
      totalTokens: 0,
    };

    current.count += 1;
    current.totalCost += row.Cost;
    current.totalTokens += row["Total Tokens"];
    modelMap.set(row.Model, current);

    costByKind[row.Kind] = (costByKind[row.Kind] ?? 0) + row.Cost;

    inputWithCacheWrite += row["Input (w/ Cache Write)"];
    inputWithoutCacheWrite += row["Input (w/o Cache Write)"];
    cacheRead += row["Cache Read"];
    outputTokens += row["Output Tokens"];
    totalTokens += row["Total Tokens"];
    totalCost += row.Cost;

    const localDate = toLocalDateKey(row.Date);
    const localTime = toLocalTime(row.Date);
    const billable = isBillableKind(row.Kind);
    details.push({
      localDate,
      localTime,
      kind: row.Kind,
      isBillable: billable,
      model: row.Model,
      tokens: row["Total Tokens"],
      costUsd: roundCurrency(row.Cost),
    });

    const day = dailyMap.get(localDate) ?? {
      totalTokens: 0,
      totalCostUsd: 0,
      modelTokens: new Map<string, number>(),
    };
    day.totalTokens += row["Total Tokens"];
    day.totalCostUsd += row.Cost;
    day.modelTokens.set(row.Model, (day.modelTokens.get(row.Model) ?? 0) + row["Total Tokens"]);
    dailyMap.set(localDate, day);

    if (billable) {
      rowCountBillable += 1;
      inputWithCacheWriteBillable += row["Input (w/ Cache Write)"];
      inputWithoutCacheWriteBillable += row["Input (w/o Cache Write)"];
      cacheReadBillable += row["Cache Read"];
      outputTokensBillable += row["Output Tokens"];
      totalTokensBillable += row["Total Tokens"];
      totalCostBillable += row.Cost;

      const dayBillable = dailyBillableMap.get(localDate) ?? {
        totalTokens: 0,
        totalCostUsd: 0,
        modelTokens: new Map<string, number>(),
      };
      dayBillable.totalTokens += row["Total Tokens"];
      dayBillable.totalCostUsd += row.Cost;
      dayBillable.modelTokens.set(
        row.Model,
        (dayBillable.modelTokens.get(row.Model) ?? 0) + row["Total Tokens"],
      );
      dailyBillableMap.set(localDate, dayBillable);
    }
  }

  const modelRanking = [...modelMap.values()]
    .map((item) => ({
      ...item,
      totalCost: roundCurrency(item.totalCost),
    }))
    .sort((a, b) => {
      if (b.totalCost !== a.totalCost) {
        return b.totalCost - a.totalCost;
      }
      return b.totalTokens - a.totalTokens;
    });

  for (const kind of Object.keys(costByKind)) {
    costByKind[kind] = roundCurrency(costByKind[kind] ?? 0);
  }

  details.sort((a, b) => {
    if (a.localDate !== b.localDate) {
      return a.localDate.localeCompare(b.localDate);
    }
    return a.localTime.localeCompare(b.localTime);
  });

  const dailySummaries: BillingStats["dailySummaries"] = buildDailySummariesFromMap(dailyMap);
  const dailySummariesBillable: BillingStats["dailySummariesBillable"] =
    buildDailySummariesFromMap(dailyBillableMap);

  const charts: BillingStats["charts"] = {
    dailyCostUsd: dailySummaries.map((day) => ({
      date: day.date,
      costUsd: day.totalCostUsd,
    })),
    dailyModelTokens: dailySummaries.map((day) => ({
      date: day.date,
      modelTokens: Object.fromEntries(day.modelTokenShare.map((item) => [item.model, item.tokens])),
    })),
    dailyCostUsdBillable: dailySummariesBillable.map((day) => ({
      date: day.date,
      costUsd: day.totalCostUsd,
    })),
    dailyModelTokensBillable: dailySummariesBillable.map((day) => ({
      date: day.date,
      modelTokens: Object.fromEntries(day.modelTokenShare.map((item) => [item.model, item.tokens])),
    })),
  };

  return {
    generatedAt: new Date().toISOString(),
    sourceFile,
    selectedDates,
    rowCount: rows.length,
    modelRanking,
    costByKind,
    totals: {
      inputWithCacheWrite,
      inputWithoutCacheWrite,
      cacheRead,
      outputTokens,
      totalTokens,
      totalCost: roundCurrency(totalCost),
    },
    exchangeRateUsdJpy,
    estimatedCostJpy: {
      minRate: Math.round(totalCost * exchangeRateUsdJpy.minRate),
      averageRate: Math.round(totalCost * exchangeRateUsdJpy.averageRate),
      maxRate: Math.round(totalCost * exchangeRateUsdJpy.maxRate),
    },
    estimatedCostJpyBillable: {
      minRate: Math.round(totalCostBillable * exchangeRateUsdJpy.minRate),
      averageRate: Math.round(totalCostBillable * exchangeRateUsdJpy.averageRate),
      maxRate: Math.round(totalCostBillable * exchangeRateUsdJpy.maxRate),
    },
    nonBillableKinds: [...NON_BILLABLE_KINDS],
    scopeTotals: {
      all: {
        rowCount: rows.length,
        inputWithCacheWrite,
        inputWithoutCacheWrite,
        cacheRead,
        outputTokens,
        totalTokens,
        totalCost: roundCurrency(totalCost),
      },
      billable: {
        rowCount: rowCountBillable,
        inputWithCacheWrite: inputWithCacheWriteBillable,
        inputWithoutCacheWrite: inputWithoutCacheWriteBillable,
        cacheRead: cacheReadBillable,
        outputTokens: outputTokensBillable,
        totalTokens: totalTokensBillable,
        totalCost: roundCurrency(totalCostBillable),
      },
    },
    details,
    dailySummaries,
    dailySummariesBillable,
    charts,
  };
}
