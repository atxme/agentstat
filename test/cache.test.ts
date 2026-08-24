import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CACHE_SCHEMA_VERSION, UsageCache } from "../src/services/storage/cache";
import { providerSnapshot, usageRecord } from "./helpers";

async function temporaryDirectory(): Promise<string> {
  return mkdtemp(join(tmpdir(), "agentstat-cache-"));
}

describe("usage cache", () => {
  it("recovers from corruption and supports explicit removal", async () => {
    const directory = await temporaryDirectory();
    try {
      const cache = new UsageCache(directory);
      await writeFile(join(directory, "usage-cache.json"), "broken", "utf8");
      expect(await cache.read()).toMatchObject({ snapshots: [], corrupted: true });
      await cache.clear();
      await expect(readFile(join(directory, "usage-cache.json"), "utf8")).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("validates data, exposes updatedAt, and strips source paths", async () => {
    const directory = await temporaryDirectory();
    try {
      const now = () => new Date("2026-02-01T10:00:00.000Z");
      const cache = new UsageCache(directory, now);
      const record = {
        ...usageRecord(),
        project: "/private/work/sample-project",
        sourcePath: "/private/provider/session.jsonl",
      };
      await cache.write([providerSnapshot("codex", record)]);
      const raw = await readFile(join(directory, "usage-cache.json"), "utf8");
      expect(raw).not.toContain("sourcePath");
      expect(raw).not.toContain("/private/");
      const cached = await cache.read();
      expect(cached.updatedAt).toBe("2026-02-01T10:00:00.000Z");
      expect(cached.snapshots[0]?.records[0]?.project).toBe("sample-project");
      expect(cached.corrupted).toBe(false);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("migrates version 1 and serializes concurrent atomic writes", async () => {
    const directory = await temporaryDirectory();
    try {
      const cache = new UsageCache(directory, () => new Date("2026-02-02T10:00:00.000Z"));
      await writeFile(
        join(directory, "usage-cache.json"),
        JSON.stringify({
          version: 1,
          updatedAt: "2026-01-01T00:00:00.000Z",
          records: [
            { ...usageRecord(), project: "C:\\private\\safe-project", sourcePath: "secret" },
          ],
          statuses: [
            {
              provider: "codex",
              displayName: "Codex",
              detected: true,
              available: true,
              message: "Cached",
              recordCount: 1,
            },
          ],
        }),
        "utf8",
      );
      const migrated = await cache.read();
      expect(migrated.migrated).toBe(true);
      expect(migrated.snapshots[0]?.records[0]?.project).toBe("safe-project");

      const second = providerSnapshot("codex", usageRecord("codex", "session-2"));
      const third = providerSnapshot("codex", usageRecord("codex", "session-3"));
      await Promise.all([cache.write([second]), cache.write([third])]);
      expect((await cache.read()).snapshots[0]?.records[0]?.sessionId).toBe("session-3");
      const parsed = JSON.parse(await readFile(join(directory, "usage-cache.json"), "utf8")) as {
        schemaVersion: number;
      };
      expect(parsed.schemaVersion).toBe(CACHE_SCHEMA_VERSION);
      expect((await readdir(directory)).filter((name) => name.includes(".tmp-"))).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("rejects structurally invalid version 2 data", async () => {
    const directory = await temporaryDirectory();
    try {
      const cache = new UsageCache(directory);
      await writeFile(
        join(directory, "usage-cache.json"),
        JSON.stringify({
          schemaVersion: CACHE_SCHEMA_VERSION,
          updatedAt: "2026-01-01T00:00:00.000Z",
          providers: [{ id: "codex", records: "not-an-array" }],
        }),
        "utf8",
      );
      expect(await cache.read()).toMatchObject({ corrupted: true, snapshots: [] });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
