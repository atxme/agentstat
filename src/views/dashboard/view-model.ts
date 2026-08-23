import { knownTokenTotal, type ProviderStatus, type UsageRecord } from "../../domain/usage";
import type { AggregateRow, AnalyticsSummary } from "../../services/analytics/analytics";
import {
  dailyMetricAvailable,
  readDailyMetric,
  readPreviousPeriod,
  readTokenBreakdown,
  tokenSeriesAvailable,
} from "./contracts";
import {
  formatCompact,
  formatDateTime,
  formatDay,
  formatDuration,
  formatExact,
  formatPercent,
  formatRelative,
  known,
  metricCount,
  metricDuration,
  metricExact,
  metricText,
  pluralize,
  truncate,
  unavailable,
  UNAVAILABLE,
} from "../shared/format";
import { isStale } from "../shared/freshness";
import { projectDisplayLabel, providerDisplayName } from "../shared/project-label";
import {
  providerGuidance,
  providerHeadline,
  providerStateKind,
  providerTone,
} from "../shared/provider-state";
import { UNKNOWN_GROUP, type DashboardData } from "./query";
import type {
  BreakdownGroup,
  BreakdownRow,
  ChartMetricId,
  ChartMetricOption,
  ChartPoint,
  ChartViewModel,
  DashboardCapabilities,
  DashboardQuery,
  DashboardStateKind,
  DashboardViewModel,
  DeltaDisplay,
  EmptyStateViewModel,
  FilterChip,
  FilterDimension,
  FreshnessViewModel,
  KpiBreakdownItem,
  KpiTile,
  MetricDisplay,
  Notice,
  PeriodId,
  PeriodOption,
  ProviderCard,
  SessionRow,
  SessionsViewModel,
  ViewAction,
} from "./types";

/** Days rendered at most, so an unbounded history cannot flood the chart. */
export const MAX_CHART_DAYS = 180;
/** Sessions handed to the webview; the client paginates within them. */
export const MAX_SESSION_ROWS = 300;
export const SESSION_PAGE_SIZE = 15;

const DAY_MS = 86_400_000;

const PERIOD_LABELS: Record<PeriodId, { short: string; long: string }> = {
  today: { short: "Today", long: "Today" },
  "7d": { short: "7 days", long: "Last 7 days" },
  "30d": { short: "30 days", long: "Last 30 days" },
  all: { short: "All", long: "All time" },
};

const METRIC_LABELS: Record<ChartMetricId, string> = {
  tokens: "Tokens",
  sessions: "Sessions",
  requests: "Requests",
  duration: "Duration",
};

export interface DashboardContext {
  data: DashboardData;
  query: DashboardQuery;
  statuses: ProviderStatus[];
  /** ISO timestamp of the last completed collection, when one has happened. */
  collectedAt?: string;
  /** A collection is currently running. */
  collecting: boolean;
  now?: Date;
}

const REFRESH: ViewAction = { id: "refresh", label: "Refresh", primary: true };
const SETTINGS: ViewAction = { id: "open-settings", label: "Open settings" };
const DIAGNOSTICS: ViewAction = { id: "open-diagnostics", label: "View diagnostics" };
const CLEAR_FILTERS: ViewAction = { id: "clear-filters", label: "Reset filters", primary: true };
const ALL_TIME: ViewAction = { id: "show-all-time", label: "Show all time" };

function toIsoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

function startOfUtcDay(date: Date): number {
  return Date.parse(`${toIsoDay(date.getTime())}T00:00:00.000Z`);
}

/**
 * Days covered by the chart axis.
 *
 * Analytics only reports days that carry records, so the axis is scaffolded here
 * to keep gaps visible instead of collapsing them. Reported days are merged in
 * as well: the analytics period filter and its daily buckets do not necessarily
 * use the same day boundary, and no reported bucket may be dropped.
 */
