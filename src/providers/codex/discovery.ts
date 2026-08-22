import { access, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export interface CodexSources {
  home: string;
  files: string[];
  cliDetected: boolean;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function findJsonlFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  async function visit(directory: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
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

async function cliDetected(): Promise<boolean> {
  const explicit = process.env.CODEX_CLI_PATH;
  if (explicit && (await exists(explicit))) return true;

  const names = process.platform === "win32" ? ["codex.exe", "codex.cmd"] : ["codex"];
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    for (const name of names) {
      if (await exists(join(directory, name))) return true;
    }
  }
  return false;
}

export async function discoverCodexSources(overrideHome?: string): Promise<CodexSources> {
  const homes = pathCandidates(overrideHome);
  const home = homes[0] ?? join(homedir(), ".codex");
  const files: string[] = [];
  for (const directory of [join(home, "sessions"), join(home, "archived_sessions")]) {
    if (await exists(directory)) files.push(...(await findJsonlFiles(directory)));
  }

  return { home, files, cliDetected: await cliDetected() };
}

export async function fileSignature(
  path: string,
): Promise<{ size: number; mtimeMs: number } | undefined> {
  try {
    const info = await stat(path);
    return { size: info.size, mtimeMs: info.mtimeMs };
  } catch {
    return undefined;
  }
}
