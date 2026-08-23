import type { Dirent } from "node:fs";
import { access, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import {
  addIssue,
  emptyDiagnostics,
  reasonFromError,
  type CollectionDiagnostics,
} from "../diagnostics";

export interface CodexSources {
  home: string;
  files: string[];
  cliDetected: boolean;
  diagnostics: CollectionDiagnostics;
}

export interface DiscoveryFileSystem {
  access(path: string): Promise<void>;
  readdir(path: string): Promise<Dirent[]>;
}

const defaultFileSystem: DiscoveryFileSystem = {
  access: async (path) => access(path),
  readdir: async (path) => readdir(path, { withFileTypes: true }),
};

async function exists(path: string, fileSystem: DiscoveryFileSystem): Promise<boolean> {
  try {
    await fileSystem.access(path);
    return true;
  } catch {
    return false;
  }
}

async function findJsonlFiles(
  root: string,
  fileSystem: DiscoveryFileSystem,
  diagnostics: CollectionDiagnostics,
): Promise<string[]> {
  const files: string[] = [];
  async function visit(directory: string): Promise<void> {
    let entries;
    try {
      entries = await fileSystem.readdir(directory);
    } catch (error) {
      if (
        typeof error !== "object" ||
        error === null ||
        !("code" in error) ||
        error.code !== "ENOENT"
      ) {
        addIssue(diagnostics, "failed", reasonFromError(error));
      }
      return;
    }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(path);
    }
  }
  await visit(root);
  return files;
}

function pathCandidates(overrideHome?: string): string[] {
  const configured = overrideHome || process.env.CODEX_HOME;
  return configured ? [configured] : [join(homedir(), ".codex")];
}

async function cliDetected(fileSystem: DiscoveryFileSystem): Promise<boolean> {
  const explicit = process.env.CODEX_CLI_PATH;
  if (explicit && (await exists(explicit, fileSystem))) return true;

  const names = process.platform === "win32" ? ["codex.exe", "codex.cmd"] : ["codex"];
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    for (const name of names) {
      if (await exists(join(directory, name), fileSystem)) return true;
    }
  }
  return false;
}

export async function discoverCodexSources(
  overrideHome?: string,
  fileSystem: DiscoveryFileSystem = defaultFileSystem,
): Promise<CodexSources> {
  const homes = pathCandidates(overrideHome);
  const home = homes[0] ?? join(homedir(), ".codex");
  const files: string[] = [];
  const diagnostics = emptyDiagnostics();
  for (const directory of [join(home, "sessions"), join(home, "archived_sessions")]) {
    files.push(...(await findJsonlFiles(directory, fileSystem, diagnostics)));
  }

  return { home, files: files.sort(), cliDetected: await cliDetected(fileSystem), diagnostics };
}
