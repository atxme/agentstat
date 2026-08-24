import { describe, expect, it } from "vitest";
import type { UsageRecord } from "../src/domain/usage";
import type { ProviderStatus } from "../src/providers/provider";
import { buildDashboardData } from "../src/views/dashboard/query";
import type { DashboardQuery, DashboardViewModel } from "../src/views/dashboard/types";
import { buildDashboardViewModel, type PricingSettings } from "../src/views/dashboard/view-model";
import { STALE_AFTER_MS } from "../src/views/shared/freshness";
import { providerStatus, providerStatusWithIssue } from "./helpers";
import { record, segment } from "./helpers/usage";

const NOW = new Date("2026-03-10T12:00:00.000Z");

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
  pricing?: PricingSettings;
  collectedAt?: string;
  collecting?: boolean;
  now?: Date;
}

function build(options: BuildOptions = {}): DashboardViewModel {
  const records = options.records ?? [record()];
  const statuses = options.statuses ?? [providerStatus("codex")];
  const selection = options.query ?? query();
  const now = options.now ?? NOW;
  return buildDashboardViewModel({
    data: buildDashboardData(records, statuses, selection, now),
    query: selection,
    statuses,
    pricing: options.pricing ?? { enabled: true, overrides: {} },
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
  });

  it("welcomes a first run that has never collected", () => {
    const model = build({ records: [], statuses: [], collectedAt: undefined });
    expect(model.state).toBe("welcome");
    expect(model.emptyState?.actions.map((action) => action.id)).toContain("refresh");
  });

  it("explains when no provider is installed", () => {
    const model = build({
      records: [],
      statuses: [
        providerStatus("codex", {
          detected: false,
          dataFound: false,
          compatible: false,
          available: false,
          recordCount: 0,
        }),
      ],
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
      statuses: [providerStatus("codex", { dataFound: false, available: false, recordCount: 0 })],
    });
    expect(model.state).toBe("no-data");
    expect(model.providers[0]?.kind).toBe("detected-no-data");
  });

  it("reports a global read failure with diagnostics", () => {
    const failing = providerStatusWithIssue("read-error", { error: true, recordCount: 0 });
    const model = build({ records: [], statuses: [failing] });
    expect(model.state).toBe("error");
    expect(model.emptyState?.actions.map((action) => action.id)).toContain("open-diagnostics");
  });

  it("surfaces a permission failure published by the provider layer", () => {
    const denied = providerStatusWithIssue("permission", { error: true, recordCount: 0 });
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
    const model = build({
      records: [
        record({
          startedAt: "2025-01-01T00:00:00.000Z",
          endedAt: "2025-01-01T01:00:00.000Z",
          segments: [segment({ timestamp: "2025-01-01T00:30:00.000Z", model: "gpt-5-codex" })],
        }),
      ],
    });
    expect(model.state).toBe("empty-selection");
    expect(model.emptyState?.actions.map((action) => action.id)).toContain("show-all-time");
  });

  it("renders data when records exist", () => {
    expect(build().state).toBe("ready");
  });

  it("treats a disabled source as a choice, not as a missing provider", () => {
    const model = build({
      statuses: [providerStatus("codex"), providerStatus("claude", { enabled: false })],
    });
    expect(model.state).toBe("ready");
    expect(model.providers.map((card) => card.kind)).toEqual(["ok", "disabled"]);
    // A source the user turned off must not raise a degradation notice.
    expect(model.notices.some((notice) => notice.id === "partial-providers")).toBe(false);
  });

  it("reports no provider when every source is disabled", () => {
    const model = build({
      records: [],
      statuses: [providerStatus("codex", { enabled: false })],
    });
    expect(model.state).toBe("no-providers");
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
    expect(build({ collectedAt: undefined }).kpis.at(-1)?.value.known).toBe(false);
  });
});

