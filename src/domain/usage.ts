export type ProviderId = "codex" | "claude";

export type TokenTotalSource = "provider" | "derived" | "unknown";
export type DataCompleteness = "complete" | "partial" | "unavailable";

/**
 * Provider-independent token usage.
 *
 * `inputTokens` and `outputTokens` are inclusive normalized totals. `cachedTokens`
 * is an informational subset of input, and `reasoningTokens` is an informational
 * subset of output. Neither subset is added to `totalTokens`.
 */
export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
  totalSource: TokenTotalSource;
  completeness: Exclude<DataCompleteness, "unavailable">;
}

export interface TokenUsageInput {
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
  totalSource?: Exclude<TokenTotalSource, "unknown">;
}

export interface UsageSegment {
  /** Stable within a provider session and independent from the source file path. */
  id: string;
  timestamp: string;
  model?: string;
  tokens: TokenUsage;
}

export interface UsageRecord {
  provider: ProviderId;
  sessionId: string;
  /** Compatibility alias for `startedAt`. */
  timestamp: string;
  startedAt: string;
  endedAt: string;
  /** Populated only when the normalized segments resolve to one model. */
  model?: string;
  project?: string;
  tokens: TokenUsage;
  segments: UsageSegment[];
  durationMs?: number;
  requestCount?: number;
  sourcePath?: string;
}

export interface ProviderStatus {
  provider: ProviderId;
  displayName: string;
  detected: boolean;
  available: boolean;
  message: string;
  recordCount: number;
}

export interface CollectionResult {
  status: ProviderStatus;
  records: UsageRecord[];
  files: string[];
}

function allKnown(values: Array<number | undefined>): values is number[] {
  return values.every((value) => value !== undefined);
}

function sumIfAllKnown(values: Array<number | undefined>): number | undefined {
  return allKnown(values) ? values.reduce((sum, value) => sum + value, 0) : undefined;
}

export function normalizeTokenUsage(input: TokenUsageInput): TokenUsage | undefined {
  const hasMetric = [
    input.inputTokens,
    input.outputTokens,
    input.cachedTokens,
    input.reasoningTokens,
    input.totalTokens,
  ].some((value) => value !== undefined);
  if (!hasMetric) return undefined;

  const derivedTotal =
    input.inputTokens !== undefined && input.outputTokens !== undefined
      ? input.inputTokens + input.outputTokens
      : undefined;
  const totalTokens = input.totalTokens ?? derivedTotal;
  const totalSource: TokenTotalSource =
    input.totalTokens !== undefined
      ? (input.totalSource ?? "provider")
      : derivedTotal !== undefined
        ? "derived"
        : "unknown";

  return {
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    cachedTokens: input.cachedTokens,
    reasoningTokens: input.reasoningTokens,
    totalTokens,
    totalSource,
    completeness:
      input.inputTokens !== undefined &&
      input.outputTokens !== undefined &&
      totalTokens !== undefined &&
      (input.totalTokens === undefined || input.totalTokens === derivedTotal)
        ? "complete"
        : "partial",
  };
}

export function aggregateTokenUsage(usages: TokenUsage[]): TokenUsage {
  const inputTokens = sumIfAllKnown(usages.map((usage) => usage.inputTokens));
  const outputTokens = sumIfAllKnown(usages.map((usage) => usage.outputTokens));
  const cachedTokens = sumIfAllKnown(usages.map((usage) => usage.cachedTokens));
  const reasoningTokens = sumIfAllKnown(usages.map((usage) => usage.reasoningTokens));
  const totalTokens = sumIfAllKnown(usages.map((usage) => usage.totalTokens));

  return {
    inputTokens,
    outputTokens,
    cachedTokens,
    reasoningTokens,
    totalTokens,
    totalSource: totalTokens === undefined ? "unknown" : "derived",
    completeness:
      inputTokens !== undefined && outputTokens !== undefined && totalTokens !== undefined
        ? "complete"
        : "partial",
  };
}

export function knownTokenTotal(tokens: TokenUsage): number | undefined {
  return tokens.totalTokens;
}

interface UsageRecordInput {
  provider: ProviderId;
  sessionId: string;
  startedAt: string;
  endedAt: string;
  project?: string;
  segments: UsageSegment[];
  sessionTokens?: TokenUsage;
  sourcePath?: string;
}

