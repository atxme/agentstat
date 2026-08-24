import { describe, expect, it } from "vitest";
import type { UsageProvider } from "../src/providers/provider";
import { ProviderRegistry } from "../src/providers/registry";
import { summarize } from "../src/services/analytics/analytics";
import { capabilities, usageRecord } from "./helpers";

const provider: UsageProvider = {
  id: "future-provider",
  displayName: "Future Provider",
  capabilities,
  collectUsage: async () => {
    throw new Error("not used");
  },
};

describe("provider registry", () => {
  it("creates providers generically and exposes capabilities plus disabled status", () => {
    const registry = new ProviderRegistry([
      {
        id: provider.id,
        displayName: provider.displayName,
        capabilities,
        create: () => provider,
      },
    ]);
    expect(registry.definitions()).toEqual([
      {
        id: "future-provider",
        displayName: "Future Provider",
        capabilities,
      },
    ]);
    expect(registry.createProviders(new Map())).toEqual([provider]);
    expect(
      registry.disabledStatuses(new Map([["future-provider", { enabled: false }]]))[0],
    ).toMatchObject({ id: "future-provider", enabled: false, capabilities });
  });

  it("lets analytics label a third provider without a special case", () => {
    const status = {
      ...new ProviderRegistry([
        {
          id: provider.id,
          displayName: provider.displayName,
          capabilities,
          create: () => provider,
        },
      ]).disabledStatuses(new Map([["future-provider", { enabled: false }]]))[0]!,
      enabled: true,
      available: true,
      recordCount: 1,
    };
    const summary = summarize([usageRecord("future-provider")], [status], "all");
    expect(summary.providers[0]?.label).toBe("Future Provider");
  });
});
