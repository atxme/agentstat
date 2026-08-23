import { describe, expect, it } from "vitest";
import { summarize } from "../src/services/analytics/analytics";
import type { UsageRecord } from "../src/domain/usage";
import { providerStatus } from "./helpers";

const record = (overrides: Partial<UsageRecord>): UsageRecord => ({
  provider: "codex",
  sessionId: "session",
  timestamp: "2026-01-10T12:00:00.000Z",
  tokens: { input: 100, output: 20, total: 120 },
  ...overrides,
});

describe("analytics", () => {
  it("filters by period and groups by provider", () => {
    const records = [
      record({ provider: "codex", timestamp: "2026-01-10T12:00:00.000Z" }),
      record({ provider: "claude", timestamp: "2026-01-03T12:00:00.000Z", tokens: { total: 80 } }),
    ];
    const summary = summarize(
      records,
      [providerStatus("codex"), providerStatus("claude", { displayName: "Claude Code" })],
      "7d",
      new Date("2026-01-10T18:00:00.000Z"),
    );
    expect(summary.sessions).toBe(1);
    expect(summary.totalTokens).toBe(120);
    expect(summary.providers[0]?.label).toBe("Codex");
  });

  it("keeps unavailable totals unavailable", () => {
    const summary = summarize([record({ tokens: {} })], [], "all");
    expect(summary.sessions).toBe(1);
    expect(summary.totalTokens).toBeUndefined();
  });
});
