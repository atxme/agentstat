import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CodexProvider } from "../src/providers/codex/provider";

describe("provider diagnostics", () => {
  it("keeps valid sessions when another provider file is corrupt", async () => {
    const home = await mkdtemp(join(tmpdir(), "agentstat-provider-"));
    try {
      await mkdir(join(home, "sessions"), { recursive: true });
      await writeFile(
        join(home, "sessions", "valid.jsonl"),
        [
          JSON.stringify({
            timestamp: "2026-01-01T00:00:00Z",
            type: "session_meta",
            payload: { id: "safe-session", cwd: "/private/work/safe-project" },
          }),
          JSON.stringify({
            timestamp: "2026-01-01T00:01:00Z",
            type: "event_msg",
            payload: {
              type: "token_count",
              info: { total_token_usage: { total_tokens: 12 } },
            },
          }),
          "",
        ].join("\n"),
      );
      await writeFile(join(home, "sessions", "corrupt.jsonl"), "not-json\n");
      const result = await new CodexProvider(home).collectUsage();
      expect(result.records).toHaveLength(1);
      expect(result.records[0]).toMatchObject({
        sessionId: "safe-session",
        project: "safe-project",
      });
      expect(result.records[0]).not.toHaveProperty("sourcePath");
      expect(result.status).toMatchObject({
        dataFound: true,
        compatible: true,
        available: true,
        stale: true,
        error: true,
      });
      expect(result.status.diagnostics.issues).toContainEqual({
        stage: "failed",
        reason: "invalid-json",
        count: 1,
      });

      const permission = Object.assign(new Error("denied"), { code: "EACCES" });
      const missing = Object.assign(new Error("missing"), { code: "ENOENT" });
      const degraded = await new CodexProvider(home, {
        discoveryFileSystem: {
          access: async () => Promise.reject(missing),
          readdir: async () => Promise.reject(permission),
        },
      }).collectUsage({ previousIndex: result.index });
      expect(degraded.records).toEqual(result.records);
      expect(degraded.status).toMatchObject({ stale: true, error: true, available: true });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
