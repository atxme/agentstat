import type { AnalyticsSummary, DailyUsage } from "../../services/analytics/analytics";
import type { ChartMetricId } from "./types";

/**
 * Optional analytics fields the dashboard is ready to render.
 *
 * `AnalyticsSummary` does not expose them yet. Rather than inventing values, the
 * dashboard reads them defensively: as soon as the analytics layer publishes a
 * field, the matching control and tile light up with no renderer change. Until
 * then every accessor returns `undefined` and the UI shows "unavailable".
 */

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function numberAt(source: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = source?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function firstRecord(
  source: Record<string, unknown>,
  keys: string[],
): Record<string, unknown> | undefined {
  for (const key of keys) {
    const candidate = record(source[key]);
    if (candidate) return candidate;
  }
  return undefined;
}

export interface TokenBreakdown {
  input?: number;
  output?: number;
  cached?: number;
  reasoning?: number;
}

/**
 * Aggregated input/output/cached/reasoning totals.
 *
 * Analytics publishes a token *total* per group but not the inclusive
 * breakdown, so this stays unavailable until it does.
 */
export function readTokenBreakdown(summary: AnalyticsSummary): TokenBreakdown | undefined {
  const source = firstRecord(summary as unknown as Record<string, unknown>, [
    "tokens",
    "tokenTotals",
    "tokenBreakdown",
  ]);
  if (!source) return undefined;
  const breakdown: TokenBreakdown = {
    input: numberAt(source, "inputTokens") ?? numberAt(source, "input"),
    output: numberAt(source, "outputTokens") ?? numberAt(source, "output"),
    cached: numberAt(source, "cachedTokens") ?? numberAt(source, "cached"),
    reasoning: numberAt(source, "reasoningTokens") ?? numberAt(source, "reasoning"),
  };
  return Object.values(breakdown).some((value) => value !== undefined) ? breakdown : undefined;
}

export interface PreviousPeriodTotals {
  totalTokens?: number;
  sessions?: number;
  requests?: number;
  durationMs?: number;
}

/** Previous-period totals used for the delta chips. */
export function readPreviousPeriod(summary: AnalyticsSummary): PreviousPeriodTotals | undefined {
  const source = firstRecord(summary as unknown as Record<string, unknown>, [
    "previous",
    "previousPeriod",
    "comparison",
  ]);
  if (!source) return undefined;
  const totals: PreviousPeriodTotals = {
    totalTokens: numberAt(source, "totalTokens"),
    sessions: numberAt(source, "sessions"),
    requests: numberAt(source, "requests"),
    durationMs: numberAt(source, "durationMs"),
  };
  return Object.values(totals).some((value) => value !== undefined) ? totals : undefined;
}

export interface DailyMetric {
  value?: number;
  /** The value is a lower bound because some segments reported no total. */
  partial: boolean;
}

/**
 * Reads one metric from a daily bucket.
 *
 * Tokens and sessions are first-class fields of `DailyUsage`. Requests and
 * duration are not published per day; they resolve to `undefined`, which the
 * chart renders as an unselectable option rather than a fabricated series.
 */
export function readDailyMetric(day: DailyUsage, metric: ChartMetricId): DailyMetric {
  if (metric === "sessions") return { value: day.sessions, partial: false };
  if (metric === "tokens") {
    if (day.totalTokens !== undefined) return { value: day.totalTokens, partial: false };
    if (day.knownTotalTokens !== undefined) return { value: day.knownTotalTokens, partial: true };
    return { partial: false };
  }
  const source = day as unknown as Record<string, unknown>;
  const keys = metric === "requests" ? ["requests", "requestCount"] : ["durationMs", "duration"];
  for (const key of keys) {
    const value = numberAt(source, key);
    if (value !== undefined) return { value, partial: false };
  }
  return { partial: false };
}

/** True when the metric can be plotted for at least one day in the range. */
export function dailyMetricAvailable(summary: AnalyticsSummary, metric: ChartMetricId): boolean {
  if (metric === "tokens" || metric === "sessions") return true;
  return summary.daily.some((day) => readDailyMetric(day, metric).value !== undefined);
}

/** Per-day input/output/cached/reasoning series, for stacked charts. */
export function tokenSeriesAvailable(summary: AnalyticsSummary): boolean {
  return summary.daily.some((day) => {
    const source = record(day) ?? {};
    return firstRecord(source, ["tokens", "tokenTotals", "tokenBreakdown"]) !== undefined;
  });
}