describe("dashboard view model — honest metrics", () => {
  it("shows an exact total when every request reported one", () => {
    const model = build();
    expect(kpi(model, "tokens").value).toMatchObject({ text: "100", known: true });
    expect(kpi(model, "tokens").value.partial).toBeFalsy();
  });

  it("shows a lower bound when only some requests reported a total", () => {
    const model = build({
      records: [
        record({
          segments: [
            segment({ model: "gpt-5-codex", inputTokens: 80, outputTokens: 20 }),
            segment({ model: "gpt-5-codex", cachedTokens: 5 }),
          ],
        }),
      ],
    });
    const value = kpi(model, "tokens").value;
    expect(value.known).toBe(true);
    expect(value.partial).toBe(true);
    expect(value.text).toBe("≥ 100");
    expect(value.title).toContain("At least 100 tokens");
    expect(model.notices.some((notice) => notice.id === "unknown-tokens")).toBe(true);
  });

  it("keeps a total unavailable rather than zero when nothing reported one", () => {
    const model = build({
      records: [record({ segments: [segment({ model: "gpt-5-codex", cachedTokens: 5 })] })],
    });
    expect(kpi(model, "tokens").value).toMatchObject({ text: "—", known: false });
  });

  it("reports a partial session span instead of an understated one", () => {
    const model = build({
      records: [
        record({
          sessionId: "mixed",
          segments: [
            segment({ model: "gpt-5-codex", inputTokens: 10, outputTokens: 1 }),
            segment({ model: "claude-opus-5", inputTokens: 10, outputTokens: 1 }),
          ],
        }),
      ],
      query: query({ filters: { model: ["gpt-5-codex"] } }),
    });
    expect(kpi(model, "span").value.known).toBe(false);
    expect(kpi(model, "span").value.title).toContain("Partial");
  });

  it("marks the token breakdown unavailable until analytics reports it", () => {
    const breakdown = kpi(build(), "tokens").breakdown;
    expect(breakdown?.map((item) => item.label)).toEqual([
      "Input",
      "Output",
      "Cached",
      "Reasoning",
    ]);
    expect(breakdown?.every((item) => item.value.known === false)).toBe(true);
  });

  it("does not fabricate a comparison when analytics has none", () => {
    const model = build();
    expect(model.capabilities.comparison).toBe(false);
    expect(model.kpis.every((tile) => tile.delta === undefined)).toBe(true);
  });
});

describe("dashboard view model — cost", () => {
  it("adds an estimated cost tile with its disclosure", () => {
    const model = build();
    expect(kpi(model, "cost").value.known).toBe(true);
    expect(kpi(model, "cost").hint).toContain("subscription plans are not billed per token");
    expect(model.pricing.enabled).toBe(true);
    expect(model.pricing.disclosure).toContain("Not a bill");
    expect(model.pricing.asOf).toContain("Anthropic rates as of");
  });

  it("omits every cost affordance when the setting is off", () => {
    const model = build({ pricing: { enabled: false } });
    expect(model.kpis.some((tile) => tile.id === "cost")).toBe(false);
    expect(model.sessions.rows.every((row) => row.cost === undefined)).toBe(true);
    expect(model.breakdowns.every((group) => group.rows.every((row) => !row.cost))).toBe(true);
    expect(model.pricing.enabled).toBe(false);
    expect(model.capabilities.cost).toBe(false);
  });

  it("reports cost as unavailable for an unknown model instead of zero", () => {
    const model = build({
      records: [
        record({
          segments: [segment({ model: "my-local-model", inputTokens: 10, outputTokens: 5 })],
        }),
      ],
    });
    expect(kpi(model, "cost").value).toMatchObject({ text: "—", known: false });
    expect(model.capabilities.cost).toBe(false);
    expect(model.pricing.caveats.join(" ")).toContain("my-local-model");
  });

  it("prices each breakdown row and each session", () => {
    const model = build({
      records: [
        record({
          sessionId: "a",
          segments: [
            segment({
              model: "gpt-5-codex",
              inputTokens: 1_000_000,
              cachedTokens: 0,
              outputTokens: 0,
            }),
          ],
        }),
      ],
    });
    const models = model.breakdowns.find((group) => group.id === "model");
    // Fully reported OpenAI usage prices exactly, so there is no estimate marker.
    expect(models?.rows[0]?.cost?.text).toBe("$1.25");
    expect(models?.rows[0]?.cost?.partial).toBeFalsy();
    expect(model.sessions.rows[0]?.cost?.text).toBe("$1.25");
    expect(model.sessions.rows[0]?.sortKeys.cost).toBeCloseTo(1.25, 10);
  });
});

