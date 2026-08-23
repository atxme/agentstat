import { homedir } from "node:os";
import { isAbsolute, normalize, parse, resolve } from "node:path";
import type { ProviderId } from "../domain/usage";
import type { ProviderRuntimeConfiguration } from "../providers/registry";
import type { UsagePeriod } from "../services/analytics/analytics";

export interface ConfigurationReader {
  get<T>(section: string): T | undefined;
}

export interface AgentstatConfiguration {
  providers: ReadonlyMap<ProviderId, ProviderRuntimeConfiguration>;
  defaultPeriod: UsagePeriod;
  issues: string[];
}

export function normalizeConfiguredPath(value: unknown, userHome = homedir()): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes("\0") || /^~[^/\\]/.test(trimmed)) return undefined;
  const expanded =
    trimmed === "~"
      ? userHome
      : trimmed.startsWith("~/") || trimmed.startsWith("~\\")
        ? resolve(userHome, trimmed.slice(2))
        : trimmed;
  const normalized = normalize(isAbsolute(expanded) ? expanded : resolve(expanded));
  return normalized === parse(normalized).root ? normalized : normalized.replace(/[\\/]$/, "");
}

function providerConfiguration(
  reader: ConfigurationReader,
  id: ProviderId,
  pathSetting: string,
  issues: string[],
): ProviderRuntimeConfiguration {
  const rawPath = reader.get<unknown>(pathSetting);
  const sourceDirectory = normalizeConfiguredPath(rawPath);
  if (typeof rawPath === "string" && rawPath.trim() && !sourceDirectory) {
    issues.push(`${pathSetting} is not a valid local path`);
  }
  return {
    enabled: reader.get<boolean>(`providers.${id}.enabled`) !== false,
    sourceDirectory,
  };
}

export function readAgentstatConfiguration(reader: ConfigurationReader): AgentstatConfiguration {
  const issues: string[] = [];
  const configuredPeriod = reader.get<string>("defaultPeriod");
  const defaultPeriod: UsagePeriod = ["today", "7d", "30d", "all"].includes(configuredPeriod ?? "")
    ? (configuredPeriod as UsagePeriod)
    : "7d";
  return {
    providers: new Map([
      ["codex", providerConfiguration(reader, "codex", "codexHome", issues)],
      ["claude", providerConfiguration(reader, "claude", "claudeConfigDir", issues)],
    ]),
    defaultPeriod,
    issues,
  };
}
