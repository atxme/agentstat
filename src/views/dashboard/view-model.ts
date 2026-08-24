import type { UsageRecord } from "../../domain/usage";
import type { ProviderStatus } from "../../providers/provider";
import { PRICING_SOURCES } from "../../domain/pricing";
import type { AggregateRow, AnalyticsSummary } from "../../services/analytics/analytics";
import {
  estimateCost,
  estimateCostByKey,
  type CostEstimate,
  type CostOptions,
} from "../../services/analytics/cost";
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
import { costMetric, tokenMetric } from "../shared/token-metric";
import { modelDisplayName } from "../../domain/pricing";
import { projectDisplayLabel, providerDisplayName } from "../shared/project-label";
import {
  describeDiagnostics,
  providerGuidance,
  providerHeadline,
  providerStateKind,
  providerTone,
  unsupportedMetrics,
} from "../shared/provider-state";
import { providerLabelMap, UNKNOWN_GROUP, type DashboardData, type SegmentContext } from "./query";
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
  PricingViewModel,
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

export interface PricingSettings {
  enabled: boolean;
  overrides?: CostOptions["overrides"];
}

export interface DashboardContext {
  data: DashboardData;
  query: DashboardQuery;
  statuses: ProviderStatus[];
  pricing: PricingSettings;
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

function formatMetricValue(metric: ChartMetricId, value: number): string {
  if (metric === "duration") return formatDuration(value);
  if (metric === "tokens") return formatCompact(value);
  return formatExact(value);
}

/**
 * Builds the activity chart from the day range analytics publishes.
 *
 * Analytics already emits one bucket per local calendar day, including days with
 * no activity, so the axis is consumed as-is. The chart only trims a very long
 * history and thins the labels.
 */
function buildChart(summary: AnalyticsSummary, query: DashboardQuery): ChartViewModel {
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

  const days = summary.daily.slice(-MAX_CHART_DAYS);
  const step = Math.max(1, Math.ceil(days.length / 10));
  const unit = METRIC_LABELS[metric].toLowerCase();
  const points: ChartPoint[] = days.map((day, index) => {
    const reading = readDailyMetric(day, metric);
    const active = day.sessions > 0;
    const isKnown = reading.value !== undefined;
    return {
      day: day.day,
      axisLabel: index % step === 0 || index === days.length - 1 ? formatDay(day.day, "axis") : "",
      title: formatDay(day.day, "full"),
      value: reading.value,
      known: isKnown,
      partial: reading.partial,
      active,
      display: !active
        ? "No activity"
        : isKnown
          ? `${reading.partial ? "at least " : ""}${formatMetricValue(metric, reading.value ?? 0)} ${unit}`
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
      : (points[0]?.title ?? "no recorded days");
  const description = [
    `Daily ${unit} for ${rangeLabel}.`,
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

function durationMetric(summary: AnalyticsSummary): { value: MetricDisplay; hint: string } {
  if (summary.durationCompleteness === "complete") {
    return {
      value: metricDuration(summary.durationMs),
      hint: "Sum of first-to-last event per session, not billed time",
    };
  }
  return {
    value: unavailable(
      summary.durationCompleteness === "partial"
        ? "Partial — some sessions in this selection have no complete span"
        : "No session reported a duration",
    ),
    hint:
      summary.durationCompleteness === "partial"
        ? "Partial — a session is only counted when its whole span falls in the selection"
        : "Not reported for this selection",
  };
}

function buildKpis(
  summary: AnalyticsSummary,
  freshness: FreshnessViewModel,
  activeProviders: string[],
  cost: CostEstimate,
  pricing: PricingSettings,
): KpiTile[] {
  const previous = readPreviousPeriod(summary);
  const hasTokenBreakdown = readTokenBreakdown(summary) !== undefined;
  const span = durationMetric(summary);
  const tiles: KpiTile[] = [
    {
      id: "tokens",
      label: "Total tokens",
      value: tokenMetric(summary),
      hint:
        summary.tokenCompleteness === "complete"
          ? undefined
          : "Some requests report no token total",
      delta: delta(summary.totalTokens, previous?.totalTokens),
      breakdown: tokenBreakdownItems(summary),
      tone: hasTokenBreakdown ? undefined : "muted",
    },
    {
      id: "sessions",
      label: "Sessions",
      value: metricExact(summary.sessions, "sessions"),
      hint: "Sessions with activity in this period",
      delta: delta(summary.sessions, previous?.sessions),
    },
    {
      id: "requests",
      label: "Requests",
      value: metricExact(summary.requests, "requests"),
      hint: "Model turns recorded across those sessions",
      delta: delta(summary.requests, previous?.requests),
    },
    {
      id: "span",
      label: "Session span",
      value: span.value,
      hint: span.hint,
      tone: summary.durationCompleteness === "complete" ? undefined : "muted",
      delta: delta(summary.durationMs, previous?.durationMs),
    },
  ];

  if (pricing.enabled) {
    tiles.push({
      id: "cost",
      label: "Est. cost",
      value: costMetric(cost),
      hint: "List API prices — subscription plans are not billed per token",
      tone: cost.precision === "complete" ? undefined : "muted",
    });
  }

  tiles.push(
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
  );
  return tiles;
}

function breakdownLabel(dimension: FilterDimension, key: string): string {
  if (key === UNKNOWN_GROUP) return "Unknown";
  if (dimension === "project") return truncate(projectDisplayLabel(key) ?? key, 48);
  if (dimension === "model") return truncate(modelDisplayName(key) ?? key, 48);
  return key;
}

function buildBreakdown(
  dimension: FilterDimension,
  title: string,
  rows: AggregateRow[],
  query: DashboardQuery,
  costs: Map<string, CostEstimate>,
  pricing: PricingSettings,
  emptyMessage: string,
): BreakdownGroup {
  const selected = query.filters[dimension] ?? [];
  return {
    id: dimension,
    title,
    valueLabel: "Tokens",
    emptyMessage,
    rows: rows.map<BreakdownRow>((row) => {
      const cost = costs.get(row.label);
      return {
        key: row.label,
        label: breakdownLabel(dimension, row.label),
        value: tokenMetric(row),
        percent: row.percent,
        percentDisplay: row.percent === undefined ? UNAVAILABLE : formatPercent(row.percent),
        sessions: row.sessions,
        sessionsDisplay: pluralize(row.sessions, "session"),
        active: selected.includes(row.label),
        cost: pricing.enabled && cost ? costMetric(cost) : undefined,
        sortValue: row.totalTokens ?? row.knownTotalTokens,
      };
    }),
  };
}

/** Distinct models observed in a session, named from the pricing catalogue. */
function sessionModels(record: UsageRecord): string[] {
  const models = new Set<string>();
  for (const segment of record.segments) {
    if (segment.model) models.add(modelDisplayName(segment.model) ?? segment.model);
  }
  return [...models].sort();
}

function sessionRow(
  record: UsageRecord,
  usage: AggregateRow | undefined,
  cost: CostEstimate | undefined,
  pricing: PricingSettings,
  providerLabel: (record: UsageRecord) => string,
): SessionRow {
  const project = projectDisplayLabel(record.project);
  const models = sessionModels(record);
  const modelsMetric =
    models.length === 0
      ? unavailable("No segment in this session reported a model")
      : models.length === 1
        ? metricText(truncate(models[0] ?? "", 36), models[0])
        : known(`${models.length} models`, models.join(", "));
  const tokens = usage
    ? tokenMetric(usage)
    : unavailable("No token total was reported for this session in this period");
  return {
    id: record.sessionId,
    providerId: record.provider,
    provider: providerLabel(record),
    project: project
      ? metricText(truncate(project, 40), project)
      : unavailable("Project unavailable"),
    models: modelsMetric,
    modelList: models,
    startedAt: record.startedAt,
    started: formatDateTime(record.startedAt),
    ended: formatDateTime(record.endedAt),
    relative: "",
    duration: metricDuration(record.durationMs),
    requests: metricExact(record.requestCount, "requests"),
    tokens,
    cost: pricing.enabled && cost ? costMetric(cost) : undefined,
    details: [
      { label: "Input", value: metricExact(record.tokens.inputTokens, "tokens") },
      { label: "Output", value: metricExact(record.tokens.outputTokens, "tokens") },
      { label: "Cached (of input)", value: metricExact(record.tokens.cachedTokens, "tokens") },
      {
        label: "Reasoning (of output)",
        value: metricExact(record.tokens.reasoningTokens, "tokens"),
      },
    ],
    sortKeys: {
      started: Number.isFinite(new Date(record.startedAt).getTime())
        ? new Date(record.startedAt).getTime()
        : undefined,
      provider: providerLabel(record),
      duration: record.durationMs,
      requests: record.requestCount,
      tokens: usage?.totalTokens ?? usage?.knownTotalTokens,
      cost: cost?.amount,
    },
  };
}

function buildSessions(
  records: UsageRecord[],
  usage: Map<string, AggregateRow>,
  costs: Map<string, CostEstimate>,
  pricing: PricingSettings,
  providerLabel: (record: UsageRecord) => string,
  now: Date,
): SessionsViewModel {
  const rows = records.slice(0, MAX_SESSION_ROWS).map((record) => {
    const row = sessionRow(
      record,
      usage.get(record.sessionId),
      costs.get(record.sessionId),
      pricing,
      providerLabel,
    );
    const started = new Date(record.startedAt).getTime();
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

function buildProviderCards(statuses: ProviderStatus[], now: Date): ProviderCard[] {
  return statuses.map((status) => {
    const kind = providerStateKind(status);
    const guidance = providerGuidance(kind, status.displayName);
    const actions: ViewAction[] = [];
    if (kind === "not-detected" || kind === "detected-no-data" || kind === "no-records") {
      actions.push(SETTINGS);
    }
    if (kind === "disabled") actions.push(SETTINGS);
    if (
      kind === "error" ||
      kind === "permission-denied" ||
      kind === "unsupported-format" ||
      kind === "partial"
    ) {
      actions.push(DIAGNOSTICS, SETTINGS);
    }
    const success = status.lastSuccessAt ? new Date(status.lastSuccessAt).getTime() : Number.NaN;
    return {
      id: status.id,
      name: status.displayName,
      kind,
      tone: providerTone(kind),
      headline: providerHeadline(kind),
      detail: guidance ? `${status.message}. ${guidance}` : status.message,
      sessions:
        kind === "not-detected" || kind === "disabled"
          ? unavailable("No data source")
          : metricExact(status.recordCount, "sessions"),
      diagnostics: describeDiagnostics(status.diagnostics),
      unsupported: unsupportedMetrics(status.capabilities),
      lastSuccess: Number.isFinite(success)
        ? known(
            formatRelative(success, now.getTime()),
            `Last successful collection: ${formatDateTime(status.lastSuccessAt).text}`,
          )
        : unavailable("No successful collection recorded"),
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
  const active = cards.filter((card) => card.kind !== "disabled");
  if (active.length === 0) return "no-providers";
  if (active.every((card) => card.kind === "error" || card.kind === "permission-denied")) {
    return "error";
  }
  if (data.totalRecords === 0) {
    return active.every((card) => card.kind === "not-detected") ? "no-providers" : "no-data";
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
  const degraded = cards.filter((card) => !["ok", "not-detected", "disabled"].includes(card.kind));
  if (degraded.length > 0) {
    notices.push({
      id: "partial-providers",
      tone: degraded.some((card) => card.tone === "error") ? "error" : "warning",
      title: `Partial data from ${degraded.map((card) => card.name).join(" and ")}`,
      detail: degraded.map((card) => card.detail).join(" "),
      actions: [DIAGNOSTICS, SETTINGS],
    });
  }
  if (summary.sessions > 0 && summary.tokenCompleteness !== "complete") {
    notices.push({
      id: "unknown-tokens",
      tone: "info",
      title:
        summary.tokenCompleteness === "unavailable"
          ? "Token totals are unavailable"
          : "Token totals are incomplete",
      detail:
        "At least one request in this period does not report a token total. Totals are shown as a lower bound or as unavailable, never as zero.",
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

function buildPricing(
  pricing: PricingSettings,
  cost: CostEstimate,
  summary: AnalyticsSummary,
): PricingViewModel {
  const caveats = pricing.enabled ? [...cost.reasons] : [];
  if (pricing.enabled && cost.unpricedModels.length > 0) {
    caveats.push(
      `No published rate for ${cost.unpricedModels
        .map((model) => modelDisplayName(model) ?? model)
        .join(", ")}.`,
    );
  }
  return {
    enabled: pricing.enabled,
    label: "Est. cost",
    disclosure:
      "Estimated from published list API prices. Not a bill: subscription plans, negotiated rates, partner platforms and batch discounts are not applied.",
    asOf: `Anthropic rates as of ${PRICING_SOURCES.anthropic.asOf}, OpenAI rates as of ${PRICING_SOURCES.openai.asOf}.`,
    caveats: summary.sessions === 0 ? [] : caveats,
  };
}

function buildCapabilities(summary: AnalyticsSummary, cost: CostEstimate): DashboardCapabilities {
  return {
    comparison: readPreviousPeriod(summary) !== undefined,
    customRange: false,
    periodNavigation: false,
    metricSeries: (["sessions", "requests", "duration"] as ChartMetricId[]).some((metric) =>
      dailyMetricAvailable(summary, metric),
    ),
    tokenSeries: tokenSeriesAvailable(summary),
    cost: cost.amount !== undefined,
  };
}

const segmentOf = (context: SegmentContext) => context.segment;

/** Builds the complete, render-ready dashboard model. Pure and side-effect free. */
export function buildDashboardViewModel(context: DashboardContext): DashboardViewModel {
  const now = context.now ?? new Date();
  const summary = context.data.summary;
  const contexts = context.data.contexts;
  const pricing = context.pricing;
  const options: CostOptions = { overrides: pricing.overrides };

  const cost = pricing.enabled
    ? estimateCost(contexts.map(segmentOf), options)
    : {
        precision: "unavailable" as const,
        pricedSegments: 0,
        totalSegments: 0,
        unpricedModels: [],
        reasons: [],
      };
  const costsBy = (
    keyOf: (item: SegmentContext) => string | undefined,
  ): Map<string, CostEstimate> =>
    pricing.enabled
      ? estimateCostByKey(contexts, segmentOf, keyOf, UNKNOWN_GROUP, options)
      : new Map();

  const labels = providerLabelMap(context.statuses);
  const providerLabel = (record: UsageRecord): string =>
    labels.get(record.provider) ?? providerDisplayName(record.provider);
  const cards = buildProviderCards(context.statuses, now);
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
    kpis: buildKpis(summary, freshness, activeProviders, cost, pricing),
    chart: buildChart(summary, context.query),
    breakdowns: [
      buildBreakdown(
        "provider",
        "Providers",
        context.data.facets.provider,
        context.query,
        costsBy(({ record }) => providerLabel(record)),
        pricing,
        "No provider reported usage.",
      ),
      buildBreakdown(
        "model",
        "Models",
        context.data.facets.model,
        context.query,
        costsBy(({ segment }) => segment.model),
        pricing,
        "No model information is available.",
      ),
      buildBreakdown(
        "project",
        "Projects",
        context.data.facets.project,
        context.query,
        costsBy(({ record }) => record.project),
        pricing,
        "No project information is available.",
      ),
    ],
    filters: buildFilterChips(context.query),
    sessions: buildSessions(
      context.data.sessions,
      context.data.sessionUsage,
      costsBy(({ record }) => record.sessionId),
      pricing,
      providerLabel,
      now,
    ),
    providers: cards,
    notices: buildNotices(state, freshness, cards, summary),
    pricing: buildPricing(pricing, cost, summary),
    capabilities: buildCapabilities(summary, cost),
  };
}

export type { MetricDisplay };
