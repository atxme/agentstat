import type { CollectionResult, ProviderId } from "../domain/usage";

export interface UsageProvider {
  readonly id: ProviderId;
  readonly displayName: string;
  collectUsage(): Promise<CollectionResult>;
}
