import { access, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export interface ClaudeSources {
  configDir: string;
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

function configDirectory(overrideConfigDir?: string): string {
  return overrideConfigDir || process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

async function findProjectFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  let projects;
  try {
    projects = await readdir(root, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    let entries;
    try {
      entries = await readdir(join(root, project.name), { withFileTypes: true });
    } catch {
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

async function cliDetected(): Promise<boolean> {
  const names = process.platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"];
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    for (const name of names) {
      if (await exists(join(directory, name))) return true;
    }
  }
  return false;
}

export async function discoverClaudeSources(overrideConfigDir?: string): Promise<ClaudeSources> {
  const configDir = configDirectory(overrideConfigDir);
  const projects = join(configDir, "projects");
  const files = (await exists(projects)) ? await findProjectFiles(projects) : [];
  return { configDir, files, cliDetected: await cliDetected() };
}
