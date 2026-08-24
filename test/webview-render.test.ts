// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UsageRecord } from "../src/domain/usage";
import type { ProviderStatus } from "../src/providers/provider";
import { providerStatus } from "./helpers";
import { record, segment } from "./helpers/usage";
import { buildDashboardData } from "../src/views/dashboard/query";
import type {
  DashboardQuery,
  DashboardViewModel,
  WebviewMessage,
} from "../src/views/dashboard/types";
import { buildDashboardViewModel } from "../src/views/dashboard/view-model";
import type { RenderContext } from "../src/views/dashboard/webview/context";
import { renderDashboard } from "../src/views/dashboard/webview/render";
import { createClientState } from "../src/views/dashboard/webview/state";

const NOW = new Date("2026-03-10T12:00:00.000Z");

function model(
  options: {
    records?: UsageRecord[];
    statuses?: ProviderStatus[];
    query?: Partial<DashboardQuery>;
    collectedAt?: string | undefined;
    collecting?: boolean;
    pricing?: boolean;
  } = {},
): DashboardViewModel {
  const query: DashboardQuery = { period: "7d", metric: "tokens", filters: {}, ...options.query };
  const records = options.records ?? [record()];
  const statuses = options.statuses ?? [providerStatus("codex")];
  return buildDashboardViewModel({
    data: buildDashboardData(records, statuses, query, NOW),
    query,
    statuses,
    pricing: { enabled: options.pricing ?? true, overrides: {} },
    collectedAt: "collectedAt" in options ? options.collectedAt : NOW.toISOString(),
    collecting: options.collecting ?? false,
    now: NOW,
  });
}

