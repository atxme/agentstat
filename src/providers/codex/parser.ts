import { basename } from "node:path";
import type { TokenUsage, UsageRecord } from "../../domain/usage";
import {
  firstNumber,
  firstString,
  isoTimestamp,
  isRecord,
  numberValue,
  parseJsonLines,
  stringValue,
  sumKnown,
} from "../../utils/jsonl";

function usageFrom(value: unknown): TokenUsage | undefined {
  if (!isRecord(value)) return undefined;
  const input = firstNumber(value.input_tokens, value.inputTokens);
  const output = firstNumber(value.output_tokens, value.outputTokens);
  const cached = firstNumber(value.cached_input_tokens, value.cachedInputTokens);
  const reasoning = firstNumber(value.reasoning_output_tokens, value.reasoningOutputTokens);
  const total = firstNumber(value.total_tokens, value.totalTokens);
  if ([input, output, cached, reasoning, total].every((item) => item === undefined))
    return undefined;
  return {
    input,
    output,
    cached,
    reasoning,
    total: total ?? sumKnown([input, output, cached, reasoning]),
  };
}

function sessionIdFromPath(path: string): string {
  return basename(path)
    .replace(/^rollout-/, "")
    .replace(/\.jsonl$/, "");
}

function safeProjectName(value: string | undefined): string | undefined {
  return value?.split(/[\\/]/).filter(Boolean).at(-1);
}

export function parseCodexRollout(content: string, sourcePath: string): UsageRecord | undefined {
  const events = parseJsonLines(content).filter(isRecord);
  let sessionId = sessionIdFromPath(sourcePath);
  let timestamp: string | undefined;
  let project: string | undefined;
  let model: string | undefined;
  let firstTime: number | undefined;
  let lastTime: number | undefined;
  let requestCount = 0;
  let latestTotal: TokenUsage | undefined;
  let accumulated: TokenUsage = {};

  for (const event of events) {
    const eventTime = isoTimestamp(event.timestamp ?? event.ts);
    if (eventTime) {
      const millis = new Date(eventTime).getTime();
      firstTime = firstTime === undefined ? millis : Math.min(firstTime, millis);
      lastTime = lastTime === undefined ? millis : Math.max(lastTime, millis);
      timestamp ??= eventTime;
    }
    const payload = isRecord(event.payload) ? event.payload : undefined;
    if (event.type === "session_meta" && payload) {
      sessionId = firstString(payload.id, payload.session_id, sessionId) ?? sessionId;
      project = firstString(payload.cwd, payload.workspace, payload.project);
      model = firstString(payload.model, model);
    }
    if (event.type === "turn_context" && payload) {
      project ??= firstString(payload.cwd, payload.workspace, payload.project);
      model ??= firstString(payload.model);
    }
    if (event.type === "event_msg" && payload?.type === "token_count") {
      requestCount += 1;
      const info = isRecord(payload.info) ? payload.info : undefined;
      const totalUsage = info
        ? usageFrom(info.total_token_usage ?? info.totalTokenUsage)
        : undefined;
      const lastUsage = info ? usageFrom(info.last_token_usage ?? info.lastTokenUsage) : undefined;
      if (totalUsage) latestTotal = totalUsage;
      else if (lastUsage) {
        accumulated = {
          input: sumKnown([accumulated.input, lastUsage.input]),
          output: sumKnown([accumulated.output, lastUsage.output]),
          cached: sumKnown([accumulated.cached, lastUsage.cached]),
          reasoning: sumKnown([accumulated.reasoning, lastUsage.reasoning]),
          total: sumKnown([accumulated.total, lastUsage.total]),
        };
      }
    }
  }

  const tokens =
    latestTotal ??
    (Object.values(accumulated).some((value) => value !== undefined) ? accumulated : undefined);
  if (!tokens || !timestamp) return undefined;
  const record: UsageRecord = {
    provider: "codex",
    sessionId,
    timestamp,
    model,
    project: safeProjectName(project),
    tokens,
    requestCount: requestCount || undefined,
  };
  if (firstTime !== undefined && lastTime !== undefined && lastTime >= firstTime) {
    record.durationMs = lastTime - firstTime;
  }
  return record;
}

export { numberValue, stringValue };
