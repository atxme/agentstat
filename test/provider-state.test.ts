import { describe, expect, it } from "vitest";
import type { ProviderStatus } from "../src/domain/usage";
import {
  providerGuidance,
  providerStateKind,
  providerTone,
} from "../src/views/shared/provider-state";

const status = (overrides: Partial<ProviderStatus>): ProviderStatus => ({
  provider: "codex",
  displayName: "Codex",
  detected: true,
  available: true,
  message: "2 local session files found",
  recordCount: 2,
  ...overrides,
});

describe("provider state", () => {
  it("derives a state from the current boolean contract", () => {
    expect(providerStateKind(status({}))).toBe("ok");
    expect(providerStateKind(status({ recordCount: 0 }))).toBe("no-records");
    expect(providerStateKind(status({ available: false, recordCount: 0 }))).toBe(
      "detected-no-data",
    );
    expect(providerStateKind(status({ detected: false, available: false, recordCount: 0 }))).toBe(
      "not-detected",
    );
  });

  it("prefers a structured state published by the provider layer", () => {
    const declared = { ...status({}), kind: "permission-denied" } as ProviderStatus;
    expect(providerStateKind(declared)).toBe("permission-denied");
    expect(providerTone("permission-denied")).toBe("error");
  });

  it("ignores an unknown structured state", () => {
    const declared = { ...status({}), state: "nonsense" } as ProviderStatus;
    expect(providerStateKind(declared)).toBe("ok");
  });

  it("offers guidance for every degraded state", () => {
    for (const kind of [
      "not-detected",
      "detected-no-data",
      "no-records",
      "unsupported-format",
      "permission-denied",
      "error",
    ] as const) {
      expect(providerGuidance(kind, "Codex")).toBeTruthy();
    }
    expect(providerGuidance("ok", "Codex")).toBeUndefined();
  });
});
