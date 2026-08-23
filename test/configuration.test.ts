import { isAbsolute, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  normalizeConfiguredPath,
  readAgentstatConfiguration,
  type ConfigurationReader,
} from "../src/configuration/configuration";

function reader(values: Record<string, unknown>): ConfigurationReader {
  return { get: <T>(section: string) => values[section] as T | undefined };
}

describe("Agentstat configuration", () => {
  it("expands home paths and keeps relative paths local to the extension host", () => {
    expect(normalizeConfiguredPath("~/sessions", "/safe/home")).toBe(
      join("/safe/home", "sessions"),
    );
    expect(isAbsolute(normalizeConfiguredPath("relative/provider") ?? "")).toBe(true);
    expect(normalizeConfiguredPath("~another-user/data", "/safe/home")).toBeUndefined();
  });

  it("loads provider enablement and the default period dynamically", () => {
    const configuration = readAgentstatConfiguration(
      reader({
        "providers.codex.enabled": false,
        "providers.claude.enabled": true,
        claudeConfigDir: "~/claude-data",
        defaultPeriod: "30d",
      }),
    );
    expect(configuration.providers.get("codex")?.enabled).toBe(false);
    expect(configuration.providers.get("claude")?.enabled).toBe(true);
    expect(configuration.providers.get("claude")?.sourceDirectory).toContain("claude-data");
    expect(configuration.defaultPeriod).toBe("30d");
    expect(configuration.issues).toEqual([]);
  });

  it("reports invalid configured paths without retaining them", () => {
    const configuration = readAgentstatConfiguration(reader({ codexHome: "~someone/data" }));
    expect(configuration.providers.get("codex")?.sourceDirectory).toBeUndefined();
    expect(configuration.issues).toEqual(["codexHome is not a valid local path"]);
  });
});
