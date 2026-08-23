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

/** Aggregated input/output/cached/reasoning totals, when analytics reports them. */
export function readTokenBreakdown(summary: AnalyticsSummary): TokenBreakdown | undefined {
  const source = firstRecord(summary as unknown as Record<string, unknown>, [
    "tokens",
    "tokenTotals",
    "tokenBreakdown",
  ]);
  if (!source) return undefined;
  const breakdown: TokenBreakdown = {
    input: numberAt(source, "input"),
    output: numberAt(source, "output"),
    cached: numberAt(source, "cached"),
    reasoning: numberAt(source, "reasoning"),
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

const DAILY_METRIC_KEYS: Record<ChartMetricId, string[]> = {
  tokens: ["totalTokens"],
  sessions: ["sessions", "sessionCount"],
  requests: ["requests", "requestCount"],
  duration: ["durationMs", "duration"],
};

/** Reads one metric from a daily bucket; `undefined` means "not reported". */
export function readDailyMetric(day: DailyUsage, metric: ChartMetricId): number | undefined {
  const source = day as unknown as Record<string, unknown>;
  for (const key of DAILY_METRIC_KEYS[metric]) {
    const value = numberAt(source, key);
    if (value !== undefined) return value;
  }
  return undefined;
}

/** True when at least one bucket reports the metric, so the option is selectable. */
export function dailyMetricAvailable(summary: AnalyticsSummary, metric: ChartMetricId): boolean {
  if (metric === "tokens") return true;
  return summary.daily.some((day) => readDailyMetric(day, metric) !== undefined);
}

/** Per-day input/output/cached/reasoning series, for stacked charts. */
export function tokenSeriesAvailable(summary: AnalyticsSummary): boolean {
  return summary.daily.some((day) => {
    const source = record(day) ?? {};
    return firstRecord(source, ["tokens", "tokenTotals", "tokenBreakdown"]) !== undefined;
  });
}
