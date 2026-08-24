import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  buildUsageRecord,
  normalizeTokenUsage,
  type ProviderId,
  type TokenUsage,
  type UsageRecord,
  type UsageSegment,
} from "../../domain/usage";
import type { CollectionDiagnostics, DiagnosticIssue } from "../../providers/diagnostics";
import type { FileIndexEntry } from "../../providers/file-index";
import type { ProviderCapabilities, ProviderStatus } from "../../providers/provider";

export const CACHE_SCHEMA_VERSION = 2;

export interface ProviderSnapshot {
  id: ProviderId;
  records: UsageRecord[];
  status: ProviderStatus;
  index: FileIndexEntry[];
  updatedAt: string;
  lastSuccessAt?: string;
}

interface CacheDataV2 {
  schemaVersion: typeof CACHE_SCHEMA_VERSION;
  updatedAt: string;
  providers: ProviderSnapshot[];
}

interface CacheDataV1 {
  version: 1;
  updatedAt: string;
  records: unknown[];
  statuses: unknown[];
}

export interface CacheReadResult {
  schemaVersion: typeof CACHE_SCHEMA_VERSION;
  updatedAt?: string;
  snapshots: ProviderSnapshot[];
  corrupted: boolean;
  migrated: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isTimestamp(value: unknown): value is string {
  return isString(value) && Number.isFinite(new Date(value).getTime());
}

function isOptionalNumber(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === "number" && Number.isFinite(value) && value >= 0);
}

const TOTAL_SOURCES = new Set(["provider", "derived"]);

function tokenUsage(value: unknown): TokenUsage | undefined {
  if (!isObject(value)) return undefined;
  const fields = [
    value.inputTokens,
    value.outputTokens,
    value.cachedTokens,
    value.reasoningTokens,
    value.totalTokens,
  ];
  if (!fields.every(isOptionalNumber)) return undefined;
  // Derived fields are recomputed rather than trusted, so a cache written by an
  // older build cannot carry a stale completeness or total source forward.
  return normalizeTokenUsage({
    inputTokens: value.inputTokens as number | undefined,
    outputTokens: value.outputTokens as number | undefined,
    cachedTokens: value.cachedTokens as number | undefined,
    reasoningTokens: value.reasoningTokens as number | undefined,
    totalTokens: value.totalTokens as number | undefined,
    totalSource:
      isString(value.totalSource) && TOTAL_SOURCES.has(value.totalSource)
        ? (value.totalSource as "provider" | "derived")
        : undefined,
  });
}

function safeProject(value: unknown): string | undefined {
  if (!isString(value)) return undefined;
  return value.split(/[\\/]/).filter(Boolean).at(-1);
}

function usageSegment(value: unknown): UsageSegment | undefined {
  if (
    !isObject(value) ||
    !isString(value.id) ||
    !isTimestamp(value.timestamp) ||
    (value.model !== undefined && !isString(value.model))
  ) {
    return undefined;
  }
  const tokens = tokenUsage(value.tokens);
  if (!tokens) return undefined;
  return {
    id: value.id,
    timestamp: new Date(value.timestamp).toISOString(),
    model: value.model as string | undefined,
    tokens,
  };
}

function usageRecord(value: unknown): UsageRecord | undefined {
  if (
    !isObject(value) ||
    !isString(value.provider) ||
    !isString(value.sessionId) ||
    !isTimestamp(value.startedAt) ||
    !isTimestamp(value.endedAt) ||
    (value.project !== undefined && !isString(value.project)) ||
    !Array.isArray(value.segments)
  ) {
    return undefined;
  }
  const segments = value.segments.map(usageSegment);
  // One unreadable segment invalidates the session: a partial session would
  // silently under-report rather than be rebuilt from the provider files.
  if (segments.length === 0 || segments.some((segment) => segment === undefined)) return undefined;
  return buildUsageRecord({
    provider: value.provider,
    sessionId: value.sessionId,
    startedAt: new Date(value.startedAt).toISOString(),
    endedAt: new Date(value.endedAt).toISOString(),
    project: safeProject(value.project),
    segments: segments as UsageSegment[],
    sessionTokens: tokenUsage(value.tokens),
  });
}

