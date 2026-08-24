import { describe, expect, it } from "vitest";
import { buildUsageRecord, normalizeTokenUsage, type UsageRecord } from "../src/domain/usage";
import {
  collectIncrementally,
  type FileIndexEntry,
  type FileSignature,
} from "../src/providers/file-index";

function parse(content: string): UsageRecord | undefined {
  const value = JSON.parse(content) as { sessionId?: string; total?: number };
  if (!value.sessionId || value.total === undefined) return undefined;
  const tokens = normalizeTokenUsage({ totalTokens: value.total });
  if (!tokens) return undefined;
  return buildUsageRecord({
    provider: "codex",
    sessionId: value.sessionId,
    startedAt: "2026-01-10T12:00:00.000Z",
    endedAt: "2026-01-10T12:00:00.000Z",
    segments: [{ id: `${value.sessionId}-1`, timestamp: "2026-01-10T12:00:00.000Z", tokens }],
  });
}

describe("incremental file index", () => {
  it("reuses unchanged files, reparses modifications, removes missing files, and deduplicates", async () => {
    const content = new Map([
      ["/sessions/active.jsonl", '{"sessionId":"same","total":12}\n'],
      ["/archives/archive.jsonl", '{"sessionId":"same","total":10}\n'],
    ]);
    const signatures = new Map<string, FileSignature>([
      ["/sessions/active.jsonl", { size: 12, mtimeMs: 20 }],
      ["/archives/archive.jsonl", { size: 10, mtimeMs: 10 }],
    ]);
    let reads = 0;
    const collect = (files: string[], previousIndex?: readonly FileIndexEntry[]) =>
      collectIncrementally({
        provider: "codex",
        parserVersion: 1,
        files,
        previousIndex,
        parse,
        readTextFile: async (path) => {
          reads += 1;
          return content.get(path) ?? "";
        },
        getFileSignature: async (path) => signatures.get(path),
      });

    const initial = await collect([...content.keys()]);
    expect(initial.records).toHaveLength(1);
    expect(initial.records[0]?.tokens.totalTokens).toBe(12);
    expect(reads).toBe(2);

    reads = 0;
    const unchanged = await collect([...content.keys()], initial.index);
    expect(unchanged.diagnostics.reused).toBe(2);
    expect(reads).toBe(0);

    content.set("/sessions/active.jsonl", '{"sessionId":');
    signatures.set("/sessions/active.jsonl", { size: 13, mtimeMs: 25 });
    const incomplete = await collect([...content.keys()], unchanged.index);
    expect(
      incomplete.records.find((record) => record.sessionId === "same")?.tokens.totalTokens,
    ).toBe(12);
    expect(incomplete.diagnostics.issues).toContainEqual({
      stage: "skipped",
      reason: "incomplete-file",
      count: 1,
    });

    content.set("/sessions/active.jsonl", '{"sessionId":"same","total":15}\n');
    content.set("/sessions/new.jsonl", '{"sessionId":"new","total":4}\n');
    content.delete("/archives/archive.jsonl");
    signatures.set("/sessions/active.jsonl", { size: 15, mtimeMs: 30 });
    signatures.set("/sessions/new.jsonl", { size: 4, mtimeMs: 30 });
    reads = 0;
    const changed = await collect([...content.keys()], incomplete.index);
    expect(changed.records.map((record) => record.sessionId)).toEqual(["new", "same"]);
    expect(changed.records.find((record) => record.sessionId === "same")?.tokens.totalTokens).toBe(
      15,
    );
    expect(changed.index).toHaveLength(2);
    expect(reads).toBe(2);
  });

  it("classifies invalid, incomplete, unsupported, and permission failures", async () => {
    const files = ["invalid", "incomplete", "unsupported", "permission"];
    const values = new Map([
      ["invalid", "not-json\n"],
      ["incomplete", '{"sessionId":'],
      ["unsupported", "{}\n"],
    ]);
    const error = Object.assign(new Error("denied"), { code: "EACCES" });
    const result = await collectIncrementally({
      provider: "codex",
      parserVersion: 1,
      files,
      parse,
      getFileSignature: async () => ({ size: 1, mtimeMs: 1 }),
      readTextFile: async (path) => {
        if (path === "permission") throw error;
        return values.get(path) ?? "";
      },
    });
    expect(result.diagnostics).toMatchObject({
      discovered: 4,
      read: 3,
      parsed: 0,
      skipped: 2,
      failed: 2,
    });
    expect(result.diagnostics.issues.map((issue) => issue.reason).sort()).toEqual([
      "incomplete-file",
      "invalid-json",
      "permission",
      "unsupported-schema",
    ]);
  });
});
