import { describe, expect, it } from "vitest";
import type { UsageRecord } from "../src/domain/usage";
import type { ProviderStatus } from "../src/providers/provider";
import { escapeHtml, renderDashboardHtml, serializeModel } from "../src/views/dashboard/html";
import { record, segment } from "./helpers/usage";
import { buildDashboardData } from "../src/views/dashboard/query";
import type { DashboardViewModel } from "../src/views/dashboard/types";
import { buildDashboardViewModel } from "../src/views/dashboard/view-model";

const NOW = new Date("2026-03-10T12:00:00.000Z");

function model(records: UsageRecord[], statuses: ProviderStatus[] = []): DashboardViewModel {
  const query = { period: "7d", metric: "tokens", filters: {} } as const;
  return buildDashboardViewModel({
    data: buildDashboardData(records, statuses, query, NOW),
    query,
    statuses,
    pricing: { enabled: true, overrides: {} },
    collectedAt: NOW.toISOString(),
    collecting: false,
    now: NOW,
  });
}

function html(records: UsageRecord[] = [], statuses: ProviderStatus[] = []): string {
  return renderDashboardHtml({
    nonce: "test-nonce",
    cspSource: "vscode-resource://host",
    styleUri: "vscode-resource://host/media/dashboard.css",
    scriptUri: "vscode-resource://host/dist/webview/dashboard.js",
    model: model(records, statuses),
  });
}

describe("dashboard html shell", () => {
  it("locks the webview down with a nonce-based policy", () => {
    const output = html();
    expect(output).toContain("default-src &#39;none&#39;");
    expect(output).toContain("script-src &#39;nonce-test-nonce&#39;");
    expect(output).toContain("style-src vscode-resource://host");
    expect(output).not.toContain("unsafe-inline");
    expect(output).not.toContain("unsafe-eval");
  });

  it("loads presentation from external assets instead of inline code", () => {
    const output = html();
    expect(output).toContain(
      '<link rel="stylesheet" href="vscode-resource://host/media/dashboard.css"',
    );
    expect(output).toContain('src="vscode-resource://host/dist/webview/dashboard.js"');
    expect(output.match(/nonce="test-nonce"/g)).toHaveLength(2);
  });

  it("keeps the page navigable before the client script runs", () => {
    const output = html();
    expect(output).toContain('<a class="skip-link"');
    expect(output).toContain('<html lang="en">');
    expect(output).toContain("<title>Agentstat</title>");
  });

  it("escapes markup in provider-supplied strings", () => {
    const hostile = "</script><img src=x onerror=alert(1)>";
    const output = html([
      record({
        sessionId: hostile,
        project: hostile,
        segments: [segment({ model: hostile, inputTokens: 8, outputTokens: 2 })],
      }),
    ]);
    expect(output).not.toContain("</script><img");
    expect(output).toContain("\\u003c/script\\u003e");
    expect(output.match(/<\/script>/g)).toHaveLength(2);
  });

  it("escapes every HTML metacharacter", () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
    expect(escapeHtml(undefined)).toBe("");
  });

  it("escapes separators that would break the JSON island", () => {
    expect(serializeModel({ brand: { name: "a\u2028b\u2029c" } } as DashboardViewModel)).toContain(
      "a\\u2028b\\u2029c",
    );
  });

  it("embeds a model the client can parse without a round trip", () => {
    const output = html();
    const payload = output.slice(
      output.indexOf('id="agentstat-model" nonce="test-nonce">') +
        'id="agentstat-model" nonce="test-nonce">'.length,
      output.indexOf("</script>"),
    );
    const parsed = JSON.parse(
      payload.replace(/\\u003c/g, "<").replace(/\\u003e/g, ">"),
    ) as DashboardViewModel;
    expect(parsed.brand.name).toBe("Agentstat");
    expect(parsed.state).toBe("welcome");
  });
});
