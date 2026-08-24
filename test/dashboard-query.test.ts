import { describe, expect, it } from "vitest";
import type { ProviderStatus } from "../src/providers/provider";
import { providerStatus } from "./helpers";
import { buildDashboardData, selectRecords } from "../src/views/dashboard/query";
import type { DashboardQuery } from "../src/views/dashboard/types";
import { record, segment } from "./helpers/usage";

const NOW = new Date("2026-03-10T12:00:00.000Z");

const query = (overrides: Partial<DashboardQuery> = {}): DashboardQuery => ({
  period: "7d",
  metric: "tokens",
  filters: {},
  ...overrides,
});

// Analytics derives provider labels from the statuses, so the selection layer
// must be exercised with the same registry names it will see at runtime.
const statuses: ProviderStatus[] = [providerStatus("codex"), providerStatus("claude")];

const records = [
  record({ sessionId: "a" }),
  record({
    sessionId: "b",
    provider: "claude",
    project: "-home-alice-web",
    segments: [segment({ model: "claude-sonnet-5", inputTokens: 40, outputTokens: 10 })],
  }),
  record({ sessionId: "c" }),
];

describe("dashboard query", () => {
  it("returns every session when no filter is active", () => {
    expect(selectRecords(records, query())).toHaveLength(3);
  });

  it("filters by the provider label analytics groups on and by the raw id", () => {
    expect(selectRecords(records, query({ filters: { provider: ["Claude Code"] } }))).toHaveLength(
      1,
    );
    expect(selectRecords(records, query({ filters: { provider: ["claude"] } }))).toHaveLength(1);
  });

  it("combines values inside a dimension with OR and dimensions with AND", () => {
    expect(
      selectRecords(records, query({ filters: { model: ["gpt-5-codex", "claude-sonnet-5"] } })),
    ).toHaveLength(3);
    expect(
      selectRecords(
        records,
        query({ filters: { provider: ["Codex"], model: ["claude-sonnet-5"] } }),
      ),
    ).toHaveLength(0);
  });

  it("groups missing values under Unknown", () => {
    const anonymous = [record({ project: undefined, segments: [segment({ model: undefined })] })];
    expect(selectRecords(anonymous, query({ filters: { model: ["Unknown"] } }))).toHaveLength(1);
    expect(selectRecords(anonymous, query({ filters: { project: ["Unknown"] } }))).toHaveLength(1);
  });

  it("matches a multi-model session on any of its models", () => {
    const mixed = [
      record({
        sessionId: "mixed",
        segments: [
          segment({ model: "gpt-5-codex", inputTokens: 100, outputTokens: 10 }),
          segment({ model: "claude-opus-5", inputTokens: 50, outputTokens: 5 }),
        ],
      }),
    ];
    expect(selectRecords(mixed, query({ filters: { model: ["claude-opus-5"] } }))).toHaveLength(1);
  });

  it("narrows a multi-model session to the filtered model's segments", () => {
    const mixed = record({
      sessionId: "mixed",
      segments: [
        segment({ model: "gpt-5-codex", inputTokens: 100, outputTokens: 10 }),
        segment({ model: "claude-opus-5", inputTokens: 50, outputTokens: 5 }),
      ],
    });
    const [narrowed] = selectRecords([mixed], query({ filters: { model: ["gpt-5-codex"] } }));
    expect(narrowed?.segments.map((item) => item.model)).toEqual(["gpt-5-codex"]);
    expect(narrowed?.requestCount).toBe(1);
    // The wall-clock span covers both models, so it is not attributed to one.
    expect(narrowed?.durationMs).toBeUndefined();
  });

  it("keeps the whole session when the model filter excludes nothing", () => {
    const single = record({ sessionId: "single" });
    const [kept] = selectRecords([single], query({ filters: { model: ["gpt-5-codex"] } }));
    expect(kept?.durationMs).toBe(600_000);
  });

  it("keeps the other options of a filtered dimension visible", () => {
    const data = buildDashboardData(
      records,
      statuses,
      query({ filters: { provider: ["Codex"] } }),
      NOW,
    );
    expect(data.summary.sessions).toBe(2);
    // The provider facet ignores its own filter so the reader can switch to Claude.
    expect(data.facets.provider.map((row) => row.label).sort()).toEqual(["Claude Code", "Codex"]);
    // Other dimensions stay scoped to the active provider filter.
    expect(data.facets.model.map((row) => row.label)).toEqual(["gpt-5-codex"]);
  });

  it("returns sessions of the period, newest first, with their in-period segments", () => {
    const data = buildDashboardData(
      [
        ...records,
        record({
          sessionId: "old",
          startedAt: "2025-01-01T00:00:00.000Z",
          endedAt: "2025-01-01T01:00:00.000Z",
          segments: [segment({ timestamp: "2025-01-01T00:30:00.000Z", model: "gpt-5-codex" })],
        }),
      ],
      statuses,
      query(),
      NOW,
    );
    expect(data.totalRecords).toBe(4);
    expect(data.sessions.map((item) => item.sessionId)).not.toContain("old");
    const ends = data.sessions.map((item) => item.endedAt);
    expect([...ends].sort().reverse()).toEqual(ends);
    expect(data.contexts).toHaveLength(3);
  });

  it("filters a provider by its registry display name, not a hard-coded one", () => {
    const custom = record({
      sessionId: "custom",
      provider: "acme",
      segments: [segment({ model: "gpt-5-codex", inputTokens: 10, outputTokens: 2 })],
    });
    const acme = providerStatus("acme", { displayName: "Acme Agent" });
    const data = buildDashboardData(
      [...records, custom],
      [...statuses, acme],
      query({ filters: { provider: ["Acme Agent"] } }),
      NOW,
    );
    expect(data.summary.sessions).toBe(1);
    expect(data.sessions[0]?.sessionId).toBe("custom");
    expect(data.facets.provider.map((row) => row.label)).toContain("Acme Agent");
  });

  it("exposes period-scoped token totals per session", () => {
    const data = buildDashboardData(records, statuses, query(), NOW);
    expect(data.sessionUsage.get("a")?.totalTokens).toBe(100);
    expect(data.sessionUsage.get("b")?.totalTokens).toBe(50);
  });
});
