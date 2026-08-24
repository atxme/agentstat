import * as vscode from "vscode";
import type { UsageService } from "../../services/usage-service";
import { readPricingSettings } from "../shared/settings";
import { renderDashboardHtml } from "./html";
import { buildDashboardData } from "./query";
import type { UsagePeriod } from "../../services/analytics/analytics";
import type { DashboardQuery, FilterDimension, PeriodId, WebviewMessage } from "./types";
import { buildDashboardViewModel } from "./view-model";

const FILTER_DIMENSIONS: FilterDimension[] = ["provider", "model", "project"];

function createNonce(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let nonce = "";
  for (let index = 0; index < 32; index += 1) {
    nonce += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return nonce;
}

function toggle(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

/**
 * Owns the dashboard panel. It holds the current selection, asks the
 * presentation layer for a view model and ships it to the webview; it performs
 * no aggregation and formats no value itself.
 */
export class DashboardController {
  private panel: vscode.WebviewPanel | undefined;
  private query: DashboardQuery;
  /** Set by the user this session; until then the configured default applies. */
  private periodPinned = false;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly service: UsageService,
    private readonly onRefresh: () => Promise<void>,
    defaultPeriod: UsagePeriod = "7d",
  ) {
    this.query = { period: defaultPeriod as PeriodId, metric: "tokens", filters: {} };
  }

  /** Applies a new configured default, unless the user already chose a period. */
  setDefaultPeriod(period: UsagePeriod): void {
    if (this.periodPinned || this.query.period === period) return;
    this.query = { ...this.query, period: period as PeriodId };
    void this.render();
  }

  async open(): Promise<void> {
    if (this.panel) {
      this.panel.reveal(this.panel.viewColumn ?? vscode.ViewColumn.One);
      await this.render();
      return;
    }
    this.panel = vscode.window.createWebviewPanel(
      "agentstat.dashboard",
      "Agentstat",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.extensionUri, "media"),
          vscode.Uri.joinPath(this.extensionUri, "dist"),
        ],
      },
    );
    this.panel.iconPath = vscode.Uri.joinPath(this.extensionUri, "resources", "activity-bar.svg");
    this.panel.onDidDispose(() => (this.panel = undefined));
    this.panel.webview.onDidReceiveMessage((message: WebviewMessage) => {
      void this.handleMessage(message);
    });
    this.panel.webview.html = this.html(this.panel.webview);
  }

  /** Pushes a fresh view model to an open panel. */
  async render(): Promise<void> {
    if (!this.panel) return;
    await this.panel.webview.postMessage({ type: "model", model: this.viewModel() });
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case "ready":
        return;
      case "refresh":
        await this.refresh();
        return;
      case "period":
        this.periodPinned = true;
        this.query = { ...this.query, period: message.period };
        break;
      case "chart-metric":
        this.query = { ...this.query, metric: message.metric };
        break;
      case "toggle-filter": {
        if (!FILTER_DIMENSIONS.includes(message.dimension)) return;
        const current = this.query.filters[message.dimension] ?? [];
        const next = toggle(current, message.value);
        const filters = { ...this.query.filters };
        if (next.length > 0) filters[message.dimension] = next;
        else delete filters[message.dimension];
        this.query = { ...this.query, filters };
        break;
      }
      case "clear-filters":
        this.query = { ...this.query, filters: {} };
        break;
      case "action":
        await this.runAction(message.action);
        return;
    }
    await this.render();
  }

  private async runAction(action: string): Promise<void> {
    if (action === "open-settings") {
      await vscode.commands.executeCommand("workbench.action.openSettings", "agentstat");
      return;
    }
    if (action === "open-diagnostics") {
      await vscode.commands.executeCommand("agentstat.showOutput");
      return;
    }
    if (action === "refresh") await this.refresh();
  }

  private async refresh(): Promise<void> {
    await this.render();
    try {
      await this.onRefresh();
    } finally {
      await this.render();
    }
  }

  private viewModel() {
    const statuses = this.service.getStatuses();
    const state = this.service.getState();
    return buildDashboardViewModel({
      data: buildDashboardData(this.service.getRecords(), statuses, this.query),
      query: this.query,
      statuses,
      pricing: readPricingSettings(),
      collectedAt: state.lastRefreshAt ?? state.cacheUpdatedAt,
      collecting: state.refreshState === "loading",
    });
  }

  private html(webview: vscode.Webview): string {
    const asUri = (...segments: string[]): string =>
      webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, ...segments)).toString();
    return renderDashboardHtml({
      nonce: createNonce(),
      cspSource: webview.cspSource,
      styleUri: asUri("media", "dashboard.css"),
      scriptUri: asUri("dist", "webview", "dashboard.js"),
      model: this.viewModel(),
    });
  }
}