function capabilities(value: unknown): ProviderCapabilities | undefined {
  if (!isObject(value)) return undefined;
  const keys: Array<keyof ProviderCapabilities> = [
    "tokens",
    "cachedTokens",
    "reasoningTokens",
    "models",
    "duration",
    "projects",
  ];
  if (!keys.every((key) => typeof value[key] === "boolean")) return undefined;
  return Object.fromEntries(
    keys.map((key) => [key, value[key]]),
  ) as unknown as ProviderCapabilities;
}

function diagnosticIssue(value: unknown): DiagnosticIssue | undefined {
  if (!isObject(value)) return undefined;
  const stages = ["skipped", "failed"];
  const reasons = [
    "permission",
    "invalid-json",
    "unsupported-schema",
    "incomplete-file",
    "read-error",
    "parse-error",
  ];
  if (
    !stages.includes(String(value.stage)) ||
    !reasons.includes(String(value.reason)) ||
    typeof value.count !== "number" ||
    !Number.isInteger(value.count) ||
    value.count < 1
  ) {
    return undefined;
  }
  return value as unknown as DiagnosticIssue;
}

function diagnostics(value: unknown): CollectionDiagnostics | undefined {
  if (!isObject(value) || !Array.isArray(value.issues)) return undefined;
  const counts = ["discovered", "read", "parsed", "skipped", "failed", "reused"] as const;
  if (
    !counts.every(
      (key) =>
        typeof value[key] === "number" &&
        Number.isInteger(value[key]) &&
        (value[key] as number) >= 0,
    )
  ) {
    return undefined;
  }
  const issues = value.issues.map(diagnosticIssue);
  if (issues.some((issue) => !issue)) return undefined;
  return {
    discovered: value.discovered as number,
    read: value.read as number,
    parsed: value.parsed as number,
    skipped: value.skipped as number,
    failed: value.failed as number,
    reused: value.reused as number,
    issues: issues as DiagnosticIssue[],
  };
}

function providerStatus(value: unknown): ProviderStatus | undefined {
  if (!isObject(value)) return undefined;
  const caps = capabilities(value.capabilities);
  const details = diagnostics(value.diagnostics);
  if (
    !isString(value.id) ||
    !isString(value.displayName) ||
    !caps ||
    !details ||
    !["enabled", "detected", "dataFound", "compatible", "available", "stale", "error"].every(
      (key) => typeof value[key] === "boolean",
    ) ||
    !isString(value.message) ||
    typeof value.recordCount !== "number" ||
    !Number.isInteger(value.recordCount) ||
    value.recordCount < 0 ||
    (value.updatedAt !== undefined && !isTimestamp(value.updatedAt)) ||
    (value.lastSuccessAt !== undefined && !isTimestamp(value.lastSuccessAt))
  ) {
    return undefined;
  }
  return {
    id: value.id,
    displayName: value.displayName,
    capabilities: caps,
    enabled: value.enabled as boolean,
    detected: value.detected as boolean,
    dataFound: value.dataFound as boolean,
    compatible: value.compatible as boolean,
    available: value.available as boolean,
    stale: value.stale as boolean,
    error: value.error as boolean,
    message: value.message,
    recordCount: value.recordCount,
    updatedAt: value.updatedAt as string | undefined,
    lastSuccessAt: value.lastSuccessAt as string | undefined,
    diagnostics: details,
  };
}

function fileIndexEntry(value: unknown): FileIndexEntry | undefined {
  if (
    !isObject(value) ||
    !isString(value.key) ||
    !isString(value.provider) ||
    typeof value.parserVersion !== "number" ||
    !Number.isInteger(value.parserVersion) ||
    value.parserVersion < 1 ||
    typeof value.size !== "number" ||
    value.size < 0 ||
    typeof value.mtimeMs !== "number" ||
    !Number.isFinite(value.mtimeMs) ||
    (value.outcome !== "parsed" && value.outcome !== "skipped")
  ) {
    return undefined;
  }
  const record = value.record === undefined ? undefined : usageRecord(value.record);
  if (value.outcome === "parsed" && !record) return undefined;
  if (
    value.skipReason !== undefined &&
    value.skipReason !== "unsupported-schema" &&
    value.skipReason !== "incomplete-file"
  ) {
    return undefined;
  }
  return {
    key: value.key,
    provider: value.provider,
    parserVersion: value.parserVersion,
    size: value.size,
    mtimeMs: value.mtimeMs,
    outcome: value.outcome,
    skipReason: value.skipReason as FileIndexEntry["skipReason"],
    record,
  };
}