function chartDays(period: PeriodId, summary: AnalyticsSummary, now: Date): string[] {
  const today = startOfUtcDay(now);
  let scaffold = 1;
  if (period === "7d") scaffold = 7;
  else if (period === "30d") scaffold = 30;
  else if (period === "all") {
    const first = summary.daily[0]?.day;
    const firstTime = first ? Date.parse(`${first}T00:00:00.000Z`) : today;
    const span = Number.isFinite(firstTime) ? Math.round((today - firstTime) / DAY_MS) + 1 : 1;
    scaffold = Math.min(Math.max(span, 1), MAX_CHART_DAYS);
  }
  const days = new Set<string>();
  for (let offset = scaffold - 1; offset >= 0; offset -= 1)
    days.add(toIsoDay(today - offset * DAY_MS));
  for (const bucket of summary.daily) days.add(bucket.day);
  return [...days].sort().slice(-MAX_CHART_DAYS);
}

function formatMetricValue(metric: ChartMetricId, value: number): string {
  if (metric === "duration") return formatDuration(value);
  if (metric === "tokens") return formatCompact(value);
  return formatExact(value);
}

function buildChart(summary: AnalyticsSummary, query: DashboardQuery, now: Date): ChartViewModel {
  const available = (metric: ChartMetricId): boolean => dailyMetricAvailable(summary, metric);
  const metric: ChartMetricId = available(query.metric) ? query.metric : "tokens";
  const metrics: ChartMetricOption[] = (Object.keys(METRIC_LABELS) as ChartMetricId[]).map(
    (id) => ({
      id,
      label: METRIC_LABELS[id],
      available: available(id),
      selected: id === metric,
      unavailableReason: available(id)
        ? undefined
        : "Daily values for this metric are not reported by the current analytics build.",
    }),
  );

  const buckets = new Map(summary.daily.map((day) => [day.day, day]));
  const days = chartDays(query.period, summary, now);
  const step = Math.max(1, Math.ceil(days.length / 10));
  const points: ChartPoint[] = days.map((day, index) => {
    const bucket = buckets.get(day);
    const value = bucket ? readDailyMetric(bucket, metric) : 0;
    const active = bucket !== undefined;
    const isKnown = value !== undefined;
    const showLabel = index % step === 0 || index === days.length - 1;
    return {
      day,
      axisLabel: showLabel ? formatDay(day, "axis") : "",
      title: formatDay(day, "full"),
      value,
      known: isKnown,
      active,
      display: !active
        ? "No activity"
        : isKnown
          ? `${formatMetricValue(metric, value)} ${METRIC_LABELS[metric].toLowerCase()}`
          : `${METRIC_LABELS[metric]} unavailable`,
    };
  });

  const knownValues = points.filter((point) => point.known).map((point) => point.value ?? 0);
  const max = knownValues.length > 0 ? Math.max(...knownValues) : 0;
  const peak = points.reduce<ChartPoint | undefined>(
    (best, point) => (point.known && (point.value ?? 0) > (best?.value ?? -1) ? point : best),
    undefined,
  );
  const idleDays = points.filter((point) => !point.active).length;
  const unknownDays = points.filter((point) => point.active && !point.known).length;
  const rangeLabel =
    points.length > 1
      ? `${points[0]?.title ?? ""} to ${points[points.length - 1]?.title ?? ""}`
      : (points[0]?.title ?? "");
  const description = [
    `Daily ${METRIC_LABELS[metric].toLowerCase()} for ${rangeLabel}.`,
    peak && max > 0 ? `Peak ${formatMetricValue(metric, max)} on ${peak.title}.` : undefined,
    idleDays > 0 ? `${pluralize(idleDays, "day")} without activity.` : undefined,
    unknownDays > 0 ? `${pluralize(unknownDays, "day")} without a reported value.` : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    metric,
    metrics,
    points,
    maxDisplay: max > 0 ? formatMetricValue(metric, max) : UNAVAILABLE,
    midDisplay: max > 0 ? formatMetricValue(metric, max / 2) : "",
    description,
    hasKnownValues: knownValues.some((value) => value > 0),
    emptyMessage: "No daily activity was recorded in this period.",
  };
}

