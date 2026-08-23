import type { ProviderId, UsageRecord } from "../domain/usage";
import type { CollectionDiagnostics } from "./diagnostics";
import type { FileIndexEntry } from "./file-index";

export interface ProviderCapabilities {
  tokens: boolean;
  cachedTokens: boolean;
  reasoningTokens: boolean;
  models: boolean;
  duration: boolean;
  projects: boolean;
}

export interface ProviderMetadata {
  id: ProviderId;
  displayName: string;
  capabilities: ProviderCapabilities;
}

export interface ProviderStatus extends ProviderMetadata {
  enabled: boolean;
  detected: boolean;
  dataFound: boolean;
  compatible: boolean;
  available: boolean;
  stale: boolean;
  error: boolean;
  message: string;
  recordCount: number;
  updatedAt?: string;
  lastSuccessAt?: string;
  diagnostics: CollectionDiagnostics;
}

export interface CollectionResult {
  status: ProviderStatus;
  records: UsageRecord[];
  index: FileIndexEntry[];
}

export interface CollectionOptions {
  previousIndex?: readonly FileIndexEntry[];
  signal?: AbortSignal;
}

export interface UsageProvider extends ProviderMetadata {
  collectUsage(options?: CollectionOptions): Promise<CollectionResult>;
}
