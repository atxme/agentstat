import { describe, expect, it } from "vitest";
import { projectDisplayLabel, providerDisplayName } from "../src/views/shared/project-label";

describe("project labels", () => {
  it("reduces absolute paths to the project folder", () => {
    expect(projectDisplayLabel("/home/alice/code/my-app")).toBe("my-app");
    expect(projectDisplayLabel("C:\\work\\sample-project")).toBe("sample-project");
  });

  it("decodes Claude Code project directories without the home prefix", () => {
    expect(projectDisplayLabel("-home-alice-AI-Usage")).toBe("AI-Usage");
    expect(projectDisplayLabel("-Users-jane-projects-site")).toBe("projects-site");
  });

  it("never leaks the user home path", () => {
    for (const raw of [
      "/home/alice/code/my-app",
      "-home-alice-AI-Usage",
      "-Users-jane-projects-site",
    ]) {
      expect(projectDisplayLabel(raw)).not.toContain("alice");
      expect(projectDisplayLabel(raw)).not.toContain("jane");
      expect(projectDisplayLabel(raw)).not.toContain("/");
    }
  });

  it("passes plain labels through and drops empty ones", () => {
    expect(projectDisplayLabel("standalone")).toBe("standalone");
    expect(projectDisplayLabel("   ")).toBeUndefined();
    expect(projectDisplayLabel(undefined)).toBeUndefined();
  });

  it("names providers consistently", () => {
    expect(providerDisplayName("codex")).toBe("Codex");
    expect(providerDisplayName("claude")).toBe("Claude Code");
    expect(providerDisplayName("future")).toBe("future");
  });
});