function delta(
  current: number | undefined,
  previous: number | undefined,
): DeltaDisplay | undefined {
  if (current === undefined || previous === undefined || previous === 0) return undefined;
  const change = ((current - previous) / previous) * 100;
  if (!Number.isFinite(change)) return undefined;
  const direction = Math.abs(change) < 0.5 ? "flat" : change > 0 ? "up" : "down";
  const text =
    direction === "flat" ? "0%" : `${change > 0 ? "+" : "−"}${formatPercent(Math.abs(change))}`;
  return { text, direction, title: `${text} versus the previous period` };
}

function tokenBreakdownItems(summary: AnalyticsSummary): KpiBreakdownItem[] {
  const breakdown = readTokenBreakdown(summary);
  return [
    { label: "Input", value: metricCount(breakdown?.input, "tokens") },
    { label: "Output", value: metricCount(breakdown?.output, "tokens") },
    { label: "Cached", value: metricCount(breakdown?.cached, "tokens") },
    { label: "Reasoning", value: metricCount(breakdown?.reasoning, "tokens") },
  ];
}

function buildKpis(
  summary: AnalyticsSummary,
  freshness: FreshnessViewModel,
  activeProviders: string[],
): KpiTile[] {
  const previous = readPreviousPeriod(summary);
  const hasTokenBreakdown = readTokenBreakdown(summary) !== undefined;
  return [
    {
      id: "tokens",
      label: "Total tokens",
      value: metricCount(summary.totalTokens, "tokens"),
      hint: summary.totalTokens === undefined ? "Some sessions report no token counts" : undefined,
      delta: delta(summary.totalTokens, previous?.totalTokens),
      breakdown: tokenBreakdownItems(summary),
      tone: hasTokenBreakdown ? undefined : "muted",
    },
    {
      id: "sessions",
      label: "Sessions",
      value: metricExact(summary.sessions, "sessions"),
      hint: "Session files parsed in this period",
      delta: delta(summary.sessions, previous?.sessions),
    },
    {
      id: "requests",
      label: "Requests",
      value: metricExact(summary.requests, "requests"),
      hint:
        summary.requests === undefined
          ? "Not reported by every provider"
          : "Model turns recorded by providers",
      delta: delta(summary.requests, previous?.requests),
    },
    {
      id: "span",
      label: "Session span",
      value: metricDuration(summary.durationMs),
      hint: "Sum of first-to-last event per session, not billed time",
      delta: delta(summary.durationMs, previous?.durationMs),
    },
    {
      id: "providers",
      label: "Active providers",
      value: metricExact(summary.providerCount, "providers"),
      hint: activeProviders.length > 0 ? activeProviders.join(", ") : "No provider produced data",
    },
    {
      id: "collected",
      label: "Last collection",
      value: freshness.collectedAt
        ? known(freshness.label, freshness.detail)
        : unavailable("No collection has completed yet"),
      hint: freshness.collectedAt ? freshness.detail : undefined,
      tone: freshness.stale ? "warning" : undefined,
    },
  ];
}

function breakdownLabel(dimension: FilterDimension, key: string): string {
  if (key === UNKNOWN_GROUP) return "Unknown";
  if (dimension === "project") return truncate(projectDisplayLabel(key) ?? key, 48);
  if (dimension === "model") return truncate(key, 48);
  return key;
}

