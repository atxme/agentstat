import type { CollectionDiagnostics } from "../diagnostics";
import { mergeDiagnostics } from "../diagnostics";
import {
  collectIncrementally,
  recordsFromFileIndex,
  type FileIndexEntry,
  type FileSignature,
} from "../file-index";
import type {
  CollectionOptions,
  CollectionResult,
  ProviderCapabilities,
  UsageProvider,
} from "../provider";
import { discoverClaudeSources, type DiscoveryFileSystem } from "./discovery";
import { parseClaudeSession } from "./parser";

const PARSER_VERSION = 2;

export interface ClaudeProviderDependencies {
  discoveryFileSystem?: DiscoveryFileSystem;
  readTextFile?: (path: string) => Promise<string>;
  getFileSignature?: (path: string) => Promise<FileSignature | undefined>;
  now?: () => Date;
}

function statusMessage(
  detected: boolean,
  fileCount: number,
  recordCount: number,
  diagnostics: CollectionDiagnostics,
): string {
  if (diagnostics.failed > 0) {
    return `${recordCount} session${recordCount === 1 ? "" : "s"} available; ${diagnostics.failed} file error${diagnostics.failed === 1 ? "" : "s"}`;
  }
  if (diagnostics.skipped > 0) {
    return `${recordCount} session${recordCount === 1 ? "" : "s"} available; ${diagnostics.skipped} file${diagnostics.skipped === 1 ? "" : "s"} incomplete or incompatible`;
  }
  if (fileCount > 0) {
    return `${fileCount} local session file${fileCount === 1 ? "" : "s"} found`;
  }
  return detected
    ? "Claude Code is installed, but no project data was found"
    : "Claude Code was not detected";
}

export class ClaudeProvider implements UsageProvider {
  static readonly capabilities: ProviderCapabilities = {
    tokens: true,
    cachedTokens: true,
    reasoningTokens: false,
    models: true,
    duration: true,
    projects: true,
  };

  readonly id = "claude" as const;
  readonly displayName = "Claude Code";
  readonly capabilities = ClaudeProvider.capabilities;

  constructor(
    private readonly configDirOverride?: string,
    private readonly dependencies: ClaudeProviderDependencies = {},
  ) {}

  async collectUsage(options: CollectionOptions = {}): Promise<CollectionResult> {
    const sources = await discoverClaudeSources(
      this.configDirOverride,
      this.dependencies.discoveryFileSystem,
    );
    const collected = await collectIncrementally({
      provider: this.id,
      parserVersion: PARSER_VERSION,
      files: sources.files,
      previousIndex: options.previousIndex,
      parse: parseClaudeSession,
      signal: options.signal,
      readTextFile: this.dependencies.readTextFile,
      getFileSignature: this.dependencies.getFileSignature,
    });
    const diagnostics = mergeDiagnostics(sources.diagnostics, collected.diagnostics);
    const index: FileIndexEntry[] =
      sources.diagnostics.failed > 0
        ? [
            ...collected.index,
            ...(options.previousIndex ?? []).filter(
              (previous) => !collected.index.some((current) => current.key === previous.key),
            ),
          ]
        : collected.index;
    const records = recordsFromFileIndex(index);
    const detected = sources.cliDetected || sources.files.length > 0 || diagnostics.failed > 0;
    const timestamp = (this.dependencies.now ?? (() => new Date()))().toISOString();
    const stale =
      diagnostics.failed > 0 ||
      diagnostics.issues.some(
        (issue) => issue.reason === "incomplete-file" || issue.reason === "unsupported-schema",
      );
    return {
      status: {
        id: this.id,
        displayName: this.displayName,
        capabilities: this.capabilities,
        enabled: true,
        detected,
        dataFound: sources.files.length > 0 || (diagnostics.failed > 0 && index.length > 0),
        compatible: diagnostics.parsed > 0 || records.length > 0,
        available: records.length > 0,
        stale,
        error: diagnostics.failed > 0,
        message: statusMessage(detected, sources.files.length, records.length, diagnostics),
        recordCount: records.length,
        updatedAt: timestamp,
        lastSuccessAt: stale ? undefined : timestamp,
        diagnostics,
      },
      records,
      index,
    };
  }
}
