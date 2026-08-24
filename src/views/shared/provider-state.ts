import type { CollectionDiagnostics, DiagnosticReason } from "../../providers/diagnostics";
import type { ProviderCapabilities, ProviderStatus } from "../../providers/provider";
import type { ProviderStateKind, Tone } from "../dashboard/types";

/**
 * Maps a provider status to a UI state.
 *
 * The provider layer publishes a structured state, so nothing is inferred from
 * message text. Order matters: a disabled source is not a missing one, and a
 * failure is reported before the data it left behind.
 */
export function providerStateKind(status: ProviderStatus): ProviderStateKind {
  if (!status.enabled) return "disabled";
  if (status.error) {
    return hasReason(status.diagnostics, "permission") ? "permission-denied" : "error";
  }
  if (!status.detected) return "not-detected";
  if (!status.dataFound) return "detected-no-data";
  if (!status.compatible) return "unsupported-format";
  if (hasReason(status.diagnostics, "permission")) return "permission-denied";
  if (hasReason(status.diagnostics, "unsupported-schema")) return "unsupported-format";
  if (status.recordCount === 0) return "no-records";
  if (status.stale) return "partial";
  return "ok";
}

function hasReason(diagnostics: CollectionDiagnostics, reason: DiagnosticReason): boolean {
  return diagnostics.issues.some((issue) => issue.reason === reason && issue.count > 0);
}

export function providerTone(kind: ProviderStateKind): Tone {
  switch (kind) {
    case "ok":
      return "ok";
    case "partial":
    case "no-records":
    case "detected-no-data":
    case "unsupported-format":
      return "warning";
    case "permission-denied":
    case "error":
      return "error";
    case "not-detected":
    case "disabled":
      return "muted";
  }
}

export function providerHeadline(kind: ProviderStateKind): string {
  switch (kind) {
    case "ok":
      return "Collecting";
    case "partial":
      return "Partial data";
    case "no-records":
      return "No usable records";
    case "not-detected":
      return "Not detected";
    case "detected-no-data":
      return "No data files";
    case "unsupported-format":
      return "Unsupported format";
    case "permission-denied":
      return "Permission denied";
    case "error":
      return "Read failed";
    case "disabled":
      return "Disabled";
  }
}

/** A short next step shown under the provider status. */
export function providerGuidance(kind: ProviderStateKind, name: string): string | undefined {
  switch (kind) {
    case "disabled":
      return `${name} collection is turned off in settings.`;
    case "not-detected":
      return `Install ${name}, or point Agentstat at an existing data directory in settings.`;
    case "detected-no-data":
    case "no-records":
      return `Run a ${name} session, or check the configured data directory in settings.`;
    case "unsupported-format":
      return `${name} wrote a format this build cannot read. Diagnostics list the skipped files.`;
    case "permission-denied":
      return `Agentstat cannot read part of the ${name} data directory. Check filesystem permissions.`;
    case "error":
      return "Diagnostics contain the full error for this provider.";
    case "partial":
      return "The last valid snapshot is shown; some files could not be read on the latest pass.";
    default:
      return undefined;
  }
}

const REASON_LABELS: Record<DiagnosticReason, string> = {
  permission: "permission denied",
  "invalid-json": "invalid JSON",
  "unsupported-schema": "unsupported schema",
  "incomplete-file": "incomplete file",
  "read-error": "read error",
  "parse-error": "parse error",
};

/**
 * One line of collection provenance: how many files were seen, reused and
 * parsed, and what went wrong. Counts come from the provider, never from a
 * guess, and the line is omitted when nothing was discovered.
 */
export function describeDiagnostics(diagnostics: CollectionDiagnostics): string | undefined {
  if (diagnostics.discovered === 0) return undefined;
  const parts = [`${diagnostics.discovered} files`];
  if (diagnostics.reused > 0) parts.push(`${diagnostics.reused} unchanged`);
  if (diagnostics.parsed > 0) parts.push(`${diagnostics.parsed} parsed`);
  if (diagnostics.skipped > 0) parts.push(`${diagnostics.skipped} skipped`);
  if (diagnostics.failed > 0) parts.push(`${diagnostics.failed} failed`);
  const issues = diagnostics.issues
    .filter((issue) => issue.count > 0)
    .map((issue) => `${REASON_LABELS[issue.reason]} x${issue.count}`)
    .join(", ");
  return issues ? `${parts.join(" · ")} (${issues})` : parts.join(" · ");
}

/** Metrics the provider states it cannot report, so the UI can say why. */
export function unsupportedMetrics(capabilities: ProviderCapabilities): string[] {
  const labels: [keyof ProviderCapabilities, string][] = [
    ["tokens", "tokens"],
    ["cachedTokens", "cached tokens"],
    ["reasoningTokens", "reasoning tokens"],
    ["models", "models"],
    ["duration", "duration"],
    ["projects", "projects"],
  ];
  return labels.filter(([key]) => !capabilities[key]).map(([, label]) => label);
}
