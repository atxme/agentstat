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
  parseJsonLines,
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
  const cached =
    cacheCreated !== undefined && cacheRead !== undefined ? cacheCreated + cacheRead : undefined;
  const normalizedInput = input !== undefined && cached !== undefined ? input + cached : undefined;
  const outputDetailsValue = value.output_tokens_details ?? value.outputTokensDetails;
  const outputDetails = isRecord(outputDetailsValue) ? outputDetailsValue : undefined;
  return normalizeTokenUsage({
    inputTokens: normalizedInput,
    outputTokens: output,
    cachedTokens: cached,
    reasoningTokens: firstNumber(
      value.reasoning_tokens,
      value.reasoningTokens,
      outputDetails?.thinking_tokens,
      outputDetails?.thinkingTokens,
    ),
    totalTokens: firstNumber(value.total_tokens, value.totalTokens),
  });
}

function sessionIdFromPath(path: string): string {
  return basename(path).replace(/\.jsonl$/, "");
}

function projectLabel(path: string): string | undefined {
  const parts = path.split(/[\\/]/);
  const index = parts.findIndex((part) => part === "projects");
  return index >= 0 ? parts[index + 1] : undefined;
}

function stableSegmentId(
  entry: Record<string, unknown>,
  message: Record<string, unknown> | undefined,
  timestamp: string,
  model: string | undefined,
  tokens: TokenUsage,
): string {
  const messageId = firstString(entry.id, message?.id);
  return messageId
    ? `message:${messageId}`
    : `assistant:${timestamp}:${model ?? ""}:${JSON.stringify(tokens)}`;
}

export function parseClaudeSession(content: string, sourcePath: string): UsageRecord | undefined {
  const entries = parseJsonLines(content).filter(isRecord);
  let sessionId = sessionIdFromPath(sourcePath);
  let project: string | undefined;
  let firstTime: number | undefined;
  let lastTime: number | undefined;
  const segments: UsageSegment[] = [];

  for (const entry of entries) {
    const entryTime = isoTimestamp(entry.timestamp ?? entry.ts);
    if (entryTime) {
      const millis = new Date(entryTime).getTime();
      firstTime = firstTime === undefined ? millis : Math.min(firstTime, millis);
      lastTime = lastTime === undefined ? millis : Math.max(lastTime, millis);
    }
    sessionId = firstString(entry.sessionId, entry.session_id, sessionId) ?? sessionId;
    project ??= firstString(entry.cwd, entry.project);

    if (entry.type !== "assistant" || !entryTime) continue;
    const message = isRecord(entry.message) ? entry.message : undefined;
    const tokens = usageFrom(message?.usage ?? entry.usage);
    if (!tokens) continue;
    const model = firstString(message?.model, entry.model);
    const id = stableSegmentId(entry, message, entryTime, model, tokens);
    // Claude can repeat a streamed message id; the domain keeps the best final snapshot.
    segments.push({ id, timestamp: entryTime, model, tokens });
  }

  if (firstTime === undefined || lastTime === undefined) return undefined;
  return buildUsageRecord({
    provider: "claude",
    sessionId,
    startedAt: new Date(firstTime).toISOString(),
    endedAt: new Date(lastTime).toISOString(),
    project: project ?? projectLabel(sourcePath),
    segments,
    sourcePath,
  });
}
