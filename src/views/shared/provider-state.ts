import type { ProviderStatus } from "../../domain/usage";
import type { ProviderStateKind, Tone } from "../dashboard/types";

const KINDS = new Set<string>([
  "ok",
  "partial",
  "no-records",
  "not-detected",
  "detected-no-data",
  "unsupported-format",
  "permission-denied",
  "error",
]);

function readString(source: object, key: string): string | undefined {
  const value = (source as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * Maps a provider status to a UI state.
 *
 * The provider layer may already publish a structured state (`kind`/`state`),
 * in which case it wins. Until it does, the four booleans currently exposed by
 * `ProviderStatus` are interpreted with the heuristic below. Permission and
 * format failures are indistinguishable from "no data" in today's contract, so
 * they are only reported when the backend says so explicitly.
 */
export function providerStateKind(status: ProviderStatus): ProviderStateKind {
  const declared = readString(status, "kind") ?? readString(status, "state");
  if (declared && KINDS.has(declared)) return declared as ProviderStateKind;
  if (!status.detected) return "not-detected";
  if (!status.available) return "detected-no-data";
  if (status.recordCount === 0) return "no-records";
  return "ok";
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
  }
}

/** A short next step shown under the provider status. */
export function providerGuidance(kind: ProviderStateKind, name: string): string | undefined {
  switch (kind) {
    case "not-detected":
      return `Install ${name}, or point Agentstat at an existing data directory in settings.`;
    case "detected-no-data":
    case "no-records":
      return `Run a ${name} session, or check the configured data directory in settings.`;
    case "unsupported-format":
      return `${name} wrote a format this build cannot read. Diagnostics list the skipped files.`;
    case "permission-denied":
      return `Agentstat cannot read the ${name} data directory. Check filesystem permissions.`;
    case "error":
      return "Diagnostics contain the full error for this provider.";
    default:
      return undefined;
  }
}
