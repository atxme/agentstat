import { deduplicateUsageRecords, type ProviderStatus, type UsageRecord } from "../domain/usage";
import type { UsageProvider } from "../providers/provider";
import { summarize, type AnalyticsSummary, type UsagePeriod } from "./analytics/analytics";
import type { UsageCache } from "./storage/cache";

export class UsageService {
  private records: UsageRecord[] = [];
  private statuses: ProviderStatus[] = [];
  private lastCollectedAt: string | undefined;

  constructor(
    private readonly providers: UsageProvider[],
    private readonly cache: UsageCache,
    private readonly log: (message: string, error?: unknown) => void,
  ) {}

  async loadCache(): Promise<void> {
    const cached = await this.cache.read();
    this.records = deduplicateUsageRecords(cached.records);
    this.statuses = cached.statuses;
  }

  async refresh(): Promise<void> {
    const results = await Promise.all(
      this.providers.map(async (provider) => {
        try {
          return await provider.collectUsage();
        } catch (error) {
          this.log(`${provider.displayName} collection failed`, error);
          return {
            status: {
              provider: provider.id,
              displayName: provider.displayName,
              detected: false,
              available: false,
              message: `${provider.displayName} could not be read. See the Agentstat output for details.`,
              recordCount: 0,
            },
            records: [],
            files: [],
          };
        }
      }),
    );
    this.records = deduplicateUsageRecords(results.flatMap((result) => result.records));
    this.statuses = results.map((result) => result.status);
    this.lastCollectedAt = new Date().toISOString();
    await this.cache.write(this.records, this.statuses);
  }

  summary(period: UsagePeriod): AnalyticsSummary {
    return summarize(this.records, this.statuses, period);
  }

  getStatuses(): ProviderStatus[] {
    return this.statuses;
  }

  /** Normalized records, exposed so views can scope a summary without re-parsing. */
  getRecords(): UsageRecord[] {
    return this.records;
  }

  /** ISO time of the last completed collection, or `undefined` before the first one. */
  getLastCollectedAt(): string | undefined {
    return this.lastCollectedAt;
  }
}
