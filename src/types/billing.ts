export type BillingCsvRow = {
  Date: string;
  Kind: string;
  Model: string;
  "Max Mode": string;
  "Input (w/ Cache Write)": number;
  "Input (w/o Cache Write)": number;
  "Cache Read": number;
  "Output Tokens": number;
  "Total Tokens": number;
  Cost: number;
};

export const REQUIRED_COLUMNS = [
  "Date",
  "Kind",
  "Model",
  "Max Mode",
  "Input (w/ Cache Write)",
  "Input (w/o Cache Write)",
  "Cache Read",
  "Output Tokens",
  "Total Tokens",
  "Cost",
] as const;

export type BillingColumn = (typeof REQUIRED_COLUMNS)[number];

export type ModelRankingItem = {
  model: string;
  count: number;
  totalCost: number;
  totalTokens: number;
};

export type BillingStats = {
  generatedAt: string;
  sourceFile: string;
  selectedDates: string[];
  rowCount: number;
  modelRanking: ModelRankingItem[];
  costByKind: Record<string, number>;
  totals: {
    inputWithCacheWrite: number;
    inputWithoutCacheWrite: number;
    cacheRead: number;
    outputTokens: number;
    totalTokens: number;
    totalCost: number;
  };
  exchangeRateUsdJpy: {
    source: string;
    fetchedAt: string;
    requestedDates: string[];
    perDate: Array<{
      requestedDate: string;
      effectiveDate: string;
      rate: number;
    }>;
    minRate: number;
    maxRate: number;
    averageRate: number;
  };
  estimatedCostJpy: {
    minRate: number;
    averageRate: number;
    maxRate: number;
  };
  estimatedCostJpyBillable: {
    minRate: number;
    averageRate: number;
    maxRate: number;
  };
  nonBillableKinds: string[];
  scopeTotals: {
    all: {
      rowCount: number;
      inputWithCacheWrite: number;
      inputWithoutCacheWrite: number;
      cacheRead: number;
      outputTokens: number;
      totalTokens: number;
      totalCost: number;
    };
    billable: {
      rowCount: number;
      inputWithCacheWrite: number;
      inputWithoutCacheWrite: number;
      cacheRead: number;
      outputTokens: number;
      totalTokens: number;
      totalCost: number;
    };
  };
  details: Array<{
    localDate: string;
    localTime: string;
    kind: string;
    isBillable: boolean;
    model: string;
    tokens: number;
    costUsd: number;
  }>;
  dailySummaries: Array<{
    date: string;
    topModelByTokens: string;
    totalTokens: number;
    totalCostUsd: number;
    modelTokenShare: Array<{
      model: string;
      tokens: number;
      sharePercent: number;
    }>;
  }>;
  dailySummariesBillable: Array<{
    date: string;
    topModelByTokens: string;
    totalTokens: number;
    totalCostUsd: number;
    modelTokenShare: Array<{
      model: string;
      tokens: number;
      sharePercent: number;
    }>;
  }>;
  charts: {
    dailyCostUsd: Array<{
      date: string;
      costUsd: number;
    }>;
    dailyModelTokens: Array<{
      date: string;
      modelTokens: Record<string, number>;
    }>;
    dailyCostUsdBillable: Array<{
      date: string;
      costUsd: number;
    }>;
    dailyModelTokensBillable: Array<{
      date: string;
      modelTokens: Record<string, number>;
    }>;
  };
};
