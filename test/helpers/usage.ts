import {
  buildUsageRecord,
  normalizeTokenUsage,
  type ProviderId,
  type ProviderStatus,
  type TokenUsageInput,
  type UsageRecord,
  type UsageSegment,
} from "../../src/domain/usage";

/**
 * Fixtures go through the real domain constructors, so a change to token
 * normalization or session assembly surfaces here instead of silently leaving
 * the presentation tests asserting against a shape that no longer exists.
 */

export interface SegmentOptions extends TokenUsageInput {
  id?: string;
  timestamp?: string;
  model?: string;
}

let sequence = 0;

export function segment(options: SegmentOptions = {}): UsageSegment {
  const { id, timestamp, model, ...tokens } = options;
  const usage = normalizeTokenUsage(
    Object.keys(tokens).length > 0 ? tokens : { inputTokens: 80, outputTokens: 20 },
  );
  if (!usage) throw new Error("segment fixture produced no token usage");
  sequence += 1;
  return {
    id: id ?? `segment-${sequence}`,
    timestamp: timestamp ?? "2026-03-10T09:00:00.000Z",
    model,
    tokens: usage,
  };
}

export interface RecordOptions {
  provider?: ProviderId;
  sessionId?: string;
  startedAt?: string;
  endedAt?: string;
  project?: string;
  sourcePath?: string;
  segments?: UsageSegment[];
}

export function record(options: RecordOptions = {}): UsageRecord {
  const startedAt = options.startedAt ?? "2026-03-10T09:00:00.000Z";
  const built = buildUsageRecord({
    provider: options.provider ?? "codex",
    sessionId: options.sessionId ?? "session-a",
    startedAt,
    endedAt: options.endedAt ?? "2026-03-10T09:10:00.000Z",
    // `in` rather than `??`, so a test can assert on an explicitly absent field.
    project: "project" in options ? options.project : "/home/alice/api",
    sourcePath:
      "sourcePath" in options
        ? options.sourcePath
        : "/home/alice/.codex/sessions/rollout-session-a.jsonl",
    segments: options.segments ?? [
      segment({ timestamp: startedAt, model: "gpt-5-codex", inputTokens: 80, outputTokens: 20 }),
    ],
  });
  if (!built) throw new Error("record fixture produced no usage record");
  return built;
}

export function status(overrides: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    provider: "codex",
    displayName: "Codex",
    detected: true,
    available: true,
    message: "2 local session files found",
    recordCount: 2,
    ...overrides,
  };
}