function buildBreakdown(
  dimension: FilterDimension,
  title: string,
  rows: AggregateRow[],
  query: DashboardQuery,
  emptyMessage: string,
): BreakdownGroup {
  const selected = query.filters[dimension] ?? [];
  return {
    id: dimension,
    title,
    valueLabel: "Tokens",
    emptyMessage,
    rows: rows.map<BreakdownRow>((row) => ({
      key: row.label,
      label: breakdownLabel(dimension, row.label),
      value: metricCount(row.totalTokens, "tokens"),
      percent: Number.isFinite(row.percent) ? row.percent : undefined,
      percentDisplay: row.totalTokens === undefined ? UNAVAILABLE : formatPercent(row.percent),
      sessions: row.sessions,
      sessionsDisplay: pluralize(row.sessions, "session"),
      active: selected.includes(row.label),
      sortValue: row.totalTokens,
    })),
  };
}

function sessionRow(record: UsageRecord): SessionRow {
  const started = new Date(record.timestamp).getTime();
  const ended =
    Number.isFinite(started) && record.durationMs !== undefined
      ? new Date(started + record.durationMs).toISOString()
      : undefined;
  const project = projectDisplayLabel(record.project);
  return {
    id: record.sessionId,
    providerId: record.provider,
    provider: providerDisplayName(record.provider),
    project: project
      ? metricText(truncate(project, 40), project)
      : unavailable("Project unavailable"),
    models: record.model
      ? metricText(truncate(record.model, 36), record.model)
      : unavailable("Model unavailable"),
    startedAt: record.timestamp,
    started: formatDateTime(record.timestamp),
    ended: formatDateTime(ended),
    relative: "",
    duration: metricDuration(record.durationMs),
    requests: metricExact(record.requestCount, "requests"),
    tokens: metricCount(knownTokenTotal(record.tokens), "tokens"),
    details: [
      { label: "Input", value: metricExact(record.tokens.input, "tokens") },
      { label: "Output", value: metricExact(record.tokens.output, "tokens") },
      { label: "Cached", value: metricExact(record.tokens.cached, "tokens") },
      { label: "Reasoning", value: metricExact(record.tokens.reasoning, "tokens") },
    ],
    sortKeys: {
      started: Number.isFinite(started) ? started : undefined,
      provider: providerDisplayName(record.provider),
      duration: record.durationMs,
      requests: record.requestCount,
      tokens: knownTokenTotal(record.tokens),
    },
  };
}

function buildSessions(records: UsageRecord[], now: Date): SessionsViewModel {
  const rows = records.slice(0, MAX_SESSION_ROWS).map((record) => {
    const row = sessionRow(record);
    const started = record.timestamp ? new Date(record.timestamp).getTime() : Number.NaN;
    return {
      ...row,
      relative: Number.isFinite(started) ? formatRelative(started, now.getTime()) : UNAVAILABLE,
    };
  });
  return {
    rows,
    total: records.length,
    pageSize: SESSION_PAGE_SIZE,
    sortedBy: "started",
    emptyMessage: "No sessions matched the current period and filters.",
  };
}

function buildFreshness(
  collectedAt: string | undefined,
  collecting: boolean,
  now: Date,
): FreshnessViewModel {
  if (!collectedAt) {
    return {
      tone: collecting ? "info" : "muted",
      label: collecting ? "Collecting…" : "Never collected",
      detail: collecting
        ? "Reading local provider files"
        : "Agentstat has not read provider files yet",
      stale: false,
      collecting,
    };
  }
  const time = new Date(collectedAt).getTime();
  if (!Number.isFinite(time)) {
    return {
      tone: "muted",
      label: UNAVAILABLE,
      detail: "Collection time unavailable",
      stale: false,
      collecting,
    };
  }
  const stale = isStale(collectedAt, now);
  return {
    tone: collecting ? "info" : stale ? "warning" : "ok",
    label: collecting ? "Collecting…" : formatRelative(time, now.getTime()),
    detail: `Collected ${formatDateTime(collectedAt).text}`,
    collectedAt,
    stale,
    collecting,
  };
}

