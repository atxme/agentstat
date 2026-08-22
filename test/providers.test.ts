import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseClaudeSession } from "../src/providers/claude/parser";
import { parseCodexRollout } from "../src/providers/codex/parser";

describe("provider parsers", () => {
  it("normalizes Codex cumulative token_count events", async () => {
    const fixture = await readFile(resolve("test/fixtures/codex-rollout.jsonl"), "utf8");
    const record = parseCodexRollout(fixture, "/tmp/rollout-test.jsonl");
    expect(record).toMatchObject({
      provider: "codex",
      sessionId: "codex-session-1",
      model: "gpt-5-codex",
      project: "C:\\work\\sample-project",
      tokens: { input: 160, output: 35, cached: 15, total: 210 },
      requestCount: 2,
      durationMs: 300000,
    });
  });

  it("deduplicates streamed Claude assistant messages", async () => {
    const fixture = await readFile(resolve("test/fixtures/claude-session.jsonl"), "utf8");
    const record = parseClaudeSession(fixture, "/tmp/projects/sample/claude-session-1.jsonl");
    expect(record).toMatchObject({
      provider: "claude",
      sessionId: "claude-session-1",
      model: "claude-sonnet-4",
      tokens: { input: 200, output: 50, cached: 35, total: 285 },
      requestCount: 2,
      durationMs: 240000,
    });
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
