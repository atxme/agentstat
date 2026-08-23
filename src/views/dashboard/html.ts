import type { DashboardViewModel } from "./types";

export interface DashboardHtmlOptions {
  nonce: string;
  /** `webview.cspSource`, used to allow the bundled stylesheet. */
  cspSource: string;
  styleUri: string;
  scriptUri: string;
  model: DashboardViewModel;
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes text destined for HTML markup. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);
}

/**
 * Serializes the model for a `<script type="application/json">` island. `<` is
 * escaped so provider-supplied strings can never terminate the script element,
 * and line separators are escaped so the payload stays valid in every parser.
 */
export function serializeModel(model: DashboardViewModel): string {
  return JSON.stringify(model)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Webview shell. It carries no logic: the stylesheet and the bundled client
 * script own presentation, and the model is delivered as escaped JSON so the
 * first paint needs no round trip.
 */
export function renderDashboardHtml(options: DashboardHtmlOptions): string {
  const { nonce, cspSource, styleUri, scriptUri, model } = options;
  const csp = [
    "default-src 'none'",
    `img-src ${cspSource} data:`,
    `style-src ${cspSource}`,
    `font-src ${cspSource}`,
    `script-src 'nonce-${nonce}'`,
  ].join("; ");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(model.brand.name)}</title>
<link rel="stylesheet" href="${escapeHtml(styleUri)}" />
</head>
<body>
<a class="skip-link" href="#dashboard-content">Skip to usage data</a>
<div id="app" class="app" aria-busy="true">
<p class="boot" role="status">Loading ${escapeHtml(model.brand.name)}…</p>
</div>
<script type="application/json" id="agentstat-model" nonce="${escapeHtml(nonce)}">${serializeModel(model)}</script>
<script src="${escapeHtml(scriptUri)}" nonce="${escapeHtml(nonce)}"></script>
</body>
</html>`;
}