function providerSnapshot(value: unknown): ProviderSnapshot | undefined {
  if (
    !isObject(value) ||
    !isString(value.id) ||
    !Array.isArray(value.records) ||
    !Array.isArray(value.index) ||
    !isTimestamp(value.updatedAt) ||
    (value.lastSuccessAt !== undefined && !isTimestamp(value.lastSuccessAt))
  ) {
    return undefined;
  }
  const records = value.records.map(usageRecord);
  const index = value.index.map(fileIndexEntry);
  const status = providerStatus(value.status);
  if (records.some((record) => !record) || index.some((entry) => !entry) || !status)
    return undefined;
  if (
    status.id !== value.id ||
    status.recordCount !== records.length ||
    records.some((record) => record?.provider !== value.id) ||
    index.some((entry) => entry?.provider !== value.id)
  ) {
    return undefined;
  }
  return {
    id: value.id,
    records: records as UsageRecord[],
    status,
    index: index as FileIndexEntry[],
    updatedAt: value.updatedAt,
    lastSuccessAt: value.lastSuccessAt as string | undefined,
  };
}

function safeSnapshot(snapshot: ProviderSnapshot): ProviderSnapshot {
  const records = snapshot.records
    .map((record) => usageRecord(record))
    .filter(Boolean) as UsageRecord[];
  const index = snapshot.index
    .map((entry) => fileIndexEntry(entry))
    .filter((entry): entry is FileIndexEntry => entry !== undefined);
  return {
    ...snapshot,
    records,
    index,
    status: { ...snapshot.status, capabilities: { ...snapshot.status.capabilities } },
  };
}

function emptyCapabilities(): ProviderCapabilities {
  return {
    tokens: false,
    cachedTokens: false,
    reasoningTokens: false,
    models: false,
    duration: false,
    projects: false,
  };
}

function emptyDiagnostics(): CollectionDiagnostics {
  return { discovered: 0, read: 0, parsed: 0, skipped: 0, failed: 0, reused: 0, issues: [] };
}

function migrateV1(value: CacheDataV1): ProviderSnapshot[] | undefined {
  if (
    !isTimestamp(value.updatedAt) ||
    !Array.isArray(value.records) ||
    !Array.isArray(value.statuses)
  ) {
    return undefined;
  }
  const records = value.records.map(usageRecord);
  if (records.some((record) => !record)) return undefined;
  const grouped = new Map<ProviderId, UsageRecord[]>();
  for (const record of records as UsageRecord[]) {
    grouped.set(record.provider, [...(grouped.get(record.provider) ?? []), record]);
  }
  for (const candidate of value.statuses) {
    if (isObject(candidate) && isString(candidate.provider) && !grouped.has(candidate.provider)) {
      grouped.set(candidate.provider, []);
    }
  }
  return [...grouped.entries()].map(([id, providerRecords]) => {
    const legacy = value.statuses.find(
      (candidate) => isObject(candidate) && candidate.provider === id,
    ) as Record<string, unknown> | undefined;
    const detected = legacy?.detected === true;
    const available = providerRecords.length > 0;
    const displayName = isString(legacy?.displayName) ? legacy.displayName : id;
    return {
      id,
      records: providerRecords,
      index: [],
      updatedAt: value.updatedAt,
      lastSuccessAt: value.updatedAt,
      status: {
        id,
        displayName,
        capabilities: emptyCapabilities(),
        enabled: true,
        detected,
        dataFound: available,
        compatible: available,
        available,
        stale: false,
        error: false,
        message: isString(legacy?.message)
          ? legacy.message
          : `${providerRecords.length} sessions cached`,
        recordCount: providerRecords.length,
        updatedAt: value.updatedAt,
        lastSuccessAt: value.updatedAt,
        diagnostics: emptyDiagnostics(),
      },
    };
  });
}

