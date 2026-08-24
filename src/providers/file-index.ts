import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import type { ProviderId, UsageRecord } from "../domain/usage";
import {
  addIssue,
  emptyDiagnostics,
  reasonFromError,
  type CollectionDiagnostics,
  type DiagnosticReason,
} from "./diagnostics";

export interface FileSignature {
  size: number;
  mtimeMs: number;
}

export interface FileIndexEntry extends FileSignature {
  key: string;
  provider: ProviderId;
  parserVersion: number;
  outcome: "parsed" | "skipped";
  skipReason?: "unsupported-schema" | "incomplete-file";
  record?: UsageRecord;
}

export interface IncrementalCollection {
  records: UsageRecord[];
  index: FileIndexEntry[];
  diagnostics: CollectionDiagnostics;
}

export interface IncrementalCollectionOptions {
  provider: ProviderId;
  parserVersion: number;
  files: readonly string[];
  previousIndex?: readonly FileIndexEntry[];
  parse: (content: string, sourcePath: string) => UsageRecord | undefined;
  signal?: AbortSignal;
  concurrency?: number;
  readTextFile?: (path: string) => Promise<string>;
  getFileSignature?: (path: string) => Promise<FileSignature | undefined>;
}

export async function fileSignature(path: string): Promise<FileSignature | undefined> {
  try {
    const info = await stat(path);
    return info.isFile() ? { size: info.size, mtimeMs: info.mtimeMs } : undefined;
  } catch {
    return undefined;
  }
}

export function fileIndexKey(provider: ProviderId, path: string): string {
  const normalized = process.platform === "win32" ? path.toLowerCase() : path;
  return createHash("sha256").update(`${provider}\0${normalized}`).digest("hex");
}

function abortIfRequested(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error("Collection cancelled");
    error.name = "AbortError";
    throw error;
  }
}

function contentProblem(content: string): DiagnosticReason | undefined {
  const lines = content.split(/\r?\n/);
  let invalid = 0;
  let lastNonEmpty = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index]?.trim()) lastNonEmpty = index;
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]?.trim();
    if (!line) continue;
    try {
      JSON.parse(line);
    } catch {
      invalid += 1;
      if (index === lastNonEmpty && !content.endsWith("\n")) return "incomplete-file";
    }
  }
  return invalid > 0 ? "invalid-json" : undefined;
}

function safeRecord(record: UsageRecord): UsageRecord {
  const persistable = { ...record };
  delete persistable.sourcePath;
  const projectParts = persistable.project?.split(/[\\/]/).filter(Boolean);
  return {
    ...persistable,
    project: projectParts?.at(-1),
    tokens: { ...persistable.tokens },
  };
}

export function recordsFromFileIndex(index: readonly FileIndexEntry[]): UsageRecord[] {
  const selected = new Map<string, { record: UsageRecord; mtimeMs: number; key: string }>();
  for (const entry of index) {
    if (!entry.record) continue;
    const identity = `${entry.record.provider}\0${entry.record.sessionId}`;
    const current = selected.get(identity);
    if (
      !current ||
      entry.mtimeMs > current.mtimeMs ||
      (entry.mtimeMs === current.mtimeMs && entry.key.localeCompare(current.key) < 0)
    ) {
      selected.set(identity, { record: entry.record, mtimeMs: entry.mtimeMs, key: entry.key });
    }
  }
  return [...selected.values()]
    .map(({ record }) => record)
    .sort((left, right) => left.sessionId.localeCompare(right.sessionId));
}

export async function collectIncrementally(
  options: IncrementalCollectionOptions,
): Promise<IncrementalCollection> {
  const diagnostics = emptyDiagnostics();
  const previous = new Map((options.previousIndex ?? []).map((entry) => [entry.key, entry]));
  const files = [...new Set(options.files)].sort();
  diagnostics.discovered = files.length;
  const next: Array<FileIndexEntry | undefined> = new Array(files.length);
  const readTextFile = options.readTextFile ?? ((path: string) => readFile(path, "utf8"));
  const getSignature = options.getFileSignature ?? fileSignature;
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (true) {
      abortIfRequested(options.signal);
      const position = cursor;
      cursor += 1;
      const path = files[position];
      if (path === undefined) return;
      const key = fileIndexKey(options.provider, path);
      const old = previous.get(key);
      let signature: FileSignature | undefined;
      try {
        signature = await getSignature(path);
      } catch (error) {
        addIssue(diagnostics, "failed", reasonFromError(error));
        if (old) next[position] = old;
        continue;
      }
      if (!signature) {
        addIssue(diagnostics, "failed", "read-error");
        if (old) next[position] = old;
        continue;
      }
      if (
        old?.provider === options.provider &&
        old.parserVersion === options.parserVersion &&
        old.size === signature.size &&
        old.mtimeMs === signature.mtimeMs
      ) {
        next[position] = old;
        diagnostics.reused += 1;
        if (old.outcome === "parsed") diagnostics.parsed += 1;
        else addIssue(diagnostics, "skipped", old.skipReason ?? "unsupported-schema");
        continue;
      }

      let content: string;
      try {
        content = await readTextFile(path);
        diagnostics.read += 1;
      } catch (error) {
        addIssue(diagnostics, "failed", reasonFromError(error));
        if (old) next[position] = old;
        continue;
      }
      abortIfRequested(options.signal);
      const problem = contentProblem(content);
      if (problem === "invalid-json") {
        addIssue(diagnostics, "failed", problem);
        if (old) next[position] = old;
        continue;
      }
      if (problem === "incomplete-file") {
        addIssue(diagnostics, "skipped", problem);
        next[position] = old?.record
          ? old
          : {
              key,
              provider: options.provider,
              parserVersion: options.parserVersion,
              ...signature,
              outcome: "skipped",
              skipReason: problem,
            };
        continue;
      }
      let parsed: UsageRecord | undefined;
      try {
        parsed = options.parse(content, path);
      } catch {
        addIssue(diagnostics, "failed", "parse-error");
        if (old) next[position] = old;
        continue;
      }
      if (!parsed) {
        const reason = "unsupported-schema";
        addIssue(diagnostics, "skipped", reason);
        next[position] = {
          key,
          provider: options.provider,
          parserVersion: options.parserVersion,
          ...signature,
          outcome: "skipped",
          skipReason: reason,
        };
        continue;
      }
      diagnostics.parsed += 1;
      next[position] = {
        key,
        provider: options.provider,
        parserVersion: options.parserVersion,
        ...signature,
        outcome: "parsed",
        record: safeRecord(parsed),
      };
    }
  };

  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 8, files.length || 1));
  await Promise.all(Array.from({ length: concurrency }, worker));
  const index = next.filter((entry): entry is FileIndexEntry => entry !== undefined);
  return { records: recordsFromFileIndex(index), index, diagnostics };
}
