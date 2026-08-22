import { basename } from "node:path";
import type { TokenUsage, UsageRecord } from "../../domain/usage";
import {
  firstNumber,
  firstString,
  isoTimestamp,
  isRecord,
  parseJsonLines,
  sumKnown,
} from "../../utils/jsonl";

function usageFrom(value: unknown): TokenUsage | undefined {
  if (!isRecord(value)) return undefined;
  const input = firstNumber(value.input_tokens, value.inputTokens);
  const output = firstNumber(value.output_tokens, value.outputTokens);
  const cacheCreated = firstNumber(
    value.cache_creation_input_tokens,
    value.cacheCreationInputTokens,
  );
  const cacheRead = firstNumber(value.cache_read_input_tokens, value.cacheReadInputTokens);
  const cached = sumKnown([cacheCreated, cacheRead]);
  if ([input, output, cached].every((item) => item === undefined)) return undefined;
  return {
    input,
    output,
    cached,
    total: sumKnown([input, output, cached]),
  };
}

function sessionIdFromPath(path: string): string {
  return basename(path).replace(/\.jsonl$/, "");
}

function addOptional(current: number | undefined, next: number | undefined): number | undefined {
  if (current === undefined) return next;
  if (next === undefined) return current;
  return current + next;
}

function projectLabel(path: string): string | undefined {
  const parts = path.split(/[\\/]/);
  const index = parts.findIndex((part) => part === "projects");
  return index >= 0 ? parts[index + 1] : undefined;
}

export function parseClaudeSession(content: string, sourcePath: string): UsageRecord | undefined {
  const entries = parseJsonLines(content).filter(isRecord);
  let sessionId = sessionIdFromPath(sourcePath);
  let timestamp: string | undefined;
  let project = projectLabel(sourcePath);
  let model: string | undefined;
  let firstTime: number | undefined;
  let lastTime: number | undefined;
  let requestCount = 0;
  const seenMessageIds = new Set<string>();
  const tokens: TokenUsage = {};

  for (const entry of entries) {
    const entryTime = isoTimestamp(entry.timestamp ?? entry.ts);
    if (entryTime) {
      const millis = new Date(entryTime).getTime();
      firstTime = firstTime === undefined ? millis : Math.min(firstTime, millis);
      lastTime = lastTime === undefined ? millis : Math.max(lastTime, millis);
      timestamp ??= entryTime;
    }
    sessionId = firstString(entry.sessionId, entry.session_id, sessionId) ?? sessionId;
    project ??= firstString(entry.cwd, entry.project);

    if (entry.type !== "assistant") continue;
    const message = isRecord(entry.message) ? entry.message : undefined;
    const messageId = firstString(entry.id, message?.id);
    if (messageId) {
      if (seenMessageIds.has(messageId)) continue;
      seenMessageIds.add(messageId);
    }
    const usage = usageFrom(message?.usage ?? entry.usage);
    if (!usage) continue;
    requestCount += 1;
    model ??= firstString(message?.model, entry.model);
    tokens.input = addOptional(tokens.input, usage.input);
    tokens.output = addOptional(tokens.output, usage.output);
    tokens.cached = addOptional(tokens.cached, usage.cached);
    tokens.total = addOptional(tokens.total, usage.total);
  }

  if (!timestamp || requestCount === 0) return undefined;
  const record: UsageRecord = {
    provider: "claude",
    sessionId,
    timestamp,
    model,
    project,
    tokens,
    requestCount,
    sourcePath,
  };
  if (firstTime !== undefined && lastTime !== undefined && lastTime >= firstTime) {
    record.durationMs = lastTime - firstTime;
  }
  return record;
}
