/**
 * Presentation contracts shared by the extension host and the dashboard webview.
 *
 * Everything below is a *view model*: values are already resolved, formatted and
 * localized by the host. The webview never computes metrics, never re-aggregates
 * and never decides whether a value is known. That keeps analytics ownership in
 * `src/services/analytics` and lets this UI survive backend refactors.
 */

export type PeriodId = "today" | "7d" | "30d" | "all";

export type Tone = "ok" | "info" | "warning" | "error" | "muted";

export type FilterDimension = "provider" | "model" | "project";

export type ChartMetricId = "tokens" | "sessions" | "requests" | "duration";

export type ActionId =
  "refresh" | "open-settings" | "open-diagnostics" | "clear-filters" | "show-all-time";

/**
 * A single displayable metric. `known: false` means the providers did not report
 * the value; it is never coerced to zero.
 */
export interface MetricDisplay {
  /** Short text shown in the UI, for example `1.2M` or the unavailable marker. */
  text: string;
  /** Full precision text used for tooltips and accessible names. */
  title: string;
  known: boolean;
  /**
   * The value is real but incomplete — a lower bound over the segments that
   * reported it, or an estimate. Never used to dress up a missing value.
   */
  partial?: boolean;
}

export interface DeltaDisplay {
  text: string;
  direction: "up" | "down" | "flat";
  title: string;
}

export interface ViewAction {
  id: ActionId;
  label: string;
  primary?: boolean;
}

export interface PeriodOption {
  id: PeriodId;
  label: string;
  title: string;
  selected: boolean;
}

export interface KpiBreakdownItem {
  label: string;
  value: MetricDisplay;
}

export interface KpiTile {
  id: string;
  label: string;
  value: MetricDisplay;
  /** Secondary line: unit, definition or availability note. */
  hint?: string;
  tone?: Tone;
  delta?: DeltaDisplay;
  /** Optional compact sub-metrics rendered inside the tile. */
  breakdown?: KpiBreakdownItem[];
}

export interface ChartPoint {
  /** ISO `YYYY-MM-DD`. */
  day: string;
  /** Axis label, already thinned by the host when the range is long. */
  axisLabel: string;
  /** Full date used in tooltips and accessible names. */
  title: string;
  value?: number;
  /** `false` when the metric is unavailable for that day. */
  known: boolean;
  /** The value is a lower bound: some segments that day reported no total. */
  partial: boolean;
  /** `false` when the day simply has no recorded activity. */
  active: boolean;
  display: string;
}

export interface ChartMetricOption {
  id: ChartMetricId;
  label: string;
  available: boolean;
  selected: boolean;
  /** Reason shown when the metric cannot be selected yet. */
  unavailableReason?: string;
}

export interface ChartViewModel {
  metric: ChartMetricId;
  metrics: ChartMetricOption[];
  points: ChartPoint[];
  maxDisplay: string;
  midDisplay: string;
  /** Accessible summary read instead of the visual bars. */
  description: string;
  hasKnownValues: boolean;
  emptyMessage: string;
}

export interface BreakdownRow {
  /** Raw grouping key, used as the filter value. Never a filesystem path. */
  key: string;
  label: string;
  value: MetricDisplay;
  percent?: number;
  percentDisplay: string;
  sessions: number;
  sessionsDisplay: string;
  active: boolean;
  /** Estimated list-price cost, when pricing is enabled and the models are known. */
  cost?: MetricDisplay;
  /** Raw value the webview sorts on; `undefined` sorts last. */
  sortValue?: number;
}

export interface BreakdownGroup {
  id: FilterDimension;
  title: string;
  /** Column header for the absolute value, e.g. `Tokens`. */
  valueLabel: string;
  rows: BreakdownRow[];
  emptyMessage: string;
}

export interface FilterChip {
  dimension: FilterDimension;
  value: string;
  label: string;
  /** e.g. `Provider: Codex`. */
  title: string;
}

