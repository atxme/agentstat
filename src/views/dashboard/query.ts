import type { UsageRecord, UsageSegment } from "../../domain/usage";
import type { ProviderStatus } from "../../providers/provider";
import {
  periodStart,
  summarize,
  type AggregateRow,
  type AnalyticsSummary,
  type UsagePeriod,
} from "../../services/analytics/analytics";
import { providerDisplayName } from "../shared/project-label";
import type { DashboardQuery, FilterDimension } from "./types";

/** Label analytics uses when a segment does not carry the grouping field. */
export const UNKNOWN_GROUP = "Unknown";

const DIMENSIONS: FilterDimension[] = ["provider", "model", "project"];

function segmentModel(segment: UsageSegment): string {
  return segment.model ?? UNKNOWN_GROUP;
}

/**
 * Resolves the label analytics groups a provider under. Display names come from
 * the provider registry through the statuses, so a provider Agentstat does not
 * know about still filters correctly; the built-in names are only a fallback.
 */
export function providerLabelMap(statuses: ProviderStatus[]): ReadonlyMap<string, string> {
  return new Map(statuses.map((status) => [status.id, status.displayName]));
}

function providerLabelOf(record: UsageRecord, labels?: ReadonlyMap<string, string>): string {
  return labels?.get(record.provider) ?? providerDisplayName(record.provider);
}

function matchesRecord(
  record: UsageRecord,
  dimension: FilterDimension,
  value: string,
  labels?: ReadonlyMap<string, string>,
): boolean {
  if (dimension === "provider") {
    // Providers can be filtered by their raw id or by the label analytics groups on.
    return record.provider === value || providerLabelOf(record, labels) === value;
  }
  if (dimension === "project") return (record.project ?? UNKNOWN_GROUP) === value;
  // A session matches a model filter when any of its segments used that model.
  return record.segments.some((segment) => segmentModel(segment) === value);
}

/**
 * Restricts a session to the segments matching the model filter.
 *
 * A session can span several models, so filtering by model must narrow the
 * session rather than adopt it whole. The session duration is dropped when
 * segments are removed: the wall-clock span covers work by every model, and
 * attributing all of it to one would overstate it. Analytics then reports the
 * duration as partial instead of inventing a share.
 */
function pruneToModels(record: UsageRecord, values: string[]): UsageRecord {
  const segments = record.segments.filter((segment) => values.includes(segmentModel(segment)));
  if (segments.length === record.segments.length) return record;
  const pruned: UsageRecord = { ...record, segments, requestCount: segments.length };
  delete pruned.durationMs;
  return pruned;
}

/** Selects sessions matching the active filters. Values inside a dimension are OR-ed. */
export function selectRecords(
  records: UsageRecord[],
  query: DashboardQuery,
  labels?: ReadonlyMap<string, string>,
): UsageRecord[] {
  const active = DIMENSIONS.map((dimension) => ({
    dimension,
    values: query.filters[dimension] ?? [],
  })).filter((entry) => entry.values.length > 0);
  if (active.length === 0) return records;

  const models = query.filters.model ?? [];
  return records
    .filter((record) =>
      active.every((entry) =>
        entry.values.some((value) => matchesRecord(record, entry.dimension, value, labels)),
      ),
    )
    .map((record) => (models.length > 0 ? pruneToModels(record, models) : record));
}

export type FacetRows = Record<FilterDimension, AggregateRow[]>;

function withoutDimension(query: DashboardQuery, dimension: FilterDimension): DashboardQuery {
  const filters = { ...query.filters };
  delete filters[dimension];
  return { ...query, filters };
}

function rowsFor(summary: AnalyticsSummary, dimension: FilterDimension): AggregateRow[] {
  if (dimension === "provider") return summary.providers;
  if (dimension === "model") return summary.models;
  return summary.projects;
}

/** A segment together with the session it belongs to. */
export interface SegmentContext {
  record: UsageRecord;
  segment: UsageSegment;
}

export interface DashboardData {
  /** Aggregates for the current period and filters, produced by analytics. */
  summary: AnalyticsSummary;
  /** Sessions with activity in the current period, most recently ended first. */
  sessions: UsageRecord[];
  /**
   * Segments inside the period and filters, paired with their session. This is
   * the unit cost estimation and per-group pricing work on.
   */
  contexts: SegmentContext[];
  /** Period-scoped token totals per session id, as computed by analytics. */
  sessionUsage: Map<string, AggregateRow>;
  /** Sessions available before any filter, used to tell "no data" from "no match". */
  totalRecords: number;
  filteredRecords: number;
  /**
   * Breakdown rows computed while ignoring the filter of their own dimension, so
   * an active filter never hides the options next to it.
   */
  facets: FacetRows;
}

/**
 * Applies the dashboard selection and delegates every aggregation to analytics.
 * Filtering is selection, not analysis: no metric is computed here.
 */
export function buildDashboardData(
  records: UsageRecord[],
  statuses: ProviderStatus[],
  query: DashboardQuery,
  now = new Date(),
): DashboardData {
  const labels = providerLabelMap(statuses);
  const selected = selectRecords(records, query, labels);
  const period = query.period as UsagePeriod;
  const start = periodStart(period, now);
  const end = now.getTime();
  // Mirrors the analytics selection rule: a segment counts when it falls inside
  // the period, and a session counts when any of its segments does.
  const inPeriod = (segment: UsageSegment): boolean => {
    const time = new Date(segment.timestamp).getTime();
    return Number.isFinite(time) && time <= end && (start === undefined || time >= start);
  };

  const summary = summarize(selected, statuses, period, now);
  const sessions = selected
    .filter((record) => record.segments.some(inPeriod))
    .sort((left, right) => right.endedAt.localeCompare(left.endedAt));

  const facets = DIMENSIONS.reduce((accumulator, dimension) => {
    const scoped = selectRecords(records, withoutDimension(query, dimension), labels);
    accumulator[dimension] = rowsFor(summarize(scoped, statuses, period, now), dimension);
    return accumulator;
  }, {} as FacetRows);

  return {
    summary,
    sessions,
    contexts: sessions.flatMap((record) =>
      record.segments.filter(inPeriod).map((segment) => ({ record, segment })),
    ),
    sessionUsage: new Map(summary.sessionUsage.map((row) => [row.label, row])),
    totalRecords: records.length,
    filteredRecords: selected.length,
    facets,
  };
}
