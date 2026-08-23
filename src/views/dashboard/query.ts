import type { ProviderStatus, UsageRecord } from "../../domain/usage";
import {
  periodStart,
  summarize,
  type AnalyticsSummary,
  type UsagePeriod,
} from "../../services/analytics/analytics";
import { providerDisplayName } from "../shared/project-label";
import type { DashboardQuery, FilterDimension } from "./types";
import type { AggregateRow } from "../../services/analytics/analytics";

/** Label analytics uses when a record does not carry the grouping field. */
export const UNKNOWN_GROUP = "Unknown";

function groupValue(record: UsageRecord, dimension: FilterDimension): string {
  if (dimension === "model") return record.model ?? UNKNOWN_GROUP;
  if (dimension === "project") return record.project ?? UNKNOWN_GROUP;
  return providerDisplayName(record.provider);
}

function matches(record: UsageRecord, dimension: FilterDimension, value: string): boolean {
  // Providers can be filtered by their raw id or by the label analytics groups on.
  if (dimension === "provider" && record.provider === value) return true;
  return groupValue(record, dimension) === value;
}

const DIMENSIONS: FilterDimension[] = ["provider", "model", "project"];

/** Selects records matching the active filters. Values inside a dimension are OR-ed. */
export function selectRecords(records: UsageRecord[], query: DashboardQuery): UsageRecord[] {
  const active = DIMENSIONS.map((dimension) => ({
    dimension,
    values: query.filters[dimension] ?? [],
  })).filter((entry) => entry.values.length > 0);
  if (active.length === 0) return records;
  return records.filter((record) =>
    active.every((entry) => entry.values.some((value) => matches(record, entry.dimension, value))),
  );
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

export interface DashboardData {
  /** Aggregates for the current period and filters, produced by analytics. */
  summary: AnalyticsSummary;
  /** Sessions in the current period and filters, newest first. */
  sessions: UsageRecord[];
  /** Records available before any filter, used to tell "no data" from "no match". */
  totalRecords: number;
  /** Records matching the filters across all time, used for the same distinction. */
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
  const selected = selectRecords(records, query);
  const start = periodStart(query.period as UsagePeriod, now);
  const sessions = selected
    .filter((record) => {
      const time = new Date(record.timestamp).getTime();
      return Number.isFinite(time) && (start === undefined || time >= start);
    })
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const facets = DIMENSIONS.reduce((accumulator, dimension) => {
    const scoped = selectRecords(records, withoutDimension(query, dimension));
    const summary = summarize(scoped, statuses, query.period as UsagePeriod, now);
    accumulator[dimension] = rowsFor(summary, dimension);
    return accumulator;
  }, {} as FacetRows);
  return {
    summary: summarize(selected, statuses, query.period as UsagePeriod, now),
    sessions,
    totalRecords: records.length,
    filteredRecords: selected.length,
    facets,
  };
}