function buildProviderCards(statuses: ProviderStatus[]): ProviderCard[] {
  return statuses.map((status) => {
    const kind = providerStateKind(status);
    const guidance = providerGuidance(kind, status.displayName);
    const actions: ViewAction[] = [];
    if (kind === "not-detected" || kind === "detected-no-data" || kind === "no-records") {
      actions.push(SETTINGS);
    }
    if (kind === "error" || kind === "permission-denied" || kind === "unsupported-format") {
      actions.push(DIAGNOSTICS, SETTINGS);
    }
    return {
      id: status.provider,
      name: status.displayName,
      kind,
      tone: providerTone(kind),
      headline: providerHeadline(kind),
      detail: guidance ? `${status.message}. ${guidance}` : status.message,
      sessions:
        kind === "not-detected"
          ? unavailable("No data source")
          : metricExact(status.recordCount, "sessions"),
      actions,
    };
  });
}

function resolveState(
  context: DashboardContext,
  cards: ProviderCard[],
  summary: AnalyticsSummary,
): DashboardStateKind {
  const { data, collecting, collectedAt } = context;
  if (collecting && !collectedAt && data.totalRecords === 0) return "loading";
  if (cards.length === 0) return "welcome";
  if (cards.every((card) => card.kind === "error" || card.kind === "permission-denied"))
    return "error";
  if (data.totalRecords === 0) {
    return cards.every((card) => card.kind === "not-detected") ? "no-providers" : "no-data";
  }
  if (summary.sessions === 0) return "empty-selection";
  return "ready";
}

function buildEmptyState(
  state: DashboardStateKind,
  context: DashboardContext,
  cards: ProviderCard[],
): EmptyStateViewModel | undefined {
  const hasFilters = Object.values(context.query.filters).some(
    (values) => (values ?? []).length > 0,
  );
  switch (state) {
    case "loading":
      return {
        kind: state,
        icon: "clock",
        title: "Reading local provider data",
        description:
          "Agentstat is parsing session files on this machine. Nothing leaves your computer.",
        actions: [],
      };
    case "welcome":
      return {
        kind: state,
        icon: "sparkle",
        title: "Welcome to Agentstat",
        description:
          "Agentstat reads Codex and Claude Code session files already on this machine and turns them into local usage analytics. Run a collection to get started.",
        actions: [REFRESH, SETTINGS],
      };
    case "no-providers":
      return {
        kind: state,
        icon: "search",
        title: "No supported agent was detected",
        description:
          "Install Codex CLI or Claude Code, or point Agentstat at an existing data directory if you keep it in a custom location.",
        actions: [SETTINGS, REFRESH],
      };
    case "no-data":
      return {
        kind: state,
        icon: "database",
        title: "No usage data yet",
        description:
          cards
            .filter((card) => card.kind !== "ok")
            .map((card) => `${card.name}: ${card.detail}`)
            .join(" ") || "Providers were detected but no readable session files were found.",
        actions: [REFRESH, SETTINGS, DIAGNOSTICS],
      };
    case "empty-selection":
      return {
        kind: state,
        icon: "filter",
        title: hasFilters ? "No sessions match these filters" : "No activity in this period",
        description: hasFilters
          ? "Usage exists outside the current filters. Reset them or widen the period."
          : "Usage exists outside this period. Try a longer range.",
        actions: hasFilters ? [CLEAR_FILTERS, ALL_TIME] : [ALL_TIME, REFRESH],
      };
    case "error":
      return {
        kind: state,
        icon: "alert",
        title: "Provider data could not be read",
        description: cards.map((card) => `${card.name}: ${card.detail}`).join(" "),
        actions: [DIAGNOSTICS, SETTINGS, REFRESH],
      };
    default:
      return undefined;
  }
}

