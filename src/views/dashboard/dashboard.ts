import * as vscode from "vscode";
import type { AnalyticsSummary, UsagePeriod } from "../../services/analytics/analytics";
import type { UsageService } from "../../services/usage-service";

interface DashboardMessage {
  type: "refresh" | "period";
  period?: UsagePeriod;
}

function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function dashboardData(summary: AnalyticsSummary): object {
  return {
    ...summary,
    providerLabels: Object.fromEntries(
      summary.statuses.map((status) => [status.id, status.displayName]),
    ),
    recent: summary.recent.map((record) => ({
      provider: record.provider,
      sessionId: record.sessionId,
      timestamp: record.timestamp,
      model: record.model,
      project: record.project,
      tokens: record.tokens,
      durationMs: record.durationMs,
      requestCount: record.requestCount,
    })),
  };
}

export class DashboardController {
  private panel: vscode.WebviewPanel | undefined;
  private period: UsagePeriod;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly service: UsageService,
    private readonly onRefresh: () => Promise<void>,
    defaultPeriod: UsagePeriod = "7d",
  ) {
    this.period = defaultPeriod;
  }

  setDefaultPeriod(period: UsagePeriod): void {
    this.period = period;
  }

  async open(): Promise<void> {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.One);
      await this.render();
      return;
    }
    this.panel = vscode.window.createWebviewPanel(
      "agentstat.dashboard",
      "Agentstat",
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.panel.iconPath = vscode.Uri.joinPath(this.extensionUri, "resources", "activity-bar.svg");
    this.panel.onDidDispose(() => (this.panel = undefined));
    this.panel.webview.onDidReceiveMessage(async (message: DashboardMessage) => {
      if (message.type === "period" && message.period) this.period = message.period;
      if (message.type === "refresh") await this.onRefresh();
      await this.render();
    });
    await this.render();
  }

  async render(): Promise<void> {
    if (!this.panel) return;
    this.panel.webview.html = this.getHtml(dashboardData(this.service.summary(this.period)));
  }

  private getHtml(data: object): string {
    const nonce = `${Date.now()}${Math.random().toString(16).slice(2)}`;
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Agentstat</title>
  <style>
    :root { color-scheme: light dark; }
    body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); line-height: 1.45; padding: 24px 28px 40px; max-width: 1200px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 22px; }
    h1, h2, h3, p { margin: 0; } h1 { font-size: 22px; font-weight: 600; letter-spacing: -0.02em; } h2 { font-size: 14px; font-weight: 600; margin-bottom: 12px; }
    .muted { color: var(--vscode-descriptionForeground); } .toolbar { display: flex; gap: 6px; flex-wrap: wrap; }
    button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 3px; padding: 5px 9px; cursor: pointer; } button:hover { background: var(--vscode-button-hoverBackground); } button.secondary { color: var(--vscode-foreground); background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-widget-border); } button.selected { outline: 1px solid var(--vscode-focusBorder); }
    .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 20px; } .card, section { border: 1px solid var(--vscode-widget-border); background: var(--vscode-editorWidget-background); border-radius: 4px; } .card { padding: 14px; min-height: 70px; } .label { color: var(--vscode-descriptionForeground); font-size: 11px; text-transform: uppercase; letter-spacing: .07em; } .value { font-size: 23px; font-weight: 600; margin-top: 7px; }
    .layout { display: grid; grid-template-columns: 1.15fr .85fr; gap: 12px; } section { padding: 16px; margin-bottom: 12px; } .full { grid-column: 1 / -1; }
    .bars { display: grid; gap: 10px; } .bar-row { display: grid; grid-template-columns: minmax(90px, 1fr) minmax(100px, 2fr) auto; gap: 10px; align-items: center; font-size: 12px; } .track { height: 7px; background: var(--vscode-input-background); border-radius: 3px; overflow: hidden; } .fill { height: 100%; background: var(--vscode-textLink-foreground); border-radius: 3px; min-width: 2px; }
    .chart { min-height: 120px; display: flex; gap: 7px; align-items: end; border-bottom: 1px solid var(--vscode-widget-border); padding: 8px 4px 0; } .day { flex: 1; min-width: 10px; display: flex; flex-direction: column; align-items: center; justify-content: end; gap: 4px; height: 112px; } .column { width: 100%; max-width: 24px; background: var(--vscode-textLink-foreground); min-height: 2px; border-radius: 2px 2px 0 0; } .day span { color: var(--vscode-descriptionForeground); font-size: 9px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; } th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--vscode-widget-border); } th { color: var(--vscode-descriptionForeground); font-weight: 500; } .right { text-align: right; } .status { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; font-size: 12px; } .ok { color: var(--vscode-testing-iconPassed); } .warn { color: var(--vscode-editorWarning-foreground); }
    .empty { color: var(--vscode-descriptionForeground); padding: 8px 0; } @media (max-width: 750px) { body { padding: 18px; } .grid, .layout { grid-template-columns: 1fr 1fr; } .layout .full { grid-column: 1 / -1; } } @media (max-width: 480px) { .grid, .layout { grid-template-columns: 1fr; } .layout .full { grid-column: auto; } .header { flex-direction: column; } }
  </style>
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const data = ${safeJson(data)};
    const app = document.getElementById('app');
    const fmt = (value) => value === undefined ? '—' : new Intl.NumberFormat().format(value);
    const pct = (value) => Number.isFinite(value) ? value.toFixed(value >= 10 ? 0 : 1) + '%' : '—';
    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const duration = (value) => value === undefined ? '—' : value < 3600000 ? Math.round(value / 60000) + 'm' : (value / 3600000).toFixed(1) + 'h';
    const row = (item) => '<div class="bar-row"><span>' + esc(item.label) + '</span><span class="track"><span class="fill" style="width:' + Math.max(2, item.percent) + '%"></span></span><span class="right">' + pct(item.percent) + '</span></div>';
    const sections = (title, items, empty) => '<section><h2>' + title + '</h2>' + (items.length ? '<div class="bars">' + items.slice(0, 6).map(row).join('') + '</div>' : '<div class="empty">' + empty + '</div>') + '</section>';
    const maxDaily = Math.max(...data.daily.map((item) => item.totalTokens || 0), 1);
    const chart = data.daily.length ? data.daily.map((item) => '<div class="day" title="' + esc(item.day) + ': ' + fmt(item.totalTokens) + ' tokens"><div class="column" style="height:' + Math.max(2, ((item.totalTokens || 0) / maxDaily) * 96) + 'px"></div><span>' + esc(item.day.slice(5)) + '</span></div>').join('') : '<div class="empty">No token usage available for this period.</div>';
    const recent = data.recent.length ? '<table><thead><tr><th>Provider</th><th>Model</th><th>Project</th><th>When</th><th class="right">Tokens</th></tr></thead><tbody>' + data.recent.map((item) => '<tr><td>' + esc(data.providerLabels[item.provider] || item.provider) + '</td><td>' + esc(item.model || 'Unknown') + '</td><td>' + esc(item.project || 'Unknown') + '</td><td>' + esc(new Date(item.timestamp).toLocaleString()) + '</td><td class="right">' + fmt(item.tokens.total) + '</td></tr>').join('') + '</tbody></table>' : '<div class="empty">No sessions were found in this period.</div>';
    app.innerHTML = '<div class="header"><div><h1>Agentstat</h1><p class="muted">Local usage analytics for coding agents</p></div><div class="toolbar"><button class="secondary period-' + data.period + '" data-period="today">Today</button><button class="secondary period-' + data.period + '" data-period="7d">7 days</button><button class="secondary period-' + data.period + '" data-period="30d">30 days</button><button class="secondary period-' + data.period + '" data-period="all">All time</button><button id="refresh">Refresh</button></div></div><div class="grid"><div class="card"><div class="label">Total tokens</div><div class="value">' + fmt(data.totalTokens) + '</div></div><div class="card"><div class="label">Sessions</div><div class="value">' + fmt(data.sessions) + '</div></div><div class="card"><div class="label">Agent time</div><div class="value">' + duration(data.durationMs) + '</div></div><div class="card"><div class="label">Providers used</div><div class="value">' + fmt(data.providerCount) + '</div></div></div><div class="layout"><section class="full"><h2>Usage over time</h2><div class="chart">' + chart + '</div></section>' + sections('Provider breakdown', data.providers, 'No provider usage available.') + sections('Models', data.models, 'Model information is unavailable.') + sections('Projects', data.projects, 'Project information is unavailable.') + '<section class="full"><h2>Recent sessions</h2>' + recent + '</section><section class="full"><h2>Source status</h2>' + data.statuses.map((status) => '<div class="status"><span>' + esc(status.displayName) + '</span><span class="' + (status.stale || status.error ? 'warn' : status.available ? 'ok' : status.detected ? 'warn' : 'muted') + '">' + esc(status.message) + '</span></div>').join('') + '</section></div>';
    document.querySelectorAll('[data-period]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({type:'period', period:button.dataset.period})));
    document.getElementById('refresh').addEventListener('click', () => vscode.postMessage({type:'refresh'}));
  </script>
</body>
</html>`;
  }
}
