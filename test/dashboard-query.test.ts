import { describe, expect, it } from "vitest";
import type { ProviderStatus, UsageRecord } from "../src/domain/usage";
import { buildDashboardData, selectRecords } from "../src/views/dashboard/query";
import type { DashboardQuery } from "../src/views/dashboard/types";

const NOW = new Date("2026-03-10T12:00:00.000Z");

const record = (overrides: Partial<UsageRecord>): UsageRecord => ({
  provider: "codex",
  sessionId: "session",
  timestamp: "2026-03-10T09:00:00.000Z",
  model: "gpt-5-codex",
  project: "/home/alice/api",
  tokens: { input: 80, output: 20, cached: 0, reasoning: 0, total: 100 },
  requestCount: 3,
  durationMs: 600_000,
  ...overrides,
});

const query = (overrides: Partial<DashboardQuery> = {}): DashboardQuery => ({
  period: "7d",
  metric: "tokens",
  filters: {},
  ...overrides,
});

const statuses: ProviderStatus[] = [];

describe("dashboard query", () => {
  const records = [
    record({ sessionId: "a" }),
    record({
      sessionId: "b",
      provider: "claude",
      model: "claude-sonnet-5",
      project: "-home-alice-web",
    }),
    record({ sessionId: "c", model: "gpt-5-codex", project: "/home/alice/api" }),
  ];

  it("returns every record when no filter is active", () => {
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
    const anonymous = [record({ model: undefined, project: undefined })];
    expect(selectRecords(anonymous, query({ filters: { model: ["Unknown"] } }))).toHaveLength(1);
    expect(selectRecords(anonymous, query({ filters: { project: ["Unknown"] } }))).toHaveLength(1);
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

  it("returns sessions of the period, newest first, and counts the unfiltered set", () => {
    const data = buildDashboardData(
      [...records, record({ sessionId: "old", timestamp: "2025-01-01T00:00:00.000Z" })],
      statuses,
      query(),
      NOW,
    );
    expect(data.totalRecords).toBe(4);
    expect(data.sessions.map((item) => item.sessionId)).not.toContain("old");
    const timestamps = data.sessions.map((item) => item.timestamp);
    expect([...timestamps].sort().reverse()).toEqual(timestamps);
  });
});
