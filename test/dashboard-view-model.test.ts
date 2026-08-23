import { describe, expect, it } from "vitest";
import type { ProviderStatus, UsageRecord } from "../src/domain/usage";
import { buildDashboardData } from "../src/views/dashboard/query";
import type { DashboardQuery, DashboardViewModel } from "../src/views/dashboard/types";
import { buildDashboardViewModel } from "../src/views/dashboard/view-model";
import { STALE_AFTER_MS } from "../src/views/shared/freshness";

const NOW = new Date("2026-03-10T12:00:00.000Z");

const record = (overrides: Partial<UsageRecord> = {}): UsageRecord => ({
  provider: "codex",
  sessionId: "session-a",
  timestamp: "2026-03-10T09:00:00.000Z",
  model: "gpt-5-codex",
  project: "/home/alice/api",
  tokens: { input: 80, output: 20, cached: 0, reasoning: 0, total: 100 },
  requestCount: 3,
  durationMs: 600_000,
  sourcePath: "/home/alice/.codex/sessions/rollout-session-a.jsonl",
  ...overrides,
});

const status = (overrides: Partial<ProviderStatus> = {}): ProviderStatus => ({
  provider: "codex",
  displayName: "Codex",
  detected: true,
  available: true,
  message: "2 local session files found",
  recordCount: 2,
  ...overrides,
});

const query = (overrides: Partial<DashboardQuery> = {}): DashboardQuery => ({
  period: "7d",
  metric: "tokens",
  filters: {},
  ...overrides,
});

interface BuildOptions {
  records?: UsageRecord[];
  statuses?: ProviderStatus[];
  query?: DashboardQuery;
  collectedAt?: string;
  collecting?: boolean;
  now?: Date;
}

function build(options: BuildOptions = {}): DashboardViewModel {
  const records = options.records ?? [record()];
  const statuses = options.statuses ?? [status()];
  const selection = options.query ?? query();
  const now = options.now ?? NOW;
  return buildDashboardViewModel({
    data: buildDashboardData(records, statuses, selection, now),
    query: selection,
    statuses,
    collectedAt: "collectedAt" in options ? options.collectedAt : NOW.toISOString(),
    collecting: options.collecting ?? false,
    now,
  });
}

const kpi = (model: DashboardViewModel, id: string) => {
  const tile = model.kpis.find((item) => item.id === id);
  if (!tile) throw new Error(`missing KPI ${id}`);
  return tile;
};

describe("dashboard view model — states", () => {
  it("shows the loading screen while the first collection runs", () => {
    const model = build({ records: [], statuses: [], collectedAt: undefined, collecting: true });
    expect(model.state).toBe("loading");
    expect(model.emptyState?.title).toContain("Reading local provider data");
    expect(model.freshness.collecting).toBe(true);
  });

  it("welcomes a first run that has never collected", () => {
    const model = build({ records: [], statuses: [], collectedAt: undefined });
    expect(model.state).toBe("welcome");
    expect(model.emptyState?.actions.map((action) => action.id)).toContain("refresh");
  });

  it("explains when no provider is installed", () => {
    const model = build({
      records: [],
      statuses: [status({ detected: false, available: false, recordCount: 0 })],
    });
    expect(model.state).toBe("no-providers");
    expect(model.emptyState?.actions.map((action) => action.id)).toEqual([
      "open-settings",
      "refresh",
    ]);
  });

  it("separates a detected provider without data from a missing one", () => {
    const model = build({
      records: [],
      statuses: [
        status({
          available: false,
          recordCount: 0,
          message: "Codex is installed, but no readable session JSONL files were found",
        }),
      ],
    });
    expect(model.state).toBe("no-data");
    expect(model.providers[0]?.kind).toBe("detected-no-data");
    expect(model.emptyState?.description).toContain("Codex");
  });

  it("reports a global read failure with diagnostics", () => {
    const failing = { ...status({ recordCount: 0 }), kind: "error" } as ProviderStatus;
    const model = build({ records: [], statuses: [failing] });
    expect(model.state).toBe("error");
    expect(model.emptyState?.actions.map((action) => action.id)).toContain("open-diagnostics");
  });

  it("surfaces a permission failure published by the provider layer", () => {
    const denied = { ...status({ recordCount: 0 }), kind: "permission-denied" } as ProviderStatus;
    const model = build({ records: [], statuses: [denied] });
    expect(model.providers[0]?.headline).toBe("Permission denied");
    expect(model.providers[0]?.tone).toBe("error");
  });

  it("offers a way out when filters exclude everything", () => {
    const model = build({ query: query({ filters: { model: ["missing-model"] } }) });
    expect(model.state).toBe("empty-selection");
    expect(model.emptyState?.actions.map((action) => action.id)).toEqual([
      "clear-filters",
      "show-all-time",
    ]);
  });

  it("suggests a wider period when the period alone is empty", () => {
    const model = build({ records: [record({ timestamp: "2025-01-01T00:00:00.000Z" })] });
    expect(model.state).toBe("empty-selection");
    expect(model.emptyState?.actions.map((action) => action.id)).toContain("show-all-time");
  });

  it("renders data when records exist", () => {
    expect(build().state).toBe("ready");
  });
});

