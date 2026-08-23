import { knownTokenTotal, type UsageRecord } from "../../domain/usage";
import type { ProviderStatus } from "../../providers/provider";

export type UsagePeriod = "today" | "7d" | "30d" | "all";

export interface AggregateRow {
  label: string;
  totalTokens?: number;
  sessions: number;
  percent: number;
}

export interface DailyUsage {
  day: string;
  totalTokens?: number;
}

export interface AnalyticsSummary {
  period: UsagePeriod;
  totalTokens?: number;
  sessions: number;
  durationMs?: number;
  requests?: number;
  providerCount: number;
  providers: AggregateRow[];
  models: AggregateRow[];
  projects: AggregateRow[];
  daily: DailyUsage[];
  recent: UsageRecord[];
  statuses: ProviderStatus[];
}

function periodStart(period: UsagePeriod, now: Date): number | undefined {
  if (period === "all") return undefined;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "7d") start.setDate(start.getDate() - 6);
  if (period === "30d") start.setDate(start.getDate() - 29);
  return start.getTime();
}

function total(records: UsageRecord[]): number | undefined {
  const values = records.map((record) => knownTokenTotal(record.tokens));
  return values.every((value) => value !== undefined)
    ? values.reduce((sum, value) => sum + (value ?? 0), 0)
    : undefined;
}

function grouped(
  records: UsageRecord[],
  getLabel: (record: UsageRecord) => string | undefined,
): AggregateRow[] {
  const map = new Map<string, UsageRecord[]>();
  for (const record of records) {
    const label = getLabel(record) ?? "Unknown";
    map.set(label, [...(map.get(label) ?? []), record]);
  }
  const grandTotal = total(records) ?? 0;
  return [...map.entries()]
    .map(([label, group]) => {
      const groupTotal = total(group);
      return {
        label,
        totalTokens: groupTotal,
        sessions: group.length,
        percent: grandTotal > 0 && groupTotal !== undefined ? (groupTotal / grandTotal) * 100 : 0,
      };
    })
    .sort((a, b) => (b.totalTokens ?? 0) - (a.totalTokens ?? 0) || b.sessions - a.sessions);
}

export function summarize(
  records: UsageRecord[],
  statuses: ProviderStatus[],
  period: UsagePeriod,
  now = new Date(),
): AnalyticsSummary {
  const providerNames = new Map(statuses.map((status) => [status.id, status.displayName]));
  const start = periodStart(period, now);
  const filtered = records
    .filter((record) => {
      const time = new Date(record.timestamp).getTime();
      return Number.isFinite(time) && (start === undefined || time >= start);
    })
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const totalDuration = filtered.map((record) => record.durationMs);
  const requestCounts = filtered.map((record) => record.requestCount);
  const dailyMap = new Map<string, UsageRecord[]>();
  for (const record of filtered) {
    const day = record.timestamp.slice(0, 10);
    dailyMap.set(day, [...(dailyMap.get(day) ?? []), record]);
  }
  const daily = [...dailyMap.entries()]
    .map(([day, group]) => ({ day, totalTokens: total(group) }))
    .sort((a, b) => a.day.localeCompare(b.day));
  return {
    period,
    totalTokens: total(filtered),
    sessions: filtered.length,
    durationMs: totalDuration.every((value) => value !== undefined)
      ? totalDuration.reduce((sum, value) => sum + (value ?? 0), 0)
      : undefined,
    requests: requestCounts.every((value) => value !== undefined)
      ? requestCounts.reduce((sum, value) => sum + (value ?? 0), 0)
      : undefined,
    providerCount: new Set(filtered.map((record) => record.provider)).size,
    providers: grouped(filtered, (record) => providerNames.get(record.provider) ?? record.provider),
    models: grouped(filtered, (record) => record.model),
    projects: grouped(filtered, (record) => record.project),
    daily,
    recent: filtered.slice(0, 12),
    statuses,
  };
}

export { periodStart };