function render(viewModel: DashboardViewModel): { root: HTMLElement; sent: WebviewMessage[] } {
  const sent: WebviewMessage[] = [];
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const context: RenderContext = {
    model: viewModel,
    state: createClientState(viewModel),
    post: (message) => sent.push(message),
    update: vi.fn(),
  };
  renderDashboard(root, context);
  return { root, sent };
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe("webview rendering", () => {
  it("renders the full dashboard without touching innerHTML", () => {
    const { root } = render(model());
    expect(root.querySelector(".brand-name")?.textContent).toBe("Agentstat");
    expect(root.querySelectorAll(".kpi")).toHaveLength(7);
    expect(root.querySelectorAll(".chart-bar")).toHaveLength(7);
    expect(root.querySelectorAll(".panel")).toHaveLength(6);
    expect(root.querySelector("#dashboard-content")).not.toBeNull();
  });

  it("treats provider strings as text, never as markup", () => {
    const hostile = "<img src=x onerror=alert(1)>";
    const { root } = render(
      model({
        records: [
          record({
            project: hostile,
            segments: [segment({ model: hostile, inputTokens: 8, outputTokens: 2 })],
          }),
        ],
      }),
    );
    expect(root.querySelector("img")).toBeNull();
    expect(root.textContent).toContain(hostile);
  });

  it("exposes the period control as a radio group with one selected option", () => {
    const { root } = render(model());
    const group = root.querySelector('[role="radiogroup"][aria-label="Time period"]');
    expect(group?.querySelectorAll('[role="radio"]')).toHaveLength(4);
    const checked = group?.querySelectorAll('[aria-checked="true"]') ?? [];
    expect(checked).toHaveLength(1);
    expect(checked[0]?.textContent).toBe("7 days");
    expect(checked[0]?.getAttribute("tabindex")).toBe("0");
    expect(group?.querySelector('[aria-checked="false"]')?.getAttribute("tabindex")).toBe("-1");
  });

  it("sends the selected period to the host", () => {
    const { root, sent } = render(model());
    root.querySelector<HTMLButtonElement>('[data-period="30d"]')?.click();
    expect(sent).toEqual([{ type: "period", period: "30d" }]);
  });

  it("disables chart metrics analytics cannot plot and keeps a reason", () => {
    const { root, sent } = render(model());
    const group = root.querySelector('[role="radiogroup"][aria-label="Chart metric"]');
    // Requests has no daily series; sessions does, so only requests is refused.
    const requests = group?.querySelectorAll("button")[2];
    expect(requests?.hasAttribute("disabled")).toBe(true);
    expect(requests?.getAttribute("aria-disabled")).toBe("true");
    expect(requests?.title).toContain("not reported");
    requests?.click();
    expect(sent).toEqual([]);
    group?.querySelectorAll("button")[1]?.click();
    expect(sent).toEqual([{ type: "chart-metric", metric: "sessions" }]);
  });

  it("keeps every bar labelled and only one in the tab order", () => {
    const { root } = render(model());
    const bars = [...root.querySelectorAll<HTMLButtonElement>(".chart-bar-button")];
    expect(bars.every((bar) => (bar.getAttribute("aria-label") ?? "").length > 0)).toBe(true);
    expect(bars.filter((bar) => bar.getAttribute("tabindex") === "0")).toHaveLength(1);
    expect(bars.some((bar) => bar.getAttribute("aria-label")?.includes("No activity"))).toBe(true);
  });

  it("toggles a filter from a breakdown row", () => {
    const { root, sent } = render(model());
    const row = root.querySelector<HTMLButtonElement>("#breakdown-project-list .breakdown-row");
    expect(row?.getAttribute("aria-pressed")).toBe("false");
    expect(row?.textContent).toContain("api");
    row?.click();
    expect(sent).toEqual([
      { type: "toggle-filter", dimension: "project", value: "/home/alice/api" },
    ]);
  });

  it("renders removable chips for the active filters", () => {
    const { root, sent } = render(model({ query: { filters: { provider: ["Codex"] } } }));
    const chip = root.querySelector<HTMLButtonElement>(".chip");
    expect(chip?.textContent).toContain("Provider: Codex");
    chip?.click();
    expect(sent).toEqual([{ type: "toggle-filter", dimension: "provider", value: "Codex" }]);
  });

  it("presents sessions as a sortable table with expandable details", () => {
    const { root } = render(model());
    const table = root.querySelector(".sessions-table");
    expect(table?.querySelectorAll("th[aria-sort]")).toHaveLength(6);
    expect(table?.querySelector('th[aria-sort="descending"]')?.textContent).toContain("Started");
    const toggle = table?.querySelector(".session-toggle");
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(root.textContent).not.toContain(".jsonl");
  });

  it("shows the welcome screen instead of an empty dashboard", () => {
    const { root } = render(model({ records: [], statuses: [], collectedAt: undefined }));
    expect(root.querySelector(".empty-title")?.textContent).toContain("Welcome to Agentstat");
    expect(root.querySelectorAll(".kpi")).toHaveLength(0);
    expect(root.querySelector(".sessions-table")).toBeNull();
  });

  it("shows a skeleton while the first collection runs", () => {
    const { root } = render(
      model({ records: [], statuses: [], collectedAt: undefined, collecting: true }),
    );
    expect(root.getAttribute("aria-busy")).toBe("true");
    expect(root.querySelectorAll(".skeleton-block").length).toBeGreaterThan(0);
  });

  it("keeps the controls available when the selection is empty", () => {
    const { root } = render(model({ query: { filters: { model: ["nothing"] } } }));
    expect(root.querySelector(".empty-title")?.textContent).toContain("No sessions match");
    expect(root.querySelector('[role="radiogroup"][aria-label="Time period"]')).not.toBeNull();
    expect(root.querySelector(".filterbar")).not.toBeNull();
  });

  it("raises a stale notice with a refresh action", () => {
    const { root, sent } = render(model({ collectedAt: "2026-03-10T10:00:00.000Z" }));
    const notice = root.querySelector(".notice");
    expect(notice?.textContent).toContain("Data collected");
    notice?.querySelector<HTMLButtonElement>("button")?.click();
    expect(sent).toEqual([{ type: "refresh" }]);
  });

  it("routes header actions to the host", () => {
    const { root, sent } = render(model());
    root.querySelector<HTMLButtonElement>('[aria-label="Open Agentstat settings"]')?.click();
    root.querySelector<HTMLButtonElement>('[aria-label="View diagnostics output"]')?.click();
    expect(sent).toEqual([
      { type: "action", action: "open-settings" },
      { type: "action", action: "open-diagnostics" },
    ]);
  });

  it("marks unavailable values without ever writing a zero", () => {
    const { root } = render(
      model({
        records: [record({ segments: [segment({ model: "gpt-5-codex", cachedTokens: 5 })] })],
      }),
    );
    const tokens = root.querySelector(".kpi .kpi-value");
    expect(tokens?.classList.contains("is-unknown")).toBe(true);
    expect(tokens?.textContent).toContain("—");
    expect(tokens?.textContent).toContain("No request in this selection reported a token total");
    expect(tokens?.textContent).not.toContain("0");
  });
});
