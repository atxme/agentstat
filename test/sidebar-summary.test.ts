import { describe, expect, it } from "vitest";
import type { ProviderStatus, UsageRecord } from "../src/domain/usage";
import { summarize } from "../src/services/analytics/analytics";
import { buildSummaryTree, type SummaryNode } from "../src/views/sidebar/summary-model";
import { STALE_AFTER_MS } from "../src/views/shared/freshness";

const NOW = new Date("2026-03-10T12:00:00.000Z");

const record: UsageRecord = {
  provider: "codex",
  sessionId: "a",
  timestamp: "2026-03-10T09:00:00.000Z",
  model: "gpt-5-codex",
  project: "/home/alice/api",
  tokens: { total: 12_500 },
  requestCount: 4,
  durationMs: 900_000,
};

const status: ProviderStatus = {
  provider: "codex",
  displayName: "Codex",
  detected: true,
  available: true,
  message: "1 local session file found",
  recordCount: 1,
};

function tree(options: {
  records?: UsageRecord[];
  statuses?: ProviderStatus[];
  collectedAt?: string;
  collecting?: boolean;
}): SummaryNode[] {
  const records = options.records ?? [record];
  const statuses = options.statuses ?? [status];
  return buildSummaryTree({
    summary: summarize(records, statuses, "7d", NOW),
    statuses,
    collectedAt: options.collectedAt,
    collecting: options.collecting ?? false,
    periodLabel: "Last 7 days",
    now: NOW,
  });
}

const child = (nodes: SummaryNode[], group: string, id: string): SummaryNode | undefined =>
  nodes.find((node) => node.id === group)?.children?.find((node) => node.id === id);

describe("sidebar summary tree", () => {
  it("stays empty before the first collection so the welcome view shows", () => {
    expect(tree({ records: [], statuses: [], collectedAt: undefined })).toEqual([]);
  });

  it("shows a single progress row during the first collection", () => {
    const nodes = tree({ records: [], statuses: [], collectedAt: undefined, collecting: true });
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ id: "collecting", icon: "loading~spin" });
  });

  it("groups an overview and the provider sources", () => {
    const nodes = tree({ collectedAt: NOW.toISOString() });
    expect(nodes.map((node) => node.id)).toEqual(["overview", "providers"]);
    expect(nodes.every((node) => node.expanded)).toBe(true);
    expect(child(nodes, "overview", "tokens")).toMatchObject({
      description: "12.5K",
      command: "agentstat.openDashboard",
    });
    expect(child(nodes, "providers", "provider:codex")).toMatchObject({
      description: "1 session",
      icon: "pass-filled",
    });
  });

  it("shows unavailable metrics as unavailable", () => {
    const nodes = tree({
      records: [{ ...record, tokens: {}, requestCount: undefined, durationMs: undefined }],
      collectedAt: NOW.toISOString(),
    });
    for (const id of ["tokens", "requests", "span"]) {
      expect(child(nodes, "overview", id)?.description).toBe("—");
      expect(child(nodes, "overview", id)?.iconColor).toBe("disabledForeground");
    }
  });

  it("warns when the last collection is stale", () => {
    const nodes = tree({
      collectedAt: new Date(NOW.getTime() - STALE_AFTER_MS - 60_000).toISOString(),
    });
    expect(child(nodes, "overview", "collected")).toMatchObject({
      icon: "warning",
      iconColor: "charts.yellow",
    });
  });

  it("describes a provider that reported no data and keeps a next step", () => {
    const nodes = tree({
      records: [],
      statuses: [
        {
          ...status,
          detected: false,
          available: false,
          recordCount: 0,
          message: "Codex CLI was not detected",
        },
      ],
      collectedAt: NOW.toISOString(),
    });
    const provider = child(nodes, "providers", "provider:codex");
    expect(provider?.description).toBe("Not detected");
    expect(provider?.contextValue).toBe("agentstat.provider.not-detected");
    expect(provider?.tooltip).toContain("Install Codex");
  });

  it("keeps a row when no provider produced a status", () => {
    const nodes = tree({ records: [], statuses: [], collectedAt: NOW.toISOString() });
    expect(nodes.find((node) => node.id === "providers")?.children?.[0]?.id).toBe("providers:none");
  });
});
