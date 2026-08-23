import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { discoverClaudeSources } from "../src/providers/claude/discovery";
import { discoverCodexSources } from "../src/providers/codex/discovery";

function fileError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

describe("provider discovery", () => {
  it("finds Codex sessions and archives deterministically", async () => {
    const home = await mkdtemp(join(tmpdir(), "agentstat-codex-discovery-"));
    try {
      await mkdir(join(home, "sessions", "2026", "01"), { recursive: true });
      await mkdir(join(home, "archived_sessions"), { recursive: true });
      await writeFile(join(home, "sessions", "2026", "01", "b.jsonl"), "{}\n");
      await writeFile(join(home, "archived_sessions", "a.jsonl"), "{}\n");
      const sources = await discoverCodexSources(home);
      expect(sources.files.map((path) => path.split(/[\\/]/).at(-1))).toEqual([
        "a.jsonl",
        "b.jsonl",
      ]);
      expect(sources.diagnostics.failed).toBe(0);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("does not recurse into Claude subagent directories", async () => {
    const config = await mkdtemp(join(tmpdir(), "agentstat-claude-discovery-"));
    try {
      await mkdir(join(config, "projects", "sample", "subagents"), { recursive: true });
      await writeFile(join(config, "projects", "sample", "session.jsonl"), "{}\n");
      await writeFile(join(config, "projects", "sample", "subagents", "child.jsonl"), "{}\n");
      const sources = await discoverClaudeSources(config);
      expect(sources.files).toHaveLength(1);
      expect(sources.files[0]).toMatch(/session\.jsonl$/);
    } finally {
      await rm(config, { recursive: true, force: true });
    }
  });

  it("reports simulated discovery permission failures", async () => {
    const sources = await discoverCodexSources("/configured/codex", {
      access: async () => Promise.reject(fileError("ENOENT")),
      readdir: async () => Promise.reject(fileError("EACCES")),
    });
    expect(sources.files).toEqual([]);
    expect(sources.diagnostics).toMatchObject({ failed: 2 });
    expect(sources.diagnostics.issues).toContainEqual({
      stage: "failed",
      reason: "permission",
      count: 2,
    });
  });
});
