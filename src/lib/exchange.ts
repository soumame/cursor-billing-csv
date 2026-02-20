type PerDateRate = {
  requestedDate: string;
  effectiveDate: string;
  rate: number;
};

export type ExchangeRateSummary = {
  source: string;
  fetchedAt: string;
  requestedDates: string[];
  perDate: PerDateRate[];
  minRate: number;
  maxRate: number;
  averageRate: number;
};

type FrankfurterResponse = {
  date: string;
  rates: Record<string, number>;
};

function roundRate(value: number): number {
  return Math.round(value * 10000) / 10000;
}

async function fetchUsdJpyRateForDate(date: string): Promise<PerDateRate> {
  const url = `https://api.frankfurter.app/${date}?from=USD&to=JPY`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`為替レート取得に失敗しました: ${date} (status=${response.status})`);
  }

  const json = (await response.json()) as FrankfurterResponse;
  const rate = json.rates.JPY;
  if (rate === undefined || !Number.isFinite(rate)) {
    throw new Error(`JPYレートが取得できませんでした: ${date}`);
  }

  return {
    requestedDate: date,
    effectiveDate: json.date,
    rate: roundRate(rate),
  };
}

export async function fetchUsdJpySummary(dates: string[]): Promise<ExchangeRateSummary> {
  if (dates.length === 0) {
    throw new Error("為替レート取得対象の日付がありません。");
  }

  const uniqueDates = [...new Set(dates)].sort((a, b) => a.localeCompare(b));
  const perDate = await Promise.all(uniqueDates.map((date) => fetchUsdJpyRateForDate(date)));
  const rates = perDate.map((item) => item.rate);

  const minRate = Math.min(...rates);
  const maxRate = Math.max(...rates);
  const averageRate = rates.reduce((acc, value) => acc + value, 0) / rates.length;

  return {
    source: "Frankfurter (https://api.frankfurter.app)",
    fetchedAt: new Date().toISOString(),
    requestedDates: uniqueDates,
    perDate,
    minRate: roundRate(minRate),
    maxRate: roundRate(maxRate),
    averageRate: roundRate(averageRate),
  };
}
