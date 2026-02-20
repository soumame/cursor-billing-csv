# cursor-billing-csv

Cursorの請求CSVから、ローカルタイムゾーンの日付で絞り込んだ明細CSVとstatsを生成するTUI CLIです。

## セットアップ

```bash
bun install
```

## 使い方

1. `input` ディレクトリに請求CSVを配置します。
2. 以下を実行します。

```bash
bun dev
```

3. TUI操作:
   - CSV選択画面: `↑/↓` または `j/k` で移動、`Enter`で決定
   - 日付チェック画面: `↑/↓` または `j/k` で移動、`Space`でチェック、`a`で全選択/解除、`Enter`で実行

為替レート取得のため、実行時にインターネット接続が必要です。

## 入力CSVフォーマット

ヘッダーは以下を想定します。

- `Date`
- `Kind`
- `Model`
- `Max Mode`
- `Input (w/ Cache Write)`
- `Input (w/o Cache Write)`
- `Cache Read`
- `Output Tokens`
- `Total Tokens`
- `Cost`

`Date` はISO日時文字列（例: `2026-02-12T05:57:45.340Z`）を想定し、抽出時はローカルタイムゾーン日付 (`YYYY-MM-DD`) で判定します。

## 出力

`output` ディレクトリに以下を出力します。

- `filtered-<input名>-<timestamp>.csv`: 選択日付に一致する明細
- `stats-<input名>-<timestamp>.json`: 集計結果
- `receipt-<input名>-<timestamp>.html`: 領収書風サマリー

statsには以下を含みます。

- 利用モデルランキング（`Model`別の件数・Cost合計・Total Tokens合計）
- `Kind`ごとの費用合計
- トータル `Input (w/ Cache Write)`, `Input (w/o Cache Write)`, `Cache Read`, `Output Tokens`, `Total Tokens`, `Cost`
- 選択日付ごとの USD/JPY レート
- レートの平均・最小・最大
- 平均/最小/最大レートで換算した予想日本円コスト
- 明細（使用時刻、モデル、トークン、料金）
- 日ごとのサマリー（日付、最も利用したモデル、トークン、各モデル割合）
- HTMLグラフ用データ（日付ごとの利用料、使用モデル推移）

## 領収書風HTMLの内容

出力されるHTMLは以下の順で表示されます。

1. グラフ
   - 日付ごとの利用料（USD）棒グラフ
   - 使用モデルの推移（トークン比率）棒グラフ
2. 明細表
   - 使用時刻、モデル、トークン、料金（USD）と合計
3. 日ごとのサマリー
   - 日付、最も利用したモデル、トークン、各モデル割合
4. 為替レートに基づいた情報
   - 最大/平均/最低レート換算の予想日本円コストと根拠レート

表示切り替え:

- `全件表示`
- `課金対象のみ`

`課金対象のみ` は `Included` と `Errored, No Charge` を除外して再計算した値を表示します。