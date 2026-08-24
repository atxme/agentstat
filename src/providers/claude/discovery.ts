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

export interface ClaudeSources {
  configDir: string;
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

function configDirectory(overrideConfigDir?: string): string {
  return overrideConfigDir || process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

async function findProjectFiles(
  root: string,
  fileSystem: DiscoveryFileSystem,
  diagnostics: CollectionDiagnostics,
): Promise<string[]> {
  const files: string[] = [];
  let projects;
  try {
    projects = await fileSystem.readdir(root);
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== "ENOENT"
    ) {
      addIssue(diagnostics, "failed", reasonFromError(error));
    }
    return files;
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    let entries;
    try {
      entries = await fileSystem.readdir(join(root, project.name));
    } catch (error) {
      addIssue(diagnostics, "failed", reasonFromError(error));
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith(".jsonl")) {
        files.push(join(root, project.name, entry.name));
      }
    }
  }
  return files;
}

async function cliDetected(fileSystem: DiscoveryFileSystem): Promise<boolean> {
  const names = process.platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"];
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    for (const name of names) {
      if (await exists(join(directory, name), fileSystem)) return true;
    }
  }
  return false;
}

export async function discoverClaudeSources(
  overrideConfigDir?: string,
  fileSystem: DiscoveryFileSystem = defaultFileSystem,
): Promise<ClaudeSources> {
  const configDir = configDirectory(overrideConfigDir);
  const projects = join(configDir, "projects");
  const diagnostics = emptyDiagnostics();
  const files = await findProjectFiles(projects, fileSystem, diagnostics);
  return {
    configDir,
    files: files.sort(),
    cliDetected: await cliDetected(fileSystem),
    diagnostics,
  };
}
