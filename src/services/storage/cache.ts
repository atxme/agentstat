import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ProviderStatus, UsageRecord } from "../../domain/usage";

interface CacheData {
  version: 2;
  updatedAt: string;
  records: UsageRecord[];
  statuses: ProviderStatus[];
}

export class UsageCache {
  constructor(private readonly storageDirectory: string) {}

  private get filePath(): string {
    return join(this.storageDirectory, "usage-cache.json");
  }

  async read(): Promise<{ records: UsageRecord[]; statuses: ProviderStatus[] }> {
    try {
      const parsed = JSON.parse(await readFile(this.filePath, "utf8")) as Partial<CacheData>;
      if (
        parsed.version !== 2 ||
        !Array.isArray(parsed.records) ||
        !Array.isArray(parsed.statuses)
      ) {
        return { records: [], statuses: [] };
      }
      return { records: parsed.records, statuses: parsed.statuses };
    } catch {
      // A corrupt cache is disposable; provider files remain the source of truth.
      return { records: [], statuses: [] };
    }
  }

  async write(records: UsageRecord[], statuses: ProviderStatus[]): Promise<void> {
    await mkdir(this.storageDirectory, { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    const data: CacheData = { version: 2, updatedAt: new Date().toISOString(), records, statuses };
    await writeFile(tempPath, JSON.stringify(data), "utf8");
    await rename(tempPath, this.filePath);
  }

  async clear(): Promise<void> {
    await rm(this.filePath, { force: true });
  }
}
