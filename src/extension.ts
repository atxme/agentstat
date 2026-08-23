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
  const dashboard = new DashboardController(context.extensionUri, service, async () => {
    await service.refresh();
    summary.refresh();
    log("Usage refreshed");
  });
  context.subscriptions.push(
    vscode.commands.registerCommand("agentstat.openDashboard", async () => {
      if (!service.getStatuses().length) await service.refresh();
      await dashboard.open();
      summary.refresh();
    }),
    vscode.commands.registerCommand("agentstat.refresh", async () => {
      await service.refresh();
      summary.refresh();
      await dashboard.render();
      vscode.window.showInformationMessage("Agentstat refreshed.");
    }),
    vscode.commands.registerCommand("agentstat.showOutput", () => output.show()),
  );
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(() => {
      // Provider files live outside the workspace; this hook intentionally does not parse on every save.
    }),
  );

  // Keep startup light: cached data is available immediately and fresh collection is deferred.
  setTimeout(() => {
    void service
      .refresh()
      .then(() => {
        summary.refresh();
        void dashboard.render();
      })
      .catch((error: unknown) => log("Background refresh failed", error));
  }, 0);
}

export function deactivate(): void {
  // No external resources or provider processes are started by Agentstat.
}
