import {
  formatUtcDateKey,
  toUtcDateOnly,
} from "@/lib/services/paybackSnapshotService";

/**
 * Historical BTC/USDT daily closes from Binance's public market-data mirror
 * (data-api.binance.vision — api.binance.com geo-blocks Vercel's US IPs; see
 * paybackSnapshotService). Used to price past machine purchases in BTC.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
/** Binance's maximum candles per klines request. */
const KLINES_LIMIT = 1000;

// A completed day's close never changes, so it is safe to keep for the life
// of the server instance. Today's (still-open) candle is never cached.
const closedDayCache = new Map<string, number>();

/**
 * BTC/USDT daily close for each requested UTC day, keyed "YYYY-MM-DD". Days
 * Binance has no candle for are left out of the map. Today's entry is the
 * still-open candle's latest price.
 */
export const fetchBtcDailyClosesUsd = async (
  dates: Date[],
): Promise<Map<string, number>> => {
  const result = new Map<string, number>();
  const todayKey = formatUtcDateKey(toUtcDateOnly(new Date()));

  const missing: Date[] = [];
  for (const date of dates) {
    const key = formatUtcDateKey(toUtcDateOnly(date));
    const cached = closedDayCache.get(key);
    if (cached !== undefined) result.set(key, cached);
    else missing.push(toUtcDateOnly(date));
  }
  if (missing.length === 0) return result;

  const wanted = new Set(missing.map(formatUtcDateKey));
  const startMs = Math.min(...missing.map((d) => d.getTime()));
  const endMs = Math.max(...missing.map((d) => d.getTime()));

  // One request covers up to 1000 days; page through longer spans.
  for (let from = startMs; from <= endMs; from += KLINES_LIMIT * MS_PER_DAY) {
    const url = `https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&startTime=${from}&limit=${KLINES_LIMIT}`;
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(
        `Binance klines request failed with status ${response.status}`,
      );
    }
    const candles = (await response.json()) as unknown[][];
    for (const candle of candles) {
      const openTime = Number(candle[0]);
      const close = Number(candle[4]);
      if (!Number.isFinite(openTime) || !(close > 0)) continue;
      const key = formatUtcDateKey(new Date(openTime));
      if (!wanted.has(key)) continue;
      result.set(key, close);
      if (key !== todayKey) closedDayCache.set(key, close);
    }
  }

  return result;
};