function errorCode(error: unknown): string | undefined {
  return isObject(error) && typeof error.code === "string" ? error.code : undefined;
}

export class UsageCache {
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly storageDirectory: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private get filePath(): string {
    return join(this.storageDirectory, "usage-cache.json");
  }

  async read(): Promise<CacheReadResult> {
    try {
      const parsed = JSON.parse(await readFile(this.filePath, "utf8")) as unknown;
      if (isObject(parsed) && parsed.schemaVersion === CACHE_SCHEMA_VERSION) {
        if (!isTimestamp(parsed.updatedAt) || !Array.isArray(parsed.providers)) {
          return this.emptyRead(true);
        }
        const snapshots = parsed.providers.map(providerSnapshot);
        if (snapshots.some((snapshot) => !snapshot)) return this.emptyRead(true);
        return {
          schemaVersion: CACHE_SCHEMA_VERSION,
          updatedAt: parsed.updatedAt,
          snapshots: snapshots as ProviderSnapshot[],
          corrupted: false,
          migrated: false,
        };
      }
      if (isObject(parsed) && parsed.version === 1) {
        const snapshots = migrateV1(parsed as unknown as CacheDataV1);
        if (!snapshots) return this.emptyRead(true);
        await this.write(snapshots);
        return {
          schemaVersion: CACHE_SCHEMA_VERSION,
          updatedAt: this.now().toISOString(),
          snapshots,
          corrupted: false,
          migrated: true,
        };
      }
      return this.emptyRead(true);
    } catch (error) {
      return this.emptyRead(errorCode(error) !== "ENOENT");
    }
  }

  write(snapshots: readonly ProviderSnapshot[]): Promise<void> {
    const operation = this.writeQueue.then(() => this.writeNow(snapshots));
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  clear(): Promise<void> {
    const operation = this.writeQueue.then(async () => {
      await rm(this.filePath, { force: true });
      try {
        const entries = await readdir(this.storageDirectory);
        await Promise.all(
          entries
            .filter(
              (entry) =>
                entry.startsWith(`${basename(this.filePath)}.tmp-`) ||
                entry.startsWith(`${basename(this.filePath)}.bak-`),
            )
            .map((entry) => rm(join(this.storageDirectory, entry), { force: true })),
        );
      } catch (error) {
        if (errorCode(error) !== "ENOENT") throw error;
      }
    });
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  private emptyRead(corrupted: boolean): CacheReadResult {
    return {
      schemaVersion: CACHE_SCHEMA_VERSION,
      snapshots: [],
      corrupted,
      migrated: false,
    };
  }

  private async writeNow(snapshots: readonly ProviderSnapshot[]): Promise<void> {
    await mkdir(this.storageDirectory, { recursive: true });
    const suffix = `${process.pid}-${randomUUID()}`;
    const tempPath = `${this.filePath}.tmp-${suffix}`;
    const backupPath = `${this.filePath}.bak-${suffix}`;
    const data: CacheDataV2 = {
      schemaVersion: CACHE_SCHEMA_VERSION,
      updatedAt: this.now().toISOString(),
      providers: snapshots.map(safeSnapshot),
    };
    await writeFile(tempPath, JSON.stringify(data), { encoding: "utf8", flag: "wx" });
    try {
      await rename(tempPath, this.filePath);
    } catch (error) {
      if (errorCode(error) !== "EEXIST" && errorCode(error) !== "EPERM") {
        await rm(tempPath, { force: true });
        throw error;
      }
      let backedUp = false;
      try {
        await rename(this.filePath, backupPath);
        backedUp = true;
        await rename(tempPath, this.filePath);
        await rm(backupPath, { force: true });
      } catch (replacementError) {
        await rm(tempPath, { force: true });
        if (backedUp) {
          try {
            await rename(backupPath, this.filePath);
          } catch {
            // Preserve the original replacement error without exposing filesystem paths.
          }
        }
        throw replacementError;
      }
    }
  }
}
