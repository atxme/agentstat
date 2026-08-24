import {
  deduplicateUsageRecords,
  type DataCompleteness,
  type UsageRecord,
  type UsageSegment,
} from "../../domain/usage";
import type { ProviderStatus } from "../../providers/provider";

export type UsagePeriod = "today" | "7d" | "30d" | "all";

interface TokenAggregate {
  /** Exact total, present only when every contributing segment has a known total. */
  totalTokens?: number;
  /** Sum of known segment totals; a lower bound when completeness is partial. */
  knownTotalTokens?: number;
  tokenCompleteness: DataCompleteness;
}

export interface AggregateRow extends TokenAggregate {
  label: string;
  sessions: number;
  percent?: number;
}

export interface DailyUsage extends TokenAggregate {
  day: string;
  sessions: number;
}

export interface AnalyticsSummary extends TokenAggregate {
  period: UsagePeriod;
  sessions: number;
  durationMs?: number;
  durationCompleteness: DataCompleteness;
  requests: number;
  providerCount: number;
  providers: AggregateRow[];
  models: AggregateRow[];
  projects: AggregateRow[];
  sessionUsage: AggregateRow[];
  daily: DailyUsage[];
  recent: UsageRecord[];
  statuses: ProviderStatus[];
}

interface SegmentContext {
  record: UsageRecord;
  segment: UsageSegment;
}

function periodStart(period: UsagePeriod, now: Date): number | undefined {
  if (period === "all") return undefined;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "7d") start.setDate(start.getDate() - 6);
  if (period === "30d") start.setDate(start.getDate() - 29);
  return start.getTime();
}

function localDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function tokenAggregate(contexts: SegmentContext[]): TokenAggregate {
  if (contexts.length === 0) {
    return { totalTokens: 0, knownTotalTokens: 0, tokenCompleteness: "complete" };
  }
  const totals = contexts
    .map(({ segment }) => segment.tokens.totalTokens)
    .filter((value): value is number => value !== undefined);
  const knownTotalTokens = totals.length
    ? totals.reduce((sum, value) => sum + value, 0)
    : undefined;
  const allTotalsKnown = totals.length === contexts.length;
  const allBreakdownsComplete = contexts.every(
    ({ segment }) => segment.tokens.completeness === "complete",
  );
  return {
    totalTokens: allTotalsKnown ? knownTotalTokens : undefined,
    knownTotalTokens,
    tokenCompleteness:
      allTotalsKnown && allBreakdownsComplete
        ? "complete"
        : knownTotalTokens !== undefined ||
            contexts.some(({ segment }) =>
              [
                segment.tokens.inputTokens,
                segment.tokens.outputTokens,
                segment.tokens.cachedTokens,
                segment.tokens.reasoningTokens,
              ].some((value) => value !== undefined),
            )
          ? "partial"
          : "unavailable",
  };
}

function sessionKey(record: UsageRecord): string {
  return `${record.provider}\u0000${record.sessionId}`;
}

function grouped(
  contexts: SegmentContext[],
  getLabel: (context: SegmentContext) => string | undefined,
  grandTotal: number | undefined,
): AggregateRow[] {
  const map = new Map<string, SegmentContext[]>();
  for (const context of contexts) {
    const label = getLabel(context) ?? "Unknown";
    const group = map.get(label);
    if (group) group.push(context);
    else map.set(label, [context]);
  }
  return [...map.entries()]
    .map(([label, group]) => {
      const aggregate = tokenAggregate(group);
      return {
        label,
        ...aggregate,
        sessions: new Set(group.map(({ record }) => sessionKey(record))).size,
        percent:
          grandTotal !== undefined && grandTotal > 0 && aggregate.totalTokens !== undefined
            ? (aggregate.totalTokens / grandTotal) * 100
            : undefined,
      };
    })
    .sort(
      (left, right) =>
        (right.knownTotalTokens ?? -1) - (left.knownTotalTokens ?? -1) ||
        right.sessions - left.sessions ||
        left.label.localeCompare(right.label),
    );
}

