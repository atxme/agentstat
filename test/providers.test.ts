import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { deduplicateUsageRecords } from "../src/domain/usage";
import { parseClaudeSession } from "../src/providers/claude/parser";
import { parseCodexRollout } from "../src/providers/codex/parser";

describe("provider parsers", () => {
  it("normalizes Codex cumulative and per-request usage without counting subsets twice", async () => {
    const fixture = await readFile(resolve("test/fixtures/codex-rollout.jsonl"), "utf8");
    const record = parseCodexRollout(fixture, "/tmp/rollout-test.jsonl");
    expect(record).toMatchObject({
      provider: "codex",
      sessionId: "codex-session-1",
      startedAt: "2026-01-10T09:00:00.000Z",
      endedAt: "2026-01-10T09:05:00.000Z",
      model: "gpt-5-codex",
      project: "C:\\work\\sample-project",
      tokens: {
        inputTokens: 160,
        outputTokens: 35,
        cachedTokens: 15,
        totalTokens: 195,
        totalSource: "provider",
        completeness: "complete",
      },
      requestCount: 2,
      durationMs: 300000,
    });
    expect(record?.segments.map((segment) => segment.tokens.totalTokens)).toEqual([120, 75]);
  });

  it("parses old Codex last-usage fields and derives only input plus output", async () => {
    const fixture = await readFile(resolve("test/fixtures/codex-last-usage.jsonl"), "utf8");
    const record = parseCodexRollout(fixture, "/tmp/rollout-legacy.jsonl");
    expect(record).toMatchObject({
      sessionId: "codex-legacy-session",
      model: "gpt-legacy",
      tokens: {
        inputTokens: 15,
        outputTokens: 5,
        cachedTokens: 7,
        reasoningTokens: 3,
        totalTokens: 20,
      },
      requestCount: 2,
    });
    expect(record?.segments.map((segment) => segment.tokens.totalSource)).toEqual([
      "derived",
      "derived",
    ]);
  });

  it("derives Codex deltas from cumulative-only snapshots", () => {
    const record = parseCodexRollout(
      [
        '{"timestamp":"2026-01-01T10:00:00Z","type":"session_meta","payload":{"id":"cumulative","model":"gpt-a"}}',
        '{"timestamp":"2026-01-01T10:01:00Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":10,"output_tokens":2,"total_tokens":12}}}}',
        '{"timestamp":"2026-01-01T10:02:00Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":20,"output_tokens":5,"total_tokens":25}}}}',
      ].join("\n"),
      "/tmp/cumulative.jsonl",
    );
    expect(record?.segments.map((segment) => segment.tokens.totalTokens)).toEqual([12, 13]);
    expect(record?.tokens.totalTokens).toBe(25);
  });

  it("ignores repeated Codex last usage when cumulative usage did not advance", () => {
    const record = parseCodexRollout(
      [
        '{"timestamp":"2026-01-01T10:00:00Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":10,"output_tokens":2,"total_tokens":12},"last_token_usage":{"input_tokens":10,"output_tokens":2,"total_tokens":12}}}}',
        '{"timestamp":"2026-01-01T10:01:00Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":10,"output_tokens":2,"total_tokens":12},"last_token_usage":{"input_tokens":10,"output_tokens":2,"total_tokens":12}}}}',
      ].join("\n"),
      "/tmp/repeated.jsonl",
    );
    expect(record).toMatchObject({ requestCount: 1, tokens: { totalTokens: 12 } });
    expect(record?.segments).toHaveLength(1);
  });

  it("keeps partial Codex usage when its total cannot be determined", () => {
    const record = parseCodexRollout(
      '{"timestamp":"2026-01-01T10:00:00Z","type":"token_count","payload":{"lastUsage":{"inputTokens":10}}}',
      "/tmp/partial.jsonl",
    );
    expect(record).toMatchObject({
      tokens: {
        inputTokens: 10,
        totalTokens: undefined,
        totalSource: "unknown",
        completeness: "partial",
      },
    });
  });

  it("normalizes Claude cached input and deduplicates streamed messages", async () => {
    const fixture = await readFile(resolve("test/fixtures/claude-session.jsonl"), "utf8");
    const record = parseClaudeSession(fixture, "/tmp/projects/sample/claude-session-1.jsonl");
    expect(record).toMatchObject({
      provider: "claude",
      sessionId: "claude-session-1",
      startedAt: "2026-01-11T10:00:00.000Z",
      endedAt: "2026-01-11T10:04:00.000Z",
      model: "claude-sonnet-4",
      project: "C:\\work\\sample-project",
      tokens: {
        inputTokens: 235,
        outputTokens: 50,
        cachedTokens: 35,
        totalTokens: 285,
        totalSource: "derived",
      },
      requestCount: 2,
      durationMs: 240000,
    });
    expect(record?.segments).toHaveLength(2);
  });

  it("keeps Claude totals unknown when cache fields are absent", () => {
    const record = parseClaudeSession(
      '{"type":"assistant","sessionId":"partial","timestamp":"2026-01-01T10:00:00Z","message":{"id":"m1","model":"claude-a","usage":{"input_tokens":10,"output_tokens":2}}}',
      "/tmp/partial.jsonl",
    );
    expect(record).toMatchObject({
      tokens: {
        inputTokens: undefined,
        outputTokens: 2,
        cachedTokens: undefined,
        totalTokens: undefined,
        totalSource: "unknown",
        completeness: "partial",
      },
    });
  });

  it("keeps multiple models on their timestamped segments", () => {
    const record = parseClaudeSession(
      [
        '{"type":"user","sessionId":"multi","timestamp":"2026-01-01T23:59:00Z"}',
        '{"type":"assistant","sessionId":"multi","timestamp":"2026-01-01T23:59:30Z","message":{"id":"m1","model":"claude-a","usage":{"input_tokens":10,"output_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":0}}}',
        '{"type":"assistant","sessionId":"multi","timestamp":"2026-01-02T00:01:00Z","message":{"id":"m2","model":"claude-b","usage":{"input_tokens":20,"output_tokens":3,"cache_creation_input_tokens":0,"cache_read_input_tokens":0}}}',
      ].join("\n"),
      "/tmp/projects/sample/multi.jsonl",
    );
    expect(record?.model).toBeUndefined();
    expect(record?.segments.map((segment) => segment.model)).toEqual(["claude-a", "claude-b"]);
    expect(record).toMatchObject({
      startedAt: "2026-01-01T23:59:00.000Z",
      endedAt: "2026-01-02T00:01:00.000Z",
      tokens: { totalTokens: 35 },
    });
  });

  it("deduplicates active and archived copies independently of their paths", async () => {
    const fixture = await readFile(resolve("test/fixtures/codex-rollout.jsonl"), "utf8");
    const active = parseCodexRollout(fixture, "/active/rollout-copy.jsonl");
    const archived = parseCodexRollout(fixture, "/archived/rollout-copy.jsonl");
    expect(active).toBeDefined();
    expect(archived).toBeDefined();
    const records = deduplicateUsageRecords([active!, archived!]);
    expect(records).toHaveLength(1);
    expect(records[0]?.segments).toHaveLength(2);
    expect(records[0]?.tokens.totalTokens).toBe(195);
  });

  it("skips malformed and metric-free records", () => {
    expect(parseCodexRollout("not json\n{}\n", "/tmp/rollout-bad.jsonl")).toBeUndefined();
    expect(
      parseClaudeSession(
        '{"type":"user","timestamp":"2026-01-01T00:00:00Z"}',
        "/tmp/session.jsonl",
      ),
    ).toBeUndefined();
  });
});
