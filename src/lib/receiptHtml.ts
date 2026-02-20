import type { BillingStats } from "../types/billing";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function usd(value: number): string {
  return `$${value.toFixed(2)}`;
}

function jpy(value: number): string {
  return `¥${value.toLocaleString("ja-JP")}`;
}

function colorForModel(model: string): string {
  let hash = 0;
  for (let i = 0; i < model.length; i += 1) {
    hash = (hash * 31 + model.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return `hsl(${hue} 68% 46%)`;
}

function buildDailyCostBars(data: BillingStats["charts"]["dailyCostUsd"]): string {
  if (data.length === 0) {
    return `<div class="empty">データなし</div>`;
  }
  const maxCost = Math.max(...data.map((item) => item.costUsd), 1);
  return data
    .map((item) => {
      const ratio = Math.max((item.costUsd / maxCost) * 100, 2);
      return `
      <div class="bar-row">
        <div class="label">${escapeHtml(item.date)}</div>
        <div class="bar-wrap">
          <div class="bar" style="width:${ratio}%;"></div>
        </div>
        <div class="value">${usd(item.costUsd)}</div>
      </div>`;
    })
    .join("\n");
}

function buildModelTrendBars(data: BillingStats["charts"]["dailyModelTokens"]): string {
  if (data.length === 0) {
    return `<div class="empty">データなし</div>`;
  }
  return data
    .map((day) => {
      const total = Object.values(day.modelTokens).reduce((acc, value) => acc + value, 0);
      const segments = Object.entries(day.modelTokens)
        .sort((a, b) => b[1] - a[1])
        .map(([model, tokens]) => {
          const share = total > 0 ? (tokens / total) * 100 : 0;
          return `<div class="stack-segment" title="${escapeHtml(model)}: ${tokens.toLocaleString()}" style="width:${share}%; background:${colorForModel(model)};"></div>`;
        })
        .join("");

      const legends = Object.entries(day.modelTokens)
        .sort((a, b) => b[1] - a[1])
        .map(
          ([model, tokens]) =>
            `<span class="legend-item"><span class="legend-dot" style="background:${colorForModel(model)};"></span>${escapeHtml(model)} (${tokens.toLocaleString()})</span>`,
        )
        .join("");

      return `
      <div class="stack-row">
        <div class="label">${escapeHtml(day.date)}</div>
        <div class="stack-wrap">${segments}</div>
        <div class="legend">${legends}</div>
      </div>`;
    })
    .join("\n");
}

function buildDetailsTable(stats: BillingStats): string {
  const rows = stats.details
    .map(
      (item) => `
      <tr class="detail-row ${item.isBillable ? "billable" : "non-billable"}">
        <td>${escapeHtml(`${item.localDate} ${item.localTime}`)}</td>
        <td><span class="kind-badge ${item.isBillable ? "kind-billable" : "kind-non-billable"}">${escapeHtml(item.kind)}</span></td>
        <td>${escapeHtml(item.model)}</td>
        <td class="num">${item.tokens.toLocaleString()}</td>
        <td class="num">${usd(item.costUsd)}</td>
      </tr>`,
    )
    .join("\n");

  return `
  <table>
    <thead>
      <tr>
        <th>使用時刻</th>
        <th>Kind</th>
        <th>モデル</th>
        <th>トークン</th>
        <th>料金 (USD)</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="3">合計 (<span id="scope-label">全件</span>)</td>
        <td class="num" id="detail-total-tokens">${stats.scopeTotals.all.totalTokens.toLocaleString()}</td>
        <td class="num" id="detail-total-cost">${usd(stats.scopeTotals.all.totalCost)}</td>
      </tr>
    </tfoot>
  </table>`;
}

function buildDailySummaryTable(data: BillingStats["dailySummaries"]): string {
  const rows = data
    .map((item) => {
      const shareText = item.modelTokenShare
        .map((share) => `${share.model}: ${share.sharePercent.toFixed(2)}%`)
        .join("<br/>");
      return `
      <tr>
        <td>${escapeHtml(item.date)}</td>
        <td>${escapeHtml(item.topModelByTokens)}</td>
        <td class="num">${item.totalTokens.toLocaleString()}</td>
        <td>${shareText}</td>
      </tr>`;
    })
    .join("\n");

  return `
  <table>
    <thead>
      <tr>
        <th>日付</th>
        <th>最も利用したモデル</th>
        <th>トークン</th>
        <th>各モデルの割合</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>`;
}

export function buildReceiptHtml(stats: BillingStats): string {
  const scopeData = {
    all: {
      label: "全件",
      totalTokens: stats.scopeTotals.all.totalTokens,
      totalCost: stats.scopeTotals.all.totalCost,
      estimatedJpy: stats.estimatedCostJpy,
    },
    billable: {
      label: "課金対象のみ",
      totalTokens: stats.scopeTotals.billable.totalTokens,
      totalCost: stats.scopeTotals.billable.totalCost,
      estimatedJpy: stats.estimatedCostJpyBillable,
    },
  };

  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Cursor Billing Receipt Summary</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 24px; color: #111; }
    h1 { margin: 0 0 8px 0; font-size: 24px; }
    h2 { margin: 24px 0 8px 0; font-size: 18px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
    .meta { color: #555; font-size: 13px; margin-bottom: 16px; }
    .toggle { display: inline-flex; border: 1px solid #d1d5db; border-radius: 999px; overflow: hidden; margin: 10px 0 16px 0; }
    .toggle button { border: 0; background: #fff; padding: 8px 14px; cursor: pointer; font-size: 13px; }
    .toggle button.active { background: #111827; color: #fff; }
    .card { border: 1px solid #ddd; border-radius: 10px; padding: 12px; margin-bottom: 12px; }
    .bar-row, .stack-row { display: grid; grid-template-columns: 120px 1fr 100px; gap: 10px; align-items: center; margin: 8px 0; }
    .bar-wrap { height: 20px; background: #f3f4f6; border-radius: 999px; overflow: hidden; }
    .bar { height: 100%; background: #2563eb; border-radius: 999px; }
    .stack-wrap { height: 20px; background: #f3f4f6; border-radius: 999px; overflow: hidden; display: flex; }
    .stack-segment { height: 100%; }
    .legend { grid-column: 2 / 4; font-size: 12px; color: #444; margin-top: 4px; }
    .legend-item { margin-right: 10px; display: inline-flex; align-items: center; gap: 4px; }
    .legend-dot { width: 10px; height: 10px; border-radius: 999px; display: inline-block; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
    th, td { border: 1px solid #ddd; padding: 8px; vertical-align: top; }
    th { background: #f8f9fb; text-align: left; }
    tfoot td { background: #fbfbfb; font-weight: 600; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .kv { display: grid; grid-template-columns: 220px 1fr; gap: 8px; font-size: 14px; }
    .kind-badge { border-radius: 999px; padding: 2px 8px; font-size: 12px; white-space: nowrap; }
    .kind-billable { background: #dcfce7; color: #166534; }
    .kind-non-billable { background: #f3f4f6; color: #4b5563; }
    .summary-note { font-size: 12px; color: #4b5563; margin-top: 6px; }
    .empty { color: #6b7280; font-size: 13px; padding: 8px 0; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <h1>領収書風サマリー</h1>
  <div class="meta">
    対象ファイル: ${escapeHtml(stats.sourceFile)}<br/>
    作成時刻: ${escapeHtml(stats.generatedAt)}<br/>
    対象日付: ${escapeHtml(stats.selectedDates.join(", "))}
  </div>
  <div class="meta">
    課金対象外Kind: ${escapeHtml(stats.nonBillableKinds.join(", "))}
  </div>

  <div class="toggle">
    <button id="btn-all" class="active" type="button">全件表示</button>
    <button id="btn-billable" type="button">課金対象のみ</button>
  </div>

  <h2>1. グラフ</h2>
  <div class="card scope-all">
    <strong>日付ごとの利用料 (USD)</strong>
    ${buildDailyCostBars(stats.charts.dailyCostUsd)}
  </div>
  <div class="card scope-billable hidden">
    <strong>日付ごとの利用料 (USD) - 課金対象のみ</strong>
    ${buildDailyCostBars(stats.charts.dailyCostUsdBillable)}
  </div>
  <div class="card scope-all">
    <strong>使用モデルの推移（トークン比率）</strong>
    ${buildModelTrendBars(stats.charts.dailyModelTokens)}
  </div>
  <div class="card scope-billable hidden">
    <strong>使用モデルの推移（トークン比率） - 課金対象のみ</strong>
    ${buildModelTrendBars(stats.charts.dailyModelTokensBillable)}
  </div>

  <h2>2. 明細（使用時刻・Kind・モデル・トークン・料金）</h2>
  ${buildDetailsTable(stats)}
  <div class="summary-note">課金対象のみ表示時は Included / Errored, No Charge を除外します。</div>

  <h2>3. 日ごとのサマリー</h2>
  <div class="scope-all">
    ${buildDailySummaryTable(stats.dailySummaries)}
  </div>
  <div class="scope-billable hidden">
    ${buildDailySummaryTable(stats.dailySummariesBillable)}
  </div>

  <h2>4. 為替レートに基づいた情報</h2>
  <div class="card kv">
    <div>対象</div><div id="fx-scope-label">全件</div>
    <div>最大レート換算コスト (JPY)</div><div id="fx-max">${jpy(stats.estimatedCostJpy.maxRate)}</div>
    <div>予想(平均)レート換算コスト (JPY)</div><div id="fx-avg">${jpy(stats.estimatedCostJpy.averageRate)}</div>
    <div>最低レート換算コスト (JPY)</div><div id="fx-min">${jpy(stats.estimatedCostJpy.minRate)}</div>
    <div>最大レート (USD/JPY)</div><div>${stats.exchangeRateUsdJpy.maxRate}</div>
    <div>平均レート (USD/JPY)</div><div>${stats.exchangeRateUsdJpy.averageRate}</div>
    <div>最低レート (USD/JPY)</div><div>${stats.exchangeRateUsdJpy.minRate}</div>
    <div>レートソース</div><div>${escapeHtml(stats.exchangeRateUsdJpy.source)}</div>
  </div>
  <script>
    const scopeData = ${JSON.stringify(scopeData)};
    const allButton = document.getElementById("btn-all");
    const billableButton = document.getElementById("btn-billable");
    const scopeLabel = document.getElementById("scope-label");
    const detailTotalTokens = document.getElementById("detail-total-tokens");
    const detailTotalCost = document.getElementById("detail-total-cost");
    const fxScopeLabel = document.getElementById("fx-scope-label");
    const fxMax = document.getElementById("fx-max");
    const fxAvg = document.getElementById("fx-avg");
    const fxMin = document.getElementById("fx-min");
    const scopeAllElements = Array.from(document.querySelectorAll(".scope-all"));
    const scopeBillableElements = Array.from(document.querySelectorAll(".scope-billable"));
    const detailRows = Array.from(document.querySelectorAll(".detail-row"));

    function formatUsd(value) {
      return "$" + Number(value).toFixed(2);
    }
    function formatJpy(value) {
      return "¥" + Number(value).toLocaleString("ja-JP");
    }
    function applyScope(scope) {
      const isBillable = scope === "billable";
      allButton.classList.toggle("active", !isBillable);
      billableButton.classList.toggle("active", isBillable);
      scopeAllElements.forEach((el) => el.classList.toggle("hidden", isBillable));
      scopeBillableElements.forEach((el) => el.classList.toggle("hidden", !isBillable));
      detailRows.forEach((row) => {
        const nonBillable = row.classList.contains("non-billable");
        row.classList.toggle("hidden", isBillable && nonBillable);
      });

      const data = scopeData[scope];
      scopeLabel.textContent = data.label;
      detailTotalTokens.textContent = Number(data.totalTokens).toLocaleString("ja-JP");
      detailTotalCost.textContent = formatUsd(data.totalCost);
      fxScopeLabel.textContent = data.label;
      fxMax.textContent = formatJpy(data.estimatedJpy.maxRate);
      fxAvg.textContent = formatJpy(data.estimatedJpy.averageRate);
      fxMin.textContent = formatJpy(data.estimatedJpy.minRate);
    }
    allButton.addEventListener("click", () => applyScope("all"));
    billableButton.addEventListener("click", () => applyScope("billable"));
    applyScope("all");
  </script>
</body>
</html>`;
}