export interface SessionRow {
  id: string;
  providerId: string;
  provider: string;
  project: MetricDisplay;
  /** One model name, or a count when the session spans several. */
  models: MetricDisplay;
  /** Every distinct model observed in the session's segments. */
  modelList: string[];
  startedAt?: string;
  started: MetricDisplay;
  ended: MetricDisplay;
  relative: string;
  duration: MetricDisplay;
  requests: MetricDisplay;
  tokens: MetricDisplay;
  cost?: MetricDisplay;
  details: KpiBreakdownItem[];
  /** Raw values the webview sorts on. Unknown metrics sort last. */
  sortKeys: {
    started?: number;
    provider: string;
    duration?: number;
    requests?: number;
    tokens?: number;
    cost?: number;
  };
}

export interface SessionsViewModel {
  rows: SessionRow[];
  total: number;
  pageSize: number;
  emptyMessage: string;
  /** Column the host sorted by; the webview may re-sort the rows it received. */
  sortedBy: string;
}

export type ProviderStateKind =
  | "ok"
  | "partial"
  | "no-records"
  | "not-detected"
  | "detected-no-data"
  | "unsupported-format"
  | "permission-denied"
  | "error"
  | "disabled";

export interface ProviderCard {
  id: string;
  name: string;
  kind: ProviderStateKind;
  tone: Tone;
  headline: string;
  detail: string;
  sessions: MetricDisplay;
  /** Collection provenance from the provider's own diagnostics. */
  diagnostics?: string;
  /** Metrics this provider states it cannot report. */
  unsupported: string[];
  /** When this provider last collected successfully. */
  lastSuccess: MetricDisplay;
  actions: ViewAction[];
}

export interface Notice {
  id: string;
  tone: Tone;
  title: string;
  detail?: string;
  actions: ViewAction[];
}

export interface FreshnessViewModel {
  tone: Tone;
  label: string;
  detail: string;
  collectedAt?: string;
  stale: boolean;
  collecting: boolean;
}

export type DashboardStateKind =
  "loading" | "welcome" | "no-providers" | "no-data" | "empty-selection" | "error" | "ready";

export interface EmptyStateViewModel {
  kind: DashboardStateKind;
  /** Codicon name rendered by the webview. */
  icon: string;
  title: string;
  description: string;
  actions: ViewAction[];
}

/**
 * Feature switches driven by what analytics actually exposes. The webview renders
 * a control only when the matching capability is on, so new backend fields light
 * the UI up without touching the renderers.
 */
export interface DashboardCapabilities {
  /** Period-over-period deltas. */
  comparison: boolean;
  /** Arbitrary from/to selection. */
  customRange: boolean;
  /** Previous/next navigation within the selected period. */
  periodNavigation: boolean;
  /** Daily series for metrics other than tokens. */
  metricSeries: boolean;
  /** Per-day input/output/cached/reasoning series. */
  tokenSeries: boolean;
  /** Estimated cost is enabled and at least one model could be priced. */
  cost: boolean;
}

/** What the cost figures mean, shown wherever a price is displayed. */
export interface PricingViewModel {
  enabled: boolean;
  /** Short label for the cost column and KPI. */
  label: string;
  /** Full disclosure: list prices, estimate, subscriptions excluded. */
  disclosure: string;
  /** Dates the vendor rates were recorded, per vendor. */
  asOf: string;
  /** Caveats produced by the current selection, such as unpriced models. */
  caveats: string[];
}

export interface DashboardViewModel {
  brand: { name: string; tagline: string };
  state: DashboardStateKind;
  emptyState?: EmptyStateViewModel;
  freshness: FreshnessViewModel;
  periodLabel: string;
  periods: PeriodOption[];
  kpis: KpiTile[];
  chart: ChartViewModel;
  breakdowns: BreakdownGroup[];
  filters: FilterChip[];
  sessions: SessionsViewModel;
  providers: ProviderCard[];
  notices: Notice[];
  pricing: PricingViewModel;
  capabilities: DashboardCapabilities;
}

/** Host -> webview. */
export type HostMessage = { type: "model"; model: DashboardViewModel };

/** Webview -> host. */
export type WebviewMessage =
  | { type: "ready" }
  | { type: "refresh" }
  | { type: "period"; period: PeriodId }
  | { type: "toggle-filter"; dimension: FilterDimension; value: string }
  | { type: "clear-filters" }
  | { type: "chart-metric"; metric: ChartMetricId }
  | { type: "action"; action: ActionId };

export interface DashboardQuery {
  period: PeriodId;
  metric: ChartMetricId;
  filters: Partial<Record<FilterDimension, string[]>>;
}
