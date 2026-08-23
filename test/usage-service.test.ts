import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CollectionResult, UsageProvider } from "../src/providers/provider";
import { ProviderRegistry } from "../src/providers/registry";
import { UsageCache } from "../src/services/storage/cache";
import { UsageService } from "../src/services/usage-service";
import { capabilities, providerStatus, usageRecord } from "./helpers";

function result(sessionId = "session-1"): CollectionResult {
  const record = usageRecord("fake", sessionId);
  return {
    records: [record],
    index: [],
    status: providerStatus("fake", { displayName: "Fake", capabilities }),
  };
}

function registry(factory: () => UsageProvider): ProviderRegistry {
  return new ProviderRegistry([
    {
      id: "fake",
      displayName: "Fake",
      capabilities,
      create: factory,
    },
  ]);
}

describe("usage service lifecycle", () => {
  it("preserves the last valid snapshot and marks it stale after a provider failure", async () => {
    const directory = await mkdtemp(join(tmpdir(), "agentstat-service-"));
    let shouldFail = false;
    const provider: UsageProvider = {
      id: "fake",
      displayName: "Fake",
      capabilities,
      collectUsage: async () => {
        if (shouldFail) throw new Error("temporary failure with /private/path");
        return result();
      },
    };
    const messages: string[] = [];
    const service = new UsageService(
      registry(() => provider),
      new UsageCache(directory),
      (message) => messages.push(message),
    );
    try {
      await service.refresh();
      const lastSuccessAt = service.getStatuses()[0]?.lastSuccessAt;
      shouldFail = true;
      await service.refresh();
      expect(service.summary("all").sessions).toBe(1);
      expect(service.getStatuses()[0]).toMatchObject({
        stale: true,
        error: true,
        available: true,
        recordCount: 1,
        lastSuccessAt,
      });
      expect(messages.join(" ")).not.toContain("/private/path");
    } finally {
      service.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("coalesces concurrent refresh requests", async () => {
    const directory = await mkdtemp(join(tmpdir(), "agentstat-service-"));
    let collectCount = 0;
    let release: ((value: CollectionResult) => void) | undefined;
    const provider: UsageProvider = {
      id: "fake",
      displayName: "Fake",
      capabilities,
      collectUsage: () => {
        collectCount += 1;
        return new Promise((resolve) => {
          release = resolve;
        });
      },
    };
    const service = new UsageService(
      registry(() => provider),
      new UsageCache(directory),
      () => {},
    );
    try {
      const first = service.refresh();
      const second = service.refresh();
      expect(second).toBe(first);
      expect(service.getState().refreshState).toBe("loading");
      release?.(result());
      await Promise.all([first, second]);
      expect(collectCount).toBe(1);
      expect(service.getState().refreshState).toBe("success");
    } finally {
      service.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("cancels an in-flight provider collection when disposed", async () => {
    const directory = await mkdtemp(join(tmpdir(), "agentstat-service-"));
    let aborted = false;
    const provider: UsageProvider = {
      id: "fake",
      displayName: "Fake",
      capabilities,
      collectUsage: ({ signal } = {}) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            aborted = true;
            const error = new Error("cancelled");
            error.name = "AbortError";
            reject(error);
          });
        }),
    };
    const service = new UsageService(
      registry(() => provider),
      new UsageCache(directory),
      () => {},
    );
    try {
      const refresh = service.refresh();
      service.dispose();
      await refresh;
      expect(aborted).toBe(true);
      expect(service.getState().refreshState).toBe("idle");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
