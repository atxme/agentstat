import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildUsageRecord,
  normalizeTokenUsage,
  type ProviderId,
  type TokenUsage,
  type UsageRecord,
} from "../src/domain/usage";
import { periodStart, summarize } from "../src/services/analytics/analytics";
import { providerStatus } from "./helpers";

const originalTimezone = process.env.TZ;

interface SegmentInput {
  id: string;
  timestamp: string;
  model?: string;
  tokens: TokenUsage;
}

function tokens(inputTokens: number, outputTokens: number): TokenUsage {
  const usage = normalizeTokenUsage({ inputTokens, outputTokens });
  if (!usage) throw new Error("Expected normalized token usage");
  return usage;
}

function partialTokens(inputTokens: number): TokenUsage {
  const usage = normalizeTokenUsage({ inputTokens });
  if (!usage) throw new Error("Expected partial token usage");
  return usage;
}

function record(input: {
  provider?: ProviderId;
  sessionId: string;
  project?: string;
  startedAt: string;
  endedAt: string;
  segments: SegmentInput[];
  sourcePath?: string;
}): UsageRecord {
  const built = buildUsageRecord({
    provider: input.provider ?? "codex",
    sessionId: input.sessionId,
    project: input.project,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    segments: input.segments,
    sourcePath: input.sourcePath,
  });
  if (!built) throw new Error("Expected a usage record");
  return built;
}

