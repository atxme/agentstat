import { readFile } from "node:fs/promises";
import { deduplicateUsageRecords, type CollectionResult } from "../../domain/usage";
import type { UsageProvider } from "../provider";
import { discoverClaudeSources } from "./discovery";
import { parseClaudeSession } from "./parser";

export class ClaudeProvider implements UsageProvider {
  readonly id = "claude" as const;
  readonly displayName = "Claude Code";

  constructor(private readonly configDirOverride?: string) {}

  async collectUsage(): Promise<CollectionResult> {
    const sources = await discoverClaudeSources(this.configDirOverride);
    const collectedRecords = [];
    for (const path of sources.files) {
      try {
        const parsed = parseClaudeSession(await readFile(path, "utf8"), path);
        if (parsed) collectedRecords.push(parsed);
      } catch {
        // Continue collecting other sessions when a file is malformed or in-flight.
      }
    }

    const records = deduplicateUsageRecords(collectedRecords);
    const detected = sources.cliDetected || sources.files.length > 0;
    const message = sources.files.length
      ? `${sources.files.length} local session file${sources.files.length === 1 ? "" : "s"} found`
      : detected
        ? "Claude Code is installed, but no readable project JSONL files were found"
        : "Claude Code was not detected";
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
