import { readFile } from "node:fs/promises";
import { deduplicateUsageRecords, type CollectionResult } from "../../domain/usage";
import type { UsageProvider } from "../provider";
import { discoverCodexSources } from "./discovery";
import { parseCodexRollout } from "./parser";

export class CodexProvider implements UsageProvider {
  readonly id = "codex" as const;
  readonly displayName = "Codex";

  constructor(private readonly homeOverride?: string) {}

  async collectUsage(): Promise<CollectionResult> {
    const sources = await discoverCodexSources(this.homeOverride);
    const collectedRecords = [];
    for (const path of sources.files) {
      try {
        const parsed = parseCodexRollout(await readFile(path, "utf8"), path);
        if (parsed) collectedRecords.push(parsed);
      } catch {
        // One broken or actively-written transcript must not stop other sessions.
      }
    }

    const records = deduplicateUsageRecords(collectedRecords);
    const detected = sources.cliDetected || sources.files.length > 0;
    const message = sources.files.length
      ? `${sources.files.length} local session file${sources.files.length === 1 ? "" : "s"} found`
      : detected
        ? "Codex is installed, but no readable session JSONL files were found"
        : "Codex CLI was not detected";
    return {
      status: {
        provider: this.id,
        displayName: this.displayName,
        detected,
        available: sources.files.length > 0,
        message,
        recordCount: records.length,
      },
      records,
      files: sources.files,
    };
  }
}
