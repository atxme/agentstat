import * as vscode from "vscode";
import { ClaudeProvider } from "./providers/claude/provider";
import { CodexProvider } from "./providers/codex/provider";
import { UsageCache } from "./services/storage/cache";
import { UsageService } from "./services/usage-service";
import { DashboardController } from "./views/dashboard/dashboard";
import { SummaryProvider } from "./views/sidebar/summary-provider";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel("Agentstat");
  context.subscriptions.push(output);
  const log = (message: string, error?: unknown): void => {
    output.appendLine(
      `[${new Date().toISOString()}] ${message}${error ? `: ${String(error)}` : ""}`,
    );
  };
  const cache = new UsageCache(context.globalStorageUri.fsPath);
  const configuration = vscode.workspace.getConfiguration("agentstat");
  const codexHome = configuration.get<string>("codexHome") || undefined;
  const claudeConfigDir = configuration.get<string>("claudeConfigDir") || undefined;
  const service = new UsageService(
    [new CodexProvider(codexHome), new ClaudeProvider(claudeConfigDir)],
    cache,
    log,
  );
  await service.loadCache();
  const summary = new SummaryProvider(service);
  context.subscriptions.push(vscode.window.registerTreeDataProvider("agentstat.summary", summary));

  // A single collection path keeps the sidebar, the dashboard and their loading
  // states in sync no matter which surface triggered the refresh.
  const collect = async (): Promise<void> => {
    summary.setCollecting(true);
    try {
      await service.refresh();
      log("Usage refreshed");
    } finally {
      summary.setCollecting(false);
      summary.refresh();
    }
  };

  const dashboard = new DashboardController(context.extensionUri, service, collect);

  context.subscriptions.push(
    vscode.commands.registerCommand("agentstat.openDashboard", async () => {
      await dashboard.open();
    }),
    vscode.commands.registerCommand("agentstat.refresh", async () => {
      await dashboard.setCollecting(true);
      try {
        await collect();
      } finally {
        await dashboard.setCollecting(false);
      }
    }),
    vscode.commands.registerCommand("agentstat.showOutput", () => output.show()),
    vscode.commands.registerCommand("agentstat.openSettings", () =>
      vscode.commands.executeCommand("workbench.action.openSettings", "agentstat"),
    ),
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      // Cost settings only affect presentation, so re-render without recollecting.
      if (!event.affectsConfiguration("agentstat.pricing")) return;
      summary.refresh();
      void dashboard.render();
    }),
  );

  // Keep startup light: cached data is available immediately and fresh collection is deferred.
  setTimeout(() => {
    void collect()
      .then(() => dashboard.render())
      .catch((error: unknown) => log("Background refresh failed", error));
  }, 0);
}

export function deactivate(): void {
  // No external resources or provider processes are started by Agentstat.
}