function dayRange(start: number | undefined, now: Date, contexts: SegmentContext[]): string[] {
  let cursor: Date;
  if (start !== undefined) {
    cursor = new Date(start);
  } else {
    const firstTimestamp = contexts
      .map(({ segment }) => new Date(segment.timestamp).getTime())
      .sort((left, right) => left - right)[0];
    if (firstTimestamp === undefined) return [];
    cursor = new Date(firstTimestamp);
    cursor.setHours(0, 0, 0, 0);
  }

  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const days: string[] = [];
  while (cursor.getTime() <= end.getTime()) {
    days.push(localDay(cursor));
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(0, 0, 0, 0);
  }
  return days;
}

function durationAggregate(
  records: UsageRecord[],
  selectedContexts: SegmentContext[],
): { durationMs?: number; durationCompleteness: DataCompleteness } {
  if (records.length === 0) return { durationMs: 0, durationCompleteness: "complete" };
  const selectedCounts = new Map<string, number>();
  for (const { record } of selectedContexts) {
    const key = sessionKey(record);
    selectedCounts.set(key, (selectedCounts.get(key) ?? 0) + 1);
  }
  const complete = records.every(
    (record) =>
      record.durationMs !== undefined &&
      selectedCounts.get(sessionKey(record)) === record.segments.length,
  );
  if (!complete) return { durationCompleteness: "partial" };
  return {
    durationMs: records.reduce((sum, record) => sum + (record.durationMs ?? 0), 0),
    durationCompleteness: "complete",
  };
}

export function summarize(
  records: UsageRecord[],
  statuses: ProviderStatus[],
  period: UsagePeriod,
  now = new Date(),
): AnalyticsSummary {
  const deduplicated = deduplicateUsageRecords(records);
  // Display names come from the registry so a newly registered provider is not
  // hard-coded here.
  const providerNames = new Map(statuses.map((status) => [status.id, status.displayName]));
  const start = periodStart(period, now);
  const end = now.getTime();
  const contexts = deduplicated.flatMap((record) =>
    record.segments.map((segment) => ({ record, segment })),
  );
  const filtered = contexts.filter(({ segment }) => {
    const time = new Date(segment.timestamp).getTime();
    return Number.isFinite(time) && time <= end && (start === undefined || time >= start);
  });
  const selectedSessionKeys = new Set(filtered.map(({ record }) => sessionKey(record)));
  const selectedRecords = deduplicated
    .filter((record) => selectedSessionKeys.has(sessionKey(record)))
    .sort((left, right) => right.endedAt.localeCompare(left.endedAt));
  const aggregate = tokenAggregate(filtered);
  const duration = durationAggregate(selectedRecords, filtered);
  const byDay = new Map<string, SegmentContext[]>();
  for (const context of filtered) {
    const day = localDay(new Date(context.segment.timestamp));
    const dayContexts = byDay.get(day);
    if (dayContexts) dayContexts.push(context);
    else byDay.set(day, [context]);
  }
  const daily = dayRange(start, now, filtered).map((day) => {
    const dayContexts = byDay.get(day) ?? [];
    return {
      day,
      ...tokenAggregate(dayContexts),
      sessions: new Set(dayContexts.map(({ record }) => sessionKey(record))).size,
    };
  });
  const providerLabel = ({ record }: SegmentContext): string =>
    providerNames.get(record.provider) ?? record.provider;

  return {
    period,
    ...aggregate,
    sessions: selectedRecords.length,
    ...duration,
    requests: filtered.length,
    providerCount: new Set(filtered.map(({ record }) => record.provider)).size,
    providers: grouped(filtered, providerLabel, aggregate.totalTokens),
    models: grouped(filtered, ({ segment }) => segment.model, aggregate.totalTokens),
    projects: grouped(filtered, ({ record }) => record.project, aggregate.totalTokens),
    sessionUsage: grouped(filtered, ({ record }) => record.sessionId, aggregate.totalTokens),
    daily,
    recent: selectedRecords.slice(0, 12),
    statuses,
  };
}

export { localDay, periodStart };