describe("dashboard view model — freshness", () => {
  it("marks data as stale past the threshold and offers a refresh", () => {
    const model = build({
      collectedAt: new Date(NOW.getTime() - STALE_AFTER_MS - 60_000).toISOString(),
    });
    expect(model.freshness.stale).toBe(true);
    expect(model.notices.find((notice) => notice.id === "stale")?.actions[0]?.id).toBe("refresh");
  });

  it("does not nag while a collection is running", () => {
    const model = build({
      collectedAt: new Date(NOW.getTime() - STALE_AFTER_MS - 60_000).toISOString(),
      collecting: true,
    });
    expect(model.notices.some((notice) => notice.id === "stale")).toBe(false);
    expect(model.freshness.label).toBe("Collecting…");
  });

  it("never invents a collection time", () => {
    const model = build({ collectedAt: undefined });
    expect(kpi(model, "collected").value.known).toBe(false);
  });
});

describe("dashboard view model — honest metrics", () => {
  it("keeps unknown totals unavailable rather than zero", () => {
    const model = build({
      records: [record({ tokens: {}, requestCount: undefined, durationMs: undefined })],
    });
    for (const id of ["tokens", "requests", "span"]) {
      expect(kpi(model, id).value.known).toBe(false);
      expect(kpi(model, id).value.text).toBe("—");
    }
    expect(kpi(model, "sessions").value.text).toBe("1");
  });

  it("marks the token breakdown unavailable until analytics reports it", () => {
    const model = build();
    expect(kpi(model, "tokens").breakdown?.map((item) => item.label)).toEqual([
      "Input",
      "Output",
      "Cached",
      "Reasoning",
    ]);
    expect(kpi(model, "tokens").breakdown?.every((item) => item.value.known === false)).toBe(true);
  });

  it("warns when token totals are incomplete", () => {
    const model = build({ records: [record({ tokens: {} }), record({ sessionId: "b" })] });
    expect(model.notices.some((notice) => notice.id === "unknown-tokens")).toBe(true);
  });

  it("does not fabricate a comparison when analytics has none", () => {
    const model = build();
    expect(model.capabilities.comparison).toBe(false);
    expect(model.kpis.every((tile) => tile.delta === undefined)).toBe(true);
  });
});

