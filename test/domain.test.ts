import { describe, expect, it } from "vitest";
import {
  aggregateTokenUsage,
  buildUsageRecord,
  deduplicateUsageRecords,
  normalizeTokenUsage,
} from "../src/domain/usage";

describe("normalized usage domain", () => {
  it("keeps provider totals authoritative without adding cached or reasoning subsets", () => {
    expect(
      normalizeTokenUsage({
        inputTokens: 100,
        outputTokens: 20,
        cachedTokens: 40,
        reasoningTokens: 10,
        totalTokens: 120,
      }),
    ).toEqual({
      inputTokens: 100,
      outputTokens: 20,
      cachedTokens: 40,
      reasoningTokens: 10,
      totalTokens: 120,
      totalSource: "provider",
      completeness: "complete",
    });
  });

  it("derives totals only from inclusive input and output", () => {
    expect(
      normalizeTokenUsage({
        inputTokens: 100,
        outputTokens: 20,
        cachedTokens: 40,
        reasoningTokens: 10,
      }),
    ).toMatchObject({
      totalTokens: 120,
      totalSource: "derived",
      completeness: "complete",
    });
  });

  it("preserves partial, absent, conflicting, and known-zero metrics", () => {
    expect(normalizeTokenUsage({ inputTokens: 12 })).toMatchObject({
      inputTokens: 12,
      totalSource: "unknown",
      completeness: "partial",
    });
    expect(normalizeTokenUsage({})).toBeUndefined();
    expect(
      normalizeTokenUsage({ inputTokens: 10, outputTokens: 5, totalTokens: 20 }),
    ).toMatchObject({ totalTokens: 20, totalSource: "provider", completeness: "partial" });
    expect(normalizeTokenUsage({ inputTokens: 0, outputTokens: 0 })).toMatchObject({
      totalTokens: 0,
      totalSource: "derived",
      completeness: "complete",
    });
  });

  it("does not turn a missing segment metric into zero during aggregation", () => {
    const complete = normalizeTokenUsage({ inputTokens: 10, outputTokens: 2 });
    const partial = normalizeTokenUsage({ inputTokens: 4 });
    expect(complete).toBeDefined();
    expect(partial).toBeDefined();
    expect(aggregateTokenUsage([complete!, partial!])).toMatchObject({
      inputTokens: 14,
      outputTokens: undefined,
      totalTokens: undefined,
      totalSource: "unknown",
      completeness: "partial",
    });
  });

  it("merges copied sessions by provider, session, and stable segment id", () => {
    const tokens = normalizeTokenUsage({ inputTokens: 10, outputTokens: 2 });
    expect(tokens).toBeDefined();
    const first = buildUsageRecord({
      provider: "codex",
      sessionId: "session-1",
      startedAt: "2026-01-01T10:00:00.000Z",
      endedAt: "2026-01-01T10:01:00.000Z",
      project: "sample",
      segments: [
        {
          id: "event:stable",
          timestamp: "2026-01-01T10:01:00.000Z",
          model: "model-a",
          tokens: tokens!,
        },
      ],
      sourcePath: "/active/session.jsonl",
    });
    const archived = buildUsageRecord({
      provider: "codex",
      sessionId: "session-1",
      startedAt: "2026-01-01T10:00:00.000Z",
      endedAt: "2026-01-01T10:01:00.000Z",
      project: "sample",
      segments: [
        {
          id: "event:stable",
          timestamp: "2026-01-01T10:01:00.000Z",
          model: "model-a",
          tokens: tokens!,
        },
      ],
      sourcePath: "/archive/session.jsonl",
    });
    expect(first).toBeDefined();
    expect(archived).toBeDefined();

    const records = deduplicateUsageRecords([first!, archived!]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ requestCount: 1, tokens: { totalTokens: 12 } });
    expect(records[0]?.segments).toHaveLength(1);
  });
});
