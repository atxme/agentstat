export type ProviderId = "codex" | "claude" | (string & {});

export interface TokenUsage {
  input?: number;
  output?: number;
  cached?: number;
  reasoning?: number;
  total?: number;
}

export interface UsageRecord {
  provider: ProviderId;
  sessionId: string;
  timestamp: string;
  model?: string;
  project?: string;
  tokens: TokenUsage;
  durationMs?: number;
  requestCount?: number;
  sourcePath?: string;
}

export function knownTokenTotal(tokens: TokenUsage): number | undefined {
  if (tokens.total !== undefined) return tokens.total;

  const parts = [tokens.input, tokens.output, tokens.cached, tokens.reasoning];
  if (parts.every((part) => part !== undefined)) {
    return parts.reduce((sum, part) => sum + (part ?? 0), 0);
  }

  return undefined;
}