function sessionModel(segments: UsageSegment[]): string | undefined {
  const models = new Set(
    segments
      .map((segment) => segment.model)
      .filter((model): model is string => model !== undefined),
  );
  return models.size === 1 ? [...models][0] : undefined;
}

export function buildUsageRecord(input: UsageRecordInput): UsageRecord | undefined {
  if (input.segments.length === 0) return undefined;
  const segments = deduplicateUsageSegments(input.segments).sort(
    (left, right) =>
      left.timestamp.localeCompare(right.timestamp) || left.id.localeCompare(right.id),
  );
  const startTime = new Date(input.startedAt).getTime();
  const endTime = new Date(input.endedAt).getTime();
  const record: UsageRecord = {
    provider: input.provider,
    sessionId: input.sessionId,
    timestamp: input.startedAt,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    model: sessionModel(segments),
    project: input.project,
    tokens: input.sessionTokens ?? aggregateTokenUsage(segments.map((segment) => segment.tokens)),
    segments,
    requestCount: segments.length,
    sourcePath: input.sourcePath,
  };
  if (Number.isFinite(startTime) && Number.isFinite(endTime) && endTime >= startTime) {
    record.durationMs = endTime - startTime;
  }
  return record;
}

function segmentPreference(segment: UsageSegment): string {
  const knownMetrics = [
    segment.tokens.inputTokens,
    segment.tokens.outputTokens,
    segment.tokens.cachedTokens,
    segment.tokens.reasoningTokens,
    segment.tokens.totalTokens,
  ].filter((value) => value !== undefined).length;
  const complete = segment.tokens.completeness === "complete" ? 1 : 0;
  const totalKnown = segment.tokens.totalTokens === undefined ? 0 : 1;
  return `${complete}${totalKnown}${knownMetrics}:${segment.timestamp}:${JSON.stringify(segment.tokens)}`;
}

function preferredSegment(left: UsageSegment, right: UsageSegment): UsageSegment {
  return segmentPreference(right) > segmentPreference(left) ? right : left;
}

export function deduplicateUsageSegments(segments: UsageSegment[]): UsageSegment[] {
  const segmentMap = new Map<string, UsageSegment>();
  for (const segment of segments) {
    const existing = segmentMap.get(segment.id);
    segmentMap.set(segment.id, existing ? preferredSegment(existing, segment) : segment);
  }
  return [...segmentMap.values()];
}

/**
 * Merges duplicate sessions and segments using provider + session + segment id.
 * Segment ids must be stable across active/archive copies of the same provider file.
 */
export function deduplicateUsageRecords(records: UsageRecord[]): UsageRecord[] {
  const sessions = new Map<string, UsageRecord[]>();
  for (const record of records) {
    const key = `${record.provider}\u0000${record.sessionId}`;
    const duplicates = sessions.get(key);
    if (duplicates) duplicates.push(record);
    else sessions.set(key, [record]);
  }

  const merged: UsageRecord[] = [];
  for (const duplicates of sessions.values()) {
    const first = duplicates[0];
    if (!first) continue;
    if (duplicates.length === 1) {
      merged.push(first);
      continue;
    }
    const segments = deduplicateUsageSegments(duplicates.flatMap((record) => record.segments));
    const startedAt = duplicates
      .map((record) => record.startedAt)
      .sort((left, right) => left.localeCompare(right))[0];
    const endedAt = duplicates
      .map((record) => record.endedAt)
      .sort((left, right) => right.localeCompare(left))[0];
    if (!startedAt || !endedAt) continue;
    const sessionTokens = duplicates
      .map((record): UsageSegment => ({
        id: "session-aggregate",
        timestamp: record.endedAt,
        model: record.model,
        tokens: record.tokens,
      }))
      .reduce(preferredSegment).tokens;
    const rebuilt = buildUsageRecord({
      provider: first.provider,
      sessionId: first.sessionId,
      startedAt,
      endedAt,
      project: duplicates
        .map((record) => record.project)
        .filter((project): project is string => project !== undefined)
        .sort()[0],
      segments,
      sessionTokens,
      sourcePath: duplicates
        .map((record) => record.sourcePath)
        .filter((path): path is string => path !== undefined)
        .sort()[0],
    });
    if (rebuilt) merged.push(rebuilt);
  }
  return merged.sort(
    (left, right) =>
      left.provider.localeCompare(right.provider) || left.sessionId.localeCompare(right.sessionId),
  );
}
