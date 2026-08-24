import type { ProviderId, UsageRecord } from "../src/domain/usage";
import { record, segment } from "./helpers/usage";
import { addIssue, emptyDiagnostics } from "../src/providers/diagnostics";
import type { DiagnosticReason } from "../src/providers/diagnostics";
import type { ProviderCapabilities, ProviderStatus } from "../src/providers/provider";
import type { ProviderSnapshot } from "../src/services/storage/cache";

export const capabilities: ProviderCapabilities = {
  tokens: true,
  cachedTokens: false,
  reasoningTokens: false,
  models: true,
  duration: false,
  projects: true,
};

export function usageRecord(provider: ProviderId = "codex", sessionId = "session-1"): UsageRecord {
  return record({
    provider,
    sessionId,
    startedAt: "2026-01-10T12:00:00.000Z",
    endedAt: "2026-01-10T12:00:00.000Z",
    project: "sample-project",
    sourcePath: undefined,
    segments: [
      segment({
        id: `${provider}-${sessionId}-1`,
        timestamp: "2026-01-10T12:00:00.000Z",
        model: "model-1",
        inputTokens: 10,
        outputTokens: 2,
      }),
    ],
  });
}

export function providerStatus(
  provider: ProviderId = "codex",
  overrides: Partial<ProviderStatus> = {},
): ProviderStatus {
  return {
    id: provider,
    displayName: provider === "codex" ? "Codex" : provider === "claude" ? "Claude Code" : provider,
    capabilities,
    enabled: true,
    detected: true,
    dataFound: true,
    compatible: true,
    available: true,
    stale: false,
    error: false,
    message: "1 local session file found",
    recordCount: 1,
    updatedAt: "2026-01-10T12:00:00.000Z",
    lastSuccessAt: "2026-01-10T12:00:00.000Z",
    diagnostics: { ...emptyDiagnostics(), discovered: 1, read: 1, parsed: 1 },
    ...overrides,
  };
}

export function providerSnapshot(
  provider: ProviderId = "codex",
  record: UsageRecord = usageRecord(provider),
): ProviderSnapshot {
  return {
    id: provider,
    records: [record],
    status: providerStatus(provider),
    index: [],
    updatedAt: "2026-01-10T12:00:00.000Z",
    lastSuccessAt: "2026-01-10T12:00:00.000Z",
  };
}

/** A status carrying one collection issue, for the degraded-state screens. */
export function providerStatusWithIssue(
  reason: DiagnosticReason,
  overrides: Partial<ProviderStatus> = {},
): ProviderStatus {
  const diagnostics = { ...emptyDiagnostics(), discovered: 2, read: 1, parsed: 1 };
  addIssue(diagnostics, "failed", reason);
  return providerStatus("codex", { diagnostics, ...overrides });
}
