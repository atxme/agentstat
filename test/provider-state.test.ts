import { describe, expect, it } from "vitest";
import { addIssue, emptyDiagnostics } from "../src/providers/diagnostics";
import type { DiagnosticReason } from "../src/providers/diagnostics";
import type { ProviderStatus } from "../src/providers/provider";
import {
  describeDiagnostics,
  providerGuidance,
  providerStateKind,
  providerTone,
  unsupportedMetrics,
} from "../src/views/shared/provider-state";
import { capabilities, providerStatus } from "./helpers";

const withIssue = (reason: DiagnosticReason, overrides: Partial<ProviderStatus> = {}) => {
  const diagnostics = { ...emptyDiagnostics(), discovered: 3, read: 2, parsed: 2 };
  addIssue(diagnostics, "failed", reason);
  return providerStatus("codex", { diagnostics, ...overrides });
};

describe("provider state", () => {
  it("reads the structured state the provider layer publishes", () => {
    expect(providerStateKind(providerStatus("codex"))).toBe("ok");
    expect(providerStateKind(providerStatus("codex", { enabled: false }))).toBe("disabled");
    expect(providerStateKind(providerStatus("codex", { detected: false }))).toBe("not-detected");
    expect(providerStateKind(providerStatus("codex", { dataFound: false }))).toBe(
      "detected-no-data",
    );
    expect(providerStateKind(providerStatus("codex", { compatible: false }))).toBe(
      "unsupported-format",
    );
    expect(providerStateKind(providerStatus("codex", { recordCount: 0 }))).toBe("no-records");
    expect(providerStateKind(providerStatus("codex", { stale: true }))).toBe("partial");
  });

  it("separates a permission failure from any other read failure", () => {
    expect(providerStateKind(withIssue("permission", { error: true }))).toBe("permission-denied");
    expect(providerStateKind(withIssue("read-error", { error: true }))).toBe("error");
    expect(providerTone("permission-denied")).toBe("error");
    expect(providerTone("error")).toBe("error");
  });

  it("surfaces a partial permission or schema problem even without a hard failure", () => {
    expect(providerStateKind(withIssue("permission"))).toBe("permission-denied");
    expect(providerStateKind(withIssue("unsupported-schema"))).toBe("unsupported-format");
  });

  it("reports a disabled source as a choice, not as a degradation", () => {
    expect(providerTone("disabled")).toBe("muted");
    expect(providerGuidance("disabled", "Codex")).toContain("turned off in settings");
  });

  it("prefers the failure over the data it left behind", () => {
    // A failed refresh that still has a usable snapshot must not read as healthy.
    const status = withIssue("permission", { error: true, recordCount: 12, stale: true });
    expect(providerStateKind(status)).toBe("permission-denied");
  });

  it("offers guidance for every degraded state", () => {
    for (const kind of [
      "disabled",
      "not-detected",
      "detected-no-data",
      "no-records",
      "unsupported-format",
      "permission-denied",
      "error",
      "partial",
    ] as const) {
      expect(providerGuidance(kind, "Codex")).toBeTruthy();
    }
    expect(providerGuidance("ok", "Codex")).toBeUndefined();
  });
});

describe("collection provenance", () => {
  it("summarizes what was discovered, reused and rejected", () => {
    const diagnostics = { ...emptyDiagnostics(), discovered: 10, read: 4, parsed: 4, reused: 6 };
    addIssue(diagnostics, "skipped", "invalid-json", 2);
    expect(describeDiagnostics(diagnostics)).toBe(
      "10 files · 6 unchanged · 4 parsed · 2 skipped (invalid JSON x2)",
    );
  });

  it("says nothing when no file was discovered", () => {
    expect(describeDiagnostics(emptyDiagnostics())).toBeUndefined();
  });

  it("names the metrics a provider cannot report", () => {
    expect(unsupportedMetrics(capabilities)).toEqual([
      "cached tokens",
      "reasoning tokens",
      "duration",
    ]);
    expect(
      unsupportedMetrics({
        tokens: true,
        cachedTokens: true,
        reasoningTokens: true,
        models: true,
        duration: true,
        projects: true,
      }),
    ).toEqual([]);
  });
});
