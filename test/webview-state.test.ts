import { describe, expect, it } from "vitest";
import type { DashboardViewModel } from "../src/views/dashboard/types";
import { createClientState, restoreClientState } from "../src/views/dashboard/webview/state";

const model = {
  sessions: { rows: new Array(40).fill(null), pageSize: 15 },
} as unknown as DashboardViewModel;

describe("webview client state", () => {
  it("starts on the first page sorted by start time", () => {
    expect(createClientState(model)).toMatchObject({
      sessionSort: "started",
      sessionDirection: "desc",
      sessionVisible: 15,
    });
  });

  it("restores a previously persisted selection", () => {
    const restored = restoreClientState(
      {
        sessionSort: "tokens",
        sessionDirection: "asc",
        sessionSearch: "codex",
        sessionVisible: 30,
        expandedSessions: ["a", "b"],
        breakdownSort: { model: "sessions" },
        breakdownSearch: { project: "api" },
      },
      model,
    );
    expect(restored).toMatchObject({
      sessionSort: "tokens",
      sessionDirection: "asc",
      sessionSearch: "codex",
      sessionVisible: 30,
      expandedSessions: ["a", "b"],
    });
    expect(restored.breakdownSort.model).toBe("sessions");
    expect(restored.breakdownSort.provider).toBe("value");
    expect(restored.breakdownSearch.project).toBe("api");
  });

  it("falls back when the persisted value is unusable", () => {
    const restored = restoreClientState(
      {
        sessionSort: "nonsense",
        sessionDirection: 7,
        expandedSessions: [1, "ok"],
        sessionVisible: -3,
      },
      model,
    );
    expect(restored.sessionSort).toBe("started");
    expect(restored.sessionDirection).toBe("desc");
    expect(restored.expandedSessions).toEqual(["ok"]);
    expect(restored.sessionVisible).toBe(15);
  });

  it("ignores anything that is not an object", () => {
    expect(restoreClientState(null, model)).toEqual(createClientState(model));
    expect(restoreClientState("state", model)).toEqual(createClientState(model));
  });
});
