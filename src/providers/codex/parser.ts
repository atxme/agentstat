import { basename } from "node:path";
import {
  buildUsageRecord,
  normalizeTokenUsage,
  type TokenUsage,
  type UsageRecord,
  type UsageSegment,
} from "../../domain/usage";
import {
  firstNumber,
  firstString,
  isoTimestamp,
  isRecord,
  numberValue,
  parseJsonLines,
  stringValue,
} from "../../utils/jsonl";

function usageFrom(value: unknown): TokenUsage | undefined {
  if (!isRecord(value)) return undefined;
  const inputDetailsValue = value.input_tokens_details ?? value.inputTokensDetails;
  const outputDetailsValue = value.output_tokens_details ?? value.outputTokensDetails;
  const inputDetails = isRecord(inputDetailsValue) ? inputDetailsValue : undefined;
  const outputDetails = isRecord(outputDetailsValue) ? outputDetailsValue : undefined;
  return normalizeTokenUsage({
    inputTokens: firstNumber(value.input_tokens, value.inputTokens),
    outputTokens: firstNumber(value.output_tokens, value.outputTokens),
    cachedTokens: firstNumber(
      value.cached_input_tokens,
      value.cachedInputTokens,
      inputDetails?.cached_tokens,
      inputDetails?.cachedTokens,
    ),
    reasoningTokens: firstNumber(
      value.reasoning_output_tokens,
      value.reasoningOutputTokens,
      outputDetails?.reasoning_tokens,
      outputDetails?.reasoningTokens,
    ),
    totalTokens: firstNumber(value.total_tokens, value.totalTokens),
  });
}

function sessionIdFromPath(path: string): string {
  return basename(path)
    .replace(/^rollout-/, "")
    .replace(/\.jsonl$/, "");
}

function nonNegativeDifference(
  current: number | undefined,
  previous: number | undefined,
): number | undefined {
  if (current === undefined || previous === undefined || current < previous) return undefined;
  return current - previous;
}

function cumulativeDifference(current: TokenUsage, previous: TokenUsage): TokenUsage | undefined {
  return normalizeTokenUsage({
    inputTokens: nonNegativeDifference(current.inputTokens, previous.inputTokens),
    outputTokens: nonNegativeDifference(current.outputTokens, previous.outputTokens),
    cachedTokens: nonNegativeDifference(current.cachedTokens, previous.cachedTokens),
    reasoningTokens: nonNegativeDifference(current.reasoningTokens, previous.reasoningTokens),
    totalTokens: nonNegativeDifference(current.totalTokens, previous.totalTokens),
    totalSource: "derived",
  });
}

function tokenPayload(event: Record<string, unknown>): Record<string, unknown> | undefined {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (event.type === "event_msg" && payload?.type === "token_count") return payload;
  if (event.type === "token_count") return payload ?? event;
  return undefined;
}

function stableSegmentId(
  event: Record<string, unknown>,
  payload: Record<string, unknown>,
  timestamp: string,
  model: string | undefined,
  tokens: TokenUsage,
): string {
  const explicit = firstString(event.id, event.event_id, payload.id, payload.event_id);
  return explicit
    ? `event:${explicit}`
    : `token:${timestamp}:${model ?? ""}:${JSON.stringify(tokens)}`;
}

function hasPositiveUsage(tokens: TokenUsage): boolean {
  return [
    tokens.inputTokens,
    tokens.outputTokens,
    tokens.cachedTokens,
    tokens.reasoningTokens,
    tokens.totalTokens,
  ].some((value) => value !== undefined && value > 0);
}

export function parseCodexRollout(content: string, sourcePath: string): UsageRecord | undefined {
  const events = parseJsonLines(content).filter(isRecord);
  let sessionId = sessionIdFromPath(sourcePath);
  let project: string | undefined;
  let currentModel: string | undefined;
  let firstTime: number | undefined;
  let lastTime: number | undefined;
  let previousCumulative: TokenUsage | undefined;
  let latestCumulative: TokenUsage | undefined;
  const segments: UsageSegment[] = [];

  for (const event of events) {
    const eventTime = isoTimestamp(event.timestamp ?? event.ts);
    if (eventTime) {
      const millis = new Date(eventTime).getTime();
      firstTime = firstTime === undefined ? millis : Math.min(firstTime, millis);
      lastTime = lastTime === undefined ? millis : Math.max(lastTime, millis);
    }
    const payload = isRecord(event.payload) ? event.payload : undefined;
    if (event.type === "session_meta" && payload) {
      sessionId = firstString(payload.id, payload.session_id, sessionId) ?? sessionId;
      project = firstString(payload.cwd, payload.workspace, payload.project, project);
      currentModel = firstString(payload.model, currentModel);
    }
    if (event.type === "turn_context" && payload) {
      project ??= firstString(payload.cwd, payload.workspace, payload.project);
      currentModel = firstString(payload.model, currentModel);
    }

    const usagePayload = tokenPayload(event);
    if (!usagePayload || !eventTime) continue;
    const info = isRecord(usagePayload.info) ? usagePayload.info : usagePayload;
    const cumulative = usageFrom(
      info.total_token_usage ?? info.totalTokenUsage ?? info.total_usage ?? info.totalUsage,
    );
    const lastUsage = usageFrom(
      info.last_token_usage ?? info.lastTokenUsage ?? info.last_usage ?? info.lastUsage,
    );
    const priorCumulative = previousCumulative;
    const segmentTokens = cumulative
      ? priorCumulative
        ? cumulativeDifference(cumulative, priorCumulative)
        : cumulative
      : lastUsage;
    if (cumulative) {
      previousCumulative = cumulative;
      latestCumulative = cumulative;
    }
    if (!segmentTokens || (cumulative && priorCumulative && !hasPositiveUsage(segmentTokens))) {
      continue;
    }

    const model = firstString(info.model, usagePayload.model, currentModel);
    const id = stableSegmentId(event, usagePayload, eventTime, model, segmentTokens);
    segments.push({ id, timestamp: eventTime, model, tokens: segmentTokens });
  }

  if (firstTime === undefined || lastTime === undefined) return undefined;
  return buildUsageRecord({
    provider: "codex",
    sessionId,
    startedAt: new Date(firstTime).toISOString(),
    endedAt: new Date(lastTime).toISOString(),
    project,
    segments,
    sessionTokens: latestCumulative,
    sourcePath,
  });
}

export { numberValue, stringValue };