describe("dashboard view model — chart", () => {
  it("scaffolds every day of the period and marks idle days", () => {
    const model = build();
    expect(model.chart.points).toHaveLength(7);
    expect(model.chart.points.filter((point) => !point.active)).toHaveLength(6);
    const active = model.chart.points.find((point) => point.active);
    expect(active?.known).toBe(true);
    expect(active?.display).toContain("tokens");
  });

  it("separates a day without activity from a day without a reported value", () => {
    const model = build({ records: [record({ tokens: {} })] });
    const unknown = model.chart.points.find((point) => point.active);
    expect(unknown?.known).toBe(false);
    expect(unknown?.display).toBe("Tokens unavailable");
    const idle = model.chart.points.find((point) => !point.active);
    expect(idle?.display).toBe("No activity");
    expect(model.chart.description).toContain("without activity");
  });

  it("offers only metrics analytics can actually plot", () => {
    const model = build();
    const options = Object.fromEntries(
      model.chart.metrics.map((item) => [item.id, item.available]),
    );
    expect(options.tokens).toBe(true);
    expect(options.sessions).toBe(false);
    expect(
      model.chart.metrics.find((item) => item.id === "sessions")?.unavailableReason,
    ).toBeTruthy();
    expect(model.capabilities.metricSeries).toBe(false);
  });

  it("falls back to tokens when an unavailable metric is selected", () => {
    const model = build({ query: query({ metric: "duration" }) });
    expect(model.chart.metric).toBe("tokens");
  });

  it("thins axis labels so a long range stays readable", () => {
    const model = build({ query: query({ period: "30d" }) });
    expect(model.chart.points).toHaveLength(30);
    const labelled = model.chart.points.filter((point) => point.axisLabel !== "");
    expect(labelled.length).toBeLessThanOrEqual(11);
    expect(labelled.length).toBeGreaterThan(2);
  });

  it("describes the series for assistive technology", () => {
    expect(build().chart.description).toMatch(/Daily tokens for .* to .*/);
  });
});

describe("dashboard view model — breakdowns, filters and sessions", () => {
  it("renders readable labels and marks the active filter", () => {
    const model = build({ query: query({ filters: { project: ["/home/alice/api"] } }) });
    const projects = model.breakdowns.find((group) => group.id === "project");
    expect(projects?.rows[0]).toMatchObject({ key: "/home/alice/api", label: "api", active: true });
    expect(model.filters).toEqual([
      { dimension: "project", value: "/home/alice/api", label: "api", title: "Project: api" },
    ]);
  });

  it("never exposes provider file paths in session rows", () => {
    const model = build();
    const serialized = JSON.stringify(model.sessions.rows);
    expect(serialized).not.toContain(".jsonl");
    expect(serialized).not.toContain("alice");
  });

  it("presents each session with the fields providers actually reported", () => {
    const row = build().sessions.rows[0];
    expect(row).toMatchObject({
      provider: "Codex",
      project: { text: "api" },
      models: { text: "gpt-5-codex" },
    });
    expect(row?.started.known).toBe(true);
    expect(row?.ended.known).toBe(true);
    expect(row?.duration.text).toBe("10m");
    expect(row?.sortKeys.tokens).toBe(100);
  });

  it("leaves session fields unavailable when the provider omitted them", () => {
    const model = build({
      records: [
        record({
          model: undefined,
          project: undefined,
          durationMs: undefined,
          requestCount: undefined,
        }),
      ],
    });
    const row = model.sessions.rows[0];
    expect(row?.models.known).toBe(false);
    expect(row?.project.known).toBe(false);
    expect(row?.ended.known).toBe(false);
    expect(row?.requests.known).toBe(false);
  });

  it("caps the rows it ships and reports the real total", () => {
    const many = Array.from({ length: 420 }, (_, index) =>
      record({
        sessionId: `session-${index}`,
        timestamp: `2026-03-0${(index % 5) + 5}T09:00:00.000Z`,
      }),
    );
    const model = build({ records: many, query: query({ period: "all" }) });
    expect(model.sessions.rows).toHaveLength(300);
    expect(model.sessions.total).toBe(420);
  });

  it("selects the requested period", () => {
    const model = build({ query: query({ period: "all" }) });
    expect(model.periodLabel).toBe("All time");
    expect(model.periods.filter((option) => option.selected).map((option) => option.id)).toEqual([
      "all",
    ]);
    expect(model.periods.map((option) => option.id)).toEqual(["today", "7d", "30d", "all"]);
  });
});

describe("dashboard view model — mixed provider health", () => {
  it("keeps the dashboard usable and flags the degraded provider", () => {
    const model = build({
      statuses: [
        status(),
        status({
          provider: "claude",
          displayName: "Claude Code",
          detected: true,
          available: false,
          recordCount: 0,
        }),
      ],
    });
    expect(model.state).toBe("ready");
    const notice = model.notices.find((item) => item.id === "partial-providers");
    expect(notice?.title).toContain("Claude Code");
    expect(notice?.actions.map((action) => action.id)).toEqual([
      "open-diagnostics",
      "open-settings",
    ]);
  });
});