describe("dashboard view model — chart", () => {
  it("uses the day range analytics publishes and marks idle days", () => {
    const model = build();
    expect(model.chart.points).toHaveLength(7);
    expect(model.chart.points.filter((point) => !point.active)).toHaveLength(6);
    expect(model.chart.points.find((point) => point.active)?.display).toContain("tokens");
  });

  it("separates a day without activity from a day without a reported value", () => {
    const model = build({
      records: [record({ segments: [segment({ model: "gpt-5-codex", cachedTokens: 5 })] })],
    });
    const unknown = model.chart.points.find((point) => point.active);
    expect(unknown?.known).toBe(false);
    expect(unknown?.display).toBe("Tokens unavailable");
    const idle = model.chart.points.find((point) => !point.active);
    expect(idle?.display).toBe("No activity");
    expect(idle?.value).toBe(0);
    expect(model.chart.description).toContain("without activity");
  });

  it("marks a day whose total is only a lower bound", () => {
    const model = build({
      records: [
        record({
          segments: [
            segment({ model: "gpt-5-codex", inputTokens: 80, outputTokens: 20 }),
            segment({ model: "gpt-5-codex", cachedTokens: 5 }),
          ],
        }),
      ],
    });
    const active = model.chart.points.find((point) => point.active);
    expect(active?.partial).toBe(true);
    expect(active?.display).toContain("at least");
  });

  it("offers the metrics analytics can plot and refuses the others", () => {
    const model = build();
    const options = Object.fromEntries(
      model.chart.metrics.map((item) => [item.id, item.available]),
    );
    expect(options.tokens).toBe(true);
    // Daily session counts arrived with the segment model.
    expect(options.sessions).toBe(true);
    expect(options.requests).toBe(false);
    expect(
      model.chart.metrics.find((item) => item.id === "requests")?.unavailableReason,
    ).toBeTruthy();
    expect(model.capabilities.metricSeries).toBe(true);
  });

  it("plots the selected metric", () => {
    const model = build({ query: query({ metric: "sessions" }) });
    expect(model.chart.metric).toBe("sessions");
    expect(model.chart.points.find((point) => point.active)?.value).toBe(1);
  });

  it("falls back to tokens when an unavailable metric is selected", () => {
    expect(build({ query: query({ metric: "duration" }) }).chart.metric).toBe("tokens");
  });

  it("thins axis labels so a long range stays readable", () => {
    const model = build({ query: query({ period: "30d" }) });
    expect(model.chart.points).toHaveLength(30);
    const labelled = model.chart.points.filter((point) => point.axisLabel !== "");
    expect(labelled.length).toBeLessThanOrEqual(11);
    expect(labelled.length).toBeGreaterThan(2);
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

  it("names models from the catalogue and keeps the raw id as the filter key", () => {
    const models = build().breakdowns.find((group) => group.id === "model");
    expect(models?.rows[0]).toMatchObject({ key: "gpt-5-codex", label: "GPT-5 Codex" });
  });

  it("shows an unavailable share rather than a fabricated one", () => {
    const model = build({
      records: [record({ segments: [segment({ model: "gpt-5-codex", cachedTokens: 5 })] })],
    });
    const row = model.breakdowns.find((group) => group.id === "model")?.rows[0];
    expect(row?.percent).toBeUndefined();
    expect(row?.percentDisplay).toBe("—");
  });

  it("never exposes provider file paths in session rows", () => {
    const serialized = JSON.stringify(build().sessions.rows);
    expect(serialized).not.toContain(".jsonl");
    expect(serialized).not.toContain("alice");
  });

  it("presents a session with the fields providers reported", () => {
    const row = build().sessions.rows[0];
    expect(row).toMatchObject({ provider: "Codex", project: { text: "api" } });
    expect(row?.models.text).toBe("GPT-5 Codex");
    expect(row?.modelList).toEqual(["GPT-5 Codex"]);
    expect(row?.started.known).toBe(true);
    expect(row?.ended.known).toBe(true);
    expect(row?.duration.text).toBe("10m");
    expect(row?.tokens.text).toBe("100");
  });

  it("summarizes a multi-model session and lists its models", () => {
    const model = build({
      records: [
        record({
          segments: [
            segment({ model: "gpt-5-codex", inputTokens: 10, outputTokens: 1 }),
            segment({ model: "claude-opus-5", inputTokens: 10, outputTokens: 1 }),
          ],
        }),
      ],
    });
    const row = model.sessions.rows[0];
    expect(row?.models.text).toBe("2 models");
    expect(row?.modelList).toEqual(["Claude Opus 5", "GPT-5 Codex"]);
    expect(row?.models.title).toBe("Claude Opus 5, GPT-5 Codex");
  });

  it("uses the period-scoped token total for a session, not its lifetime total", () => {
    const straddling = record({
      sessionId: "straddling",
      startedAt: "2026-02-01T09:00:00.000Z",
      endedAt: "2026-03-10T09:30:00.000Z",
      segments: [
        segment({
          timestamp: "2026-02-01T09:00:00.000Z",
          model: "gpt-5-codex",
          inputTokens: 900,
          outputTokens: 100,
        }),
        segment({
          timestamp: "2026-03-10T09:00:00.000Z",
          model: "gpt-5-codex",
          inputTokens: 40,
          outputTokens: 10,
        }),
      ],
    });
    expect(straddling.tokens.totalTokens).toBe(1050);
    const model = build({ records: [straddling] });
    expect(model.sessions.rows[0]?.tokens.text).toBe("50");
  });

  it("leaves session fields unavailable when the provider omitted them", () => {
    const model = build({
      records: [record({ project: undefined, segments: [segment({ model: undefined })] })],
    });
    const row = model.sessions.rows[0];
    expect(row?.models.known).toBe(false);
    expect(row?.project.known).toBe(false);
  });

  it("caps the rows it ships and reports the real total", () => {
    const many = Array.from({ length: 420 }, (_, index) =>
      record({
        sessionId: `session-${index}`,
        startedAt: `2026-03-0${(index % 5) + 5}T09:00:00.000Z`,
        endedAt: `2026-03-0${(index % 5) + 5}T09:10:00.000Z`,
        segments: [
          segment({ timestamp: `2026-03-0${(index % 5) + 5}T09:00:00.000Z`, model: "gpt-5-codex" }),
        ],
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
  it("shows collection provenance and unreported metrics on each source", () => {
    const card = build().providers[0];
    expect(card?.diagnostics).toBe("1 files · 1 parsed");
    expect(card?.unsupported).toEqual(["cached tokens", "reasoning tokens", "duration"]);
    expect(card?.lastSuccess.known).toBe(true);
  });

  it("keeps a stale provider usable while saying the snapshot is old", () => {
    const model = build({ statuses: [providerStatus("codex", { stale: true })] });
    expect(model.state).toBe("ready");
    expect(model.providers[0]?.kind).toBe("partial");
    const notice = model.notices.find((item) => item.id === "partial-providers");
    expect(notice?.detail).toContain("last valid snapshot");
  });

  it("keeps the dashboard usable and flags the degraded provider", () => {
    const model = build({
      statuses: [
        providerStatus("codex"),
        providerStatus("claude", {
          displayName: "Claude Code",
          dataFound: false,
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
