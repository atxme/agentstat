import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { UsageCache } from "../src/services/storage/cache";

describe("usage cache", () => {
  it("recovers from corruption without touching provider data", async () => {
    const directory = await mkdtemp(join(tmpdir(), "agentstat-cache-"));
    try {
      const cache = new UsageCache(directory);
      await cache.write([], []);
      await (
        await import("node:fs/promises")
      ).writeFile(join(directory, "usage-cache.json"), "broken", "utf8");
      expect(await cache.read()).toEqual({ records: [], statuses: [] });
      await cache.clear();
      await expect(readFile(join(directory, "usage-cache.json"), "utf8")).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("discards legacy cache records that do not contain normalized segments", async () => {
    const directory = await mkdtemp(join(tmpdir(), "agentstat-cache-"));
    try {
      const cache = new UsageCache(directory);
      await writeFile(
        join(directory, "usage-cache.json"),
        JSON.stringify({
          version: 1,
          updatedAt: new Date().toISOString(),
          records: [{}],
          statuses: [],
        }),
        "utf8",
      );
      expect(await cache.read()).toEqual({ records: [], statuses: [] });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