describe.sequential("analytics", () => {
  beforeAll(() => {
    process.env.TZ = "Europe/Paris";
  });

  afterAll(() => {
    process.env.TZ = originalTimezone;
  });

  it("filters by local periods and aggregates provider, model, project, and session", () => {
    const records = [
      record({
        sessionId: "included",
        project: "sample",
        startedAt: "2026-01-10T11:00:00.000Z",
        endedAt: "2026-01-10T12:00:00.000Z",
        segments: [
          {
            id: "event:included",
            timestamp: "2026-01-10T12:00:00.000Z",
            model: "gpt-a",
            tokens: tokens(100, 20),
          },
        ],
      }),
      record({
        provider: "claude",
        sessionId: "excluded",
        startedAt: "2026-01-03T12:00:00.000Z",
        endedAt: "2026-01-03T12:00:00.000Z",
        segments: [
          {
            id: "message:excluded",
            timestamp: "2026-01-03T12:00:00.000Z",
            model: "claude-a",
            tokens: tokens(70, 10),
          },
        ],
      }),
    ];
    const summary = summarize(
      records,
      [providerStatus("codex")],
      "7d",
      new Date("2026-01-10T18:00:00.000Z"),
    );
    expect(summary).toMatchObject({
      sessions: 1,
      requests: 1,
      totalTokens: 120,
      knownTotalTokens: 120,
      tokenCompleteness: "complete",
      providerCount: 1,
    });
    expect(summary.providers[0]).toMatchObject({ label: "Codex", totalTokens: 120 });
    expect(summary.models[0]).toMatchObject({ label: "gpt-a", totalTokens: 120 });
    expect(summary.projects[0]).toMatchObject({ label: "sample", totalTokens: 120 });
    expect(summary.sessionUsage[0]).toMatchObject({ label: "included", totalTokens: 120 });
  });

  it("distinguishes exact totals, known lower bounds, and partial data", () => {
    const usageRecord = record({
      sessionId: "partial",
      startedAt: "2026-01-10T10:00:00.000Z",
      endedAt: "2026-01-10T11:00:00.000Z",
      segments: [
        {
          id: "known",
          timestamp: "2026-01-10T10:00:00.000Z",
          tokens: tokens(100, 20),
        },
        {
          id: "unknown",
          timestamp: "2026-01-10T11:00:00.000Z",
          tokens: partialTokens(40),
        },
      ],
    });
    const summary = summarize([usageRecord], [], "all", new Date("2026-01-10T12:00:00Z"));
    expect(summary).toMatchObject({
      totalTokens: undefined,
      knownTotalTokens: 120,
      tokenCompleteness: "partial",
    });
    expect(summary.daily[0]).toMatchObject({
      day: "2026-01-10",
      totalTokens: undefined,
      knownTotalTokens: 120,
      tokenCompleteness: "partial",
    });
    expect(summary.providers[0]?.percent).toBeUndefined();
  });

  it("uses local midnight, excludes future events, and keeps partial session duration", () => {
    const usageRecord = record({
      sessionId: "boundary",
      startedAt: "2026-03-29T21:59:00.000Z",
      endedAt: "2026-03-30T10:01:00.000Z",
      segments: [
        {
          id: "previous-day",
          timestamp: "2026-03-29T21:59:00.000Z",
          tokens: tokens(10, 1),
        },
        {
          id: "today",
          timestamp: "2026-03-29T22:01:00.000Z",
          tokens: tokens(20, 2),
        },
        {
          id: "future",
          timestamp: "2026-03-30T10:01:00.000Z",
          tokens: tokens(30, 3),
        },
      ],
    });
    const summary = summarize([usageRecord], [], "today", new Date("2026-03-30T10:00:00.000Z"));
    expect(summary).toMatchObject({
      sessions: 1,
      requests: 1,
      totalTokens: 22,
      durationCompleteness: "partial",
    });
    expect(summary.durationMs).toBeUndefined();
    expect(summary.daily).toEqual([
      {
        day: "2026-03-30",
        sessions: 1,
        totalTokens: 22,
        knownTotalTokens: 22,
        tokenCompleteness: "complete",
      },
    ]);
  });

  it("fills local days across DST without fabricating unknown usage", () => {
    const usageRecord = record({
      sessionId: "dst",
      startedAt: "2026-03-28T23:30:00.000Z",
      endedAt: "2026-03-29T22:30:00.000Z",
      segments: [
        {
          id: "spring-before",
          timestamp: "2026-03-28T23:30:00.000Z",
          tokens: tokens(10, 1),
        },
        {
          id: "spring-after",
          timestamp: "2026-03-29T22:30:00.000Z",
          tokens: partialTokens(5),
        },
      ],
    });
    const summary = summarize([usageRecord], [], "7d", new Date("2026-03-30T10:00:00.000Z"));
    expect(summary.daily.map((day) => day.day)).toEqual([
      "2026-03-24",
      "2026-03-25",
      "2026-03-26",
      "2026-03-27",
      "2026-03-28",
      "2026-03-29",
      "2026-03-30",
    ]);
    expect(summary.daily[0]).toMatchObject({
      sessions: 0,
      totalTokens: 0,
      tokenCompleteness: "complete",
    });
    expect(summary.daily[5]).toMatchObject({ day: "2026-03-29", totalTokens: 11 });
    expect(summary.daily[6]).toMatchObject({
      day: "2026-03-30",
      totalTokens: undefined,
      knownTotalTokens: undefined,
      tokenCompleteness: "partial",
    });
  });

  it("attributes a cross-midnight multi-model session to each local day and model", () => {
    const usageRecord = record({
      provider: "claude",
      sessionId: "multi-model",
      project: "sample",
      startedAt: "2026-01-01T22:59:00.000Z",
      endedAt: "2026-01-01T23:01:00.000Z",
      segments: [
        {
          id: "first",
          timestamp: "2026-01-01T22:59:00.000Z",
          model: "claude-a",
          tokens: tokens(10, 2),
        },
        {
          id: "second",
          timestamp: "2026-01-01T23:01:00.000Z",
          model: "claude-b",
          tokens: tokens(20, 3),
        },
      ],
    });
    const summary = summarize([usageRecord], [], "all", new Date("2026-01-02T12:00:00.000Z"));
    expect(summary.sessions).toBe(1);
    expect(summary.daily.map((day) => [day.day, day.totalTokens])).toEqual([
      ["2026-01-01", 12],
      ["2026-01-02", 23],
    ]);
    expect(summary.models.map((model) => [model.label, model.totalTokens])).toEqual([
      ["claude-b", 23],
      ["claude-a", 12],
    ]);
    expect(summary.projects[0]).toMatchObject({ label: "sample", sessions: 1, totalTokens: 35 });
    expect(summary.sessionUsage[0]).toMatchObject({
      label: "multi-model",
      sessions: 1,
      totalTokens: 35,
    });
  });

  it("deduplicates copied records before aggregating", () => {
    const first = record({
      sessionId: "copied",
      startedAt: "2026-01-01T10:00:00.000Z",
      endedAt: "2026-01-01T10:00:00.000Z",
      sourcePath: "/active/copied.jsonl",
      segments: [
        {
          id: "stable-event",
          timestamp: "2026-01-01T10:00:00.000Z",
          tokens: tokens(10, 2),
        },
      ],
    });
    const archived = record({
      sessionId: "copied",
      startedAt: "2026-01-01T10:00:00.000Z",
      endedAt: "2026-01-01T10:00:00.000Z",
      sourcePath: "/archive/copied.jsonl",
      segments: first.segments,
    });
    const summary = summarize([first, archived], [], "all", new Date("2026-01-01T12:00:00.000Z"));
    expect(summary).toMatchObject({ sessions: 1, requests: 1, totalTokens: 12 });
  });

  it("uses DST-aware local period starts", () => {
    expect(periodStart("today", new Date("2026-03-30T10:00:00.000Z"))).toBe(
      new Date("2026-03-29T22:00:00.000Z").getTime(),
    );
    expect(periodStart("7d", new Date("2026-03-30T10:00:00.000Z"))).toBe(
      new Date("2026-03-23T23:00:00.000Z").getTime(),
    );
  });
});