function buildNotices(
  state: DashboardStateKind,
  freshness: FreshnessViewModel,
  cards: ProviderCard[],
  summary: AnalyticsSummary,
): Notice[] {
  const notices: Notice[] = [];
  if (state !== "ready") return notices;
  if (freshness.stale && !freshness.collecting) {
    notices.push({
      id: "stale",
      tone: "warning",
      title: `Data collected ${freshness.label}`,
      detail: "Provider files may have changed since the last collection.",
      actions: [REFRESH],
    });
  }
  const degraded = cards.filter((card) => card.kind !== "ok" && card.kind !== "not-detected");
  if (degraded.length > 0) {
    notices.push({
      id: "partial-providers",
      tone: degraded.some((card) => card.tone === "error") ? "error" : "warning",
      title: `Partial data from ${degraded.map((card) => card.name).join(" and ")}`,
      detail: degraded.map((card) => card.detail).join(" "),
      actions: [DIAGNOSTICS, SETTINGS],
    });
  }
  if (summary.sessions > 0 && summary.totalTokens === undefined) {
    notices.push({
      id: "unknown-tokens",
      tone: "info",
      title: "Token totals are incomplete",
      detail:
        "At least one session in this period does not report token counts, so totals are shown as unavailable instead of zero.",
      actions: [DIAGNOSTICS],
    });
  }
  return notices;
}

function buildFilterChips(query: DashboardQuery): FilterChip[] {
  const titles: Record<FilterDimension, string> = {
    provider: "Provider",
    model: "Model",
    project: "Project",
  };
  const chips: FilterChip[] = [];
  for (const dimension of ["provider", "model", "project"] as FilterDimension[]) {
    for (const value of query.filters[dimension] ?? []) {
      chips.push({
        dimension,
        value,
        label: breakdownLabel(dimension, value),
        title: `${titles[dimension]}: ${breakdownLabel(dimension, value)}`,
      });
    }
  }
  return chips;
}

function buildCapabilities(summary: AnalyticsSummary): DashboardCapabilities {
  return {
    comparison: readPreviousPeriod(summary) !== undefined,
    customRange: false,
    periodNavigation: false,
    metricSeries: (["sessions", "requests", "duration"] as ChartMetricId[]).some((metric) =>
      dailyMetricAvailable(summary, metric),
    ),
    tokenSeries: tokenSeriesAvailable(summary),
  };
}

/** Builds the complete, render-ready dashboard model. Pure and side-effect free. */
export function buildDashboardViewModel(context: DashboardContext): DashboardViewModel {
  const now = context.now ?? new Date();
  const summary = context.data.summary;
  const cards = buildProviderCards(context.statuses);
  const freshness = buildFreshness(context.collectedAt, context.collecting, now);
  const state = resolveState(context, cards, summary);
  const activeProviders = summary.providers.map((row) => row.label);
  return {
    brand: { name: "Agentstat", tagline: "Local usage analytics for coding agents" },
    state,
    emptyState: buildEmptyState(state, context, cards),
    freshness,
    periodLabel: PERIOD_LABELS[context.query.period].long,
    periods: (Object.keys(PERIOD_LABELS) as PeriodId[]).map<PeriodOption>((id) => ({
      id,
      label: PERIOD_LABELS[id].short,
      title: PERIOD_LABELS[id].long,
      selected: id === context.query.period,
    })),
    kpis: buildKpis(summary, freshness, activeProviders),
    chart: buildChart(summary, context.query, now),
    breakdowns: [
      buildBreakdown(
        "provider",
        "Providers",
        context.data.facets.provider,
        context.query,
        "No provider reported usage.",
      ),
      buildBreakdown(
        "model",
        "Models",
        context.data.facets.model,
        context.query,
        "No model information is available.",
      ),
      buildBreakdown(
        "project",
        "Projects",
        context.data.facets.project,
        context.query,
        "No project information is available.",
      ),
    ],
    filters: buildFilterChips(context.query),
    sessions: buildSessions(context.data.sessions, now),
    providers: cards,
    notices: buildNotices(state, freshness, cards, summary),
    capabilities: buildCapabilities(summary),
  };
}

export type { MetricDisplay };
