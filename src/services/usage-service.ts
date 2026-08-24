import type { ProviderId, UsageRecord } from "../domain/usage";
import { addIssue, emptyDiagnostics } from "../providers/diagnostics";
import type { ProviderStatus, UsageProvider } from "../providers/provider";
import type { ProviderRegistry, ProviderRuntimeConfiguration } from "../providers/registry";
import { summarize, type AnalyticsSummary, type UsagePeriod } from "./analytics/analytics";
import { type ProviderSnapshot, type UsageCache } from "./storage/cache";

export type RefreshState = "idle" | "loading" | "success" | "error";

export interface UsageServiceState {
  refreshState: RefreshState;
  cacheUpdatedAt?: string;
  lastRefreshAt?: string;
}

export interface ProviderView {
  id: ProviderId;
  displayName: string;
  capabilities: ProviderStatus["capabilities"];
  status: ProviderStatus;
}

function cancelled(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function pendingStatus(provider: UsageProvider): ProviderStatus {
  return {
    id: provider.id,
    displayName: provider.displayName,
    capabilities: provider.capabilities,
    enabled: true,
    detected: false,
    dataFound: false,
    compatible: false,
    available: false,
    stale: false,
    error: false,
    message: "Not collected yet",
    recordCount: 0,
    diagnostics: emptyDiagnostics(),
  };
}

export class UsageService {
  private snapshots = new Map<ProviderId, ProviderSnapshot>();
  private configuration: ReadonlyMap<ProviderId, ProviderRuntimeConfiguration> = new Map();
  private providers: UsageProvider[] = [];
  private refreshPromise: Promise<void> | undefined;
  private refreshController: AbortController | undefined;
  private disposed = false;
  private state: UsageServiceState = { refreshState: "idle" };
  private readonly listeners = new Set<(state: UsageServiceState) => void>();

  constructor(
    private readonly registry: ProviderRegistry,
    private readonly cache: UsageCache,
    private readonly log: (message: string) => void,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.configure(new Map());
  }

  configure(configuration: ReadonlyMap<ProviderId, ProviderRuntimeConfiguration>): void {
    this.configuration = new Map(configuration);
    this.providers = this.registry.createProviders(this.configuration);
    if (this.refreshController && !this.refreshController.signal.aborted) {
      this.refreshController.abort();
    }
    this.emit();
  }

  async loadCache(): Promise<void> {
    const cached = await this.cache.read();
    this.snapshots = new Map(
      cached.snapshots.map((snapshot) => {
        const definition = this.registry.definition(snapshot.id);
        return [
          snapshot.id,
          definition
            ? {
                ...snapshot,
                status: {
                  ...snapshot.status,
                  displayName: definition.displayName,
                  capabilities: definition.capabilities,
                },
              }
            : snapshot,
        ];
      }),
    );
    this.state = { ...this.state, cacheUpdatedAt: cached.updatedAt };
    if (cached.corrupted) this.log("Cache validation failed; provider data will be rebuilt");
    if (cached.migrated) this.log("Cache migrated to schema version 2");
    this.emit();
  }

  refresh(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error("Usage service is disposed"));
    if (this.refreshPromise) {
      if (!this.refreshController?.signal.aborted) return this.refreshPromise;
      return this.refreshPromise.catch(() => undefined).then(() => this.refresh());
    }
    const controller = new AbortController();
    this.refreshController = controller;
    this.setState("loading");
    const operation = this.runRefresh(controller.signal)
      .then(() => this.setState("success", this.now().toISOString()))
      .catch((error: unknown) => {
        if (cancelled(error)) {
          this.setState("idle");
          return;
        }
        this.setState("error");
        throw error;
      })
      .finally(() => {
        if (this.refreshPromise === operation) {
          this.refreshPromise = undefined;
          this.refreshController = undefined;
        }
      });
    this.refreshPromise = operation;
    return operation;
  }

  summary(period: UsagePeriod): AnalyticsSummary {
    return summarize(this.activeRecords(), this.getStatuses(), period);
  }

  getStatuses(): ProviderStatus[] {
    const active = this.providers.map(
      (provider) => this.snapshots.get(provider.id)?.status ?? pendingStatus(provider),
    );
    return [...active, ...this.registry.disabledStatuses(this.configuration)];
  }

  getProviders(): ProviderView[] {
    const statuses = new Map(this.getStatuses().map((status) => [status.id, status]));
    return this.registry.definitions().map((definition) => ({
      ...definition,
      status:
        statuses.get(definition.id) ??
        ({
          ...definition,
          enabled: false,
          detected: false,
          dataFound: false,
          compatible: false,
          available: false,
          stale: false,
          error: false,
          message: "Not configured",
          recordCount: 0,
          diagnostics: emptyDiagnostics(),
        } satisfies ProviderStatus),
    }));
  }

  getState(): UsageServiceState {
    return { ...this.state };
  }

  onDidChange(listener: (state: UsageServiceState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async clearCache(): Promise<void> {
    this.refreshController?.abort();
    if (this.refreshPromise) await this.refreshPromise.catch(() => undefined);
    await this.cache.clear();
    this.snapshots.clear();
    this.state = { refreshState: "idle" };
    this.emit();
  }

  async rebuildIndex(): Promise<void> {
    this.refreshController?.abort();
    if (this.refreshPromise) await this.refreshPromise.catch(() => undefined);
    this.snapshots = new Map(
      [...this.snapshots].map(([id, snapshot]) => [id, { ...snapshot, index: [] }]),
    );
    await this.refresh();
  }

  dispose(): void {
    this.disposed = true;
    this.refreshController?.abort();
    this.listeners.clear();
  }

  private async runRefresh(signal: AbortSignal): Promise<void> {
    const next = new Map(this.snapshots);
    const providers = [...this.providers];
    const results = await Promise.all(
      providers.map(async (provider) => {
        const previous = this.snapshots.get(provider.id);
        try {
          const collected = await provider.collectUsage({
            previousIndex: previous?.index,
            signal,
          });
          const updatedAt = collected.status.updatedAt ?? this.now().toISOString();
          const lastSuccessAt = collected.status.stale
            ? previous?.lastSuccessAt
            : (collected.status.lastSuccessAt ?? updatedAt);
          const snapshot: ProviderSnapshot = {
            id: provider.id,
            records: collected.records,
            index: collected.index,
            updatedAt,
            lastSuccessAt,
            status: {
              ...collected.status,
              updatedAt,
              lastSuccessAt,
              stale: collected.status.stale || (previous !== undefined && !lastSuccessAt),
            },
          };
          if (snapshot.status.error || snapshot.status.stale) this.logDiagnostics(snapshot.status);
          return snapshot;
        } catch (error) {
          if (cancelled(error) || signal.aborted) throw error;
          const diagnostics = emptyDiagnostics();
          addIssue(diagnostics, "failed", "read-error");
          const updatedAt = this.now().toISOString();
          this.log(`${provider.displayName} collection failed (read-error)`);
          return {
            id: provider.id,
            records: previous?.records ?? [],
            index: previous?.index ?? [],
            updatedAt,
            lastSuccessAt: previous?.lastSuccessAt,
            status: {
              id: provider.id,
              displayName: provider.displayName,
              capabilities: provider.capabilities,
              enabled: true,
              detected: previous?.status.detected ?? false,
              dataFound: previous?.status.dataFound ?? false,
              compatible: previous?.status.compatible ?? false,
              available: (previous?.records.length ?? 0) > 0,
              stale: (previous?.records.length ?? 0) > 0,
              error: true,
              message: previous?.records.length
                ? `${provider.displayName} could not be refreshed; showing the last valid snapshot`
                : `${provider.displayName} could not be read`,
              recordCount: previous?.records.length ?? 0,
              updatedAt,
              lastSuccessAt: previous?.lastSuccessAt,
              diagnostics,
            },
          } satisfies ProviderSnapshot;
        }
      }),
    );
    if (signal.aborted) {
      const error = new Error("Collection cancelled");
      error.name = "AbortError";
      throw error;
    }
    for (const snapshot of results) next.set(snapshot.id, snapshot);
    await this.cache.write([...next.values()]);
    if (signal.aborted) {
      const error = new Error("Collection cancelled");
      error.name = "AbortError";
      throw error;
    }
    this.snapshots = next;
    this.state = { ...this.state, cacheUpdatedAt: this.now().toISOString() };
  }

  /**
   * Normalized records from enabled providers, exposed so views can scope a
   * summary without re-parsing. Deduplication happens in analytics.
   */
  getRecords(): UsageRecord[] {
    return this.activeRecords();
  }

  private activeRecords(): UsageRecord[] {
    const enabled = new Set(this.providers.map((provider) => provider.id));
    return [...this.snapshots.values()]
      .filter((snapshot) => enabled.has(snapshot.id))
      .flatMap((snapshot) => snapshot.records);
  }

  private logDiagnostics(status: ProviderStatus): void {
    const reasons = status.diagnostics.issues
      .map((issue) => `${issue.reason}:${issue.count}`)
      .join(", ");
    this.log(`${status.displayName} diagnostics (${reasons || "no details"})`);
  }

  private setState(refreshState: RefreshState, lastRefreshAt?: string): void {
    this.state = {
      ...this.state,
      refreshState,
      lastRefreshAt: lastRefreshAt ?? this.state.lastRefreshAt,
    };
    this.emit();
  }

  private emit(): void {
    const state = this.getState();
    for (const listener of this.listeners) listener(state);
  }
}
