import * as vscode from "vscode";
import { readAgentstatConfiguration } from "./configuration/configuration";
import { createBuiltinProviderRegistry } from "./providers/registry";
import { UsageCache } from "./services/storage/cache";
import { UsageService } from "./services/usage-service";
import { DashboardController } from "./views/dashboard/dashboard";
import { SummaryProvider } from "./views/sidebar/summary-provider";

function deferred(callback: () => void, delayMs: number): vscode.Disposable {
  const handle = setTimeout(callback, delayMs);
  return new vscode.Disposable(() => clearTimeout(handle));
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel("Agentstat");
  context.subscriptions.push(output);
  const log = (message: string): void =>
    output.appendLine(`[${new Date().toISOString()}] ${message}`);
  const cache = new UsageCache(context.globalStorageUri.fsPath);
  const registry = createBuiltinProviderRegistry();
  const service = new UsageService(registry, cache, log);
  let configuration = readAgentstatConfiguration(vscode.workspace.getConfiguration("agentstat"));
  service.configure(configuration.providers);
  for (const issue of configuration.issues) log(`Configuration: ${issue}`);
  await service.loadCache();

  const summary = new SummaryProvider(service);
  context.subscriptions.push(vscode.window.registerTreeDataProvider("agentstat.summary", summary));

  const refreshViews = async (): Promise<void> => {
    summary.refresh();
    await dashboard.render();
  };
  const refreshWithProgress = async (title: string): Promise<void> => {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title, cancellable: false },
      async () => service.refresh(),
    );
    await refreshViews();
  };
  const dashboard = new DashboardController(
    context.extensionUri,
    service,
    async () => refreshWithProgress("Refreshing Agentstat usage"),
    configuration.defaultPeriod,
  );

  const unsubscribe = service.onDidChange(() => summary.refresh());
  context.subscriptions.push(
    { dispose: unsubscribe },
    { dispose: () => service.dispose() },
    vscode.commands.registerCommand("agentstat.openDashboard", async () => {
      if (!service.getState().cacheUpdatedAt && service.getState().refreshState === "idle") {
        await service.refresh();
      }
      await dashboard.open();
      summary.refresh();
    }),
    vscode.commands.registerCommand("agentstat.refresh", async () => {
      await refreshWithProgress("Refreshing Agentstat usage");
      vscode.window.showInformationMessage("Agentstat refreshed.");
    }),
    vscode.commands.registerCommand("agentstat.clearCache", async () => {
      await service.clearCache();
      await refreshViews();
      vscode.window.showInformationMessage("Agentstat cache cleared.");
    }),
    vscode.commands.registerCommand("agentstat.rebuildIndex", async () => {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: "Rebuilding Agentstat index",
          cancellable: false,
        },
        async () => service.rebuildIndex(),
      );
      await refreshViews();
      vscode.window.showInformationMessage("Agentstat index rebuilt.");
    }),
    vscode.commands.registerCommand("agentstat.showOutput", () => output.show()),
    vscode.commands.registerCommand("agentstat.openSettings", () =>
      vscode.commands.executeCommand("workbench.action.openSettings", "agentstat"),
    ),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("agentstat")) return;
      if (
        event.affectsConfiguration("agentstat.pricing") &&
        !event.affectsConfiguration("agentstat.providers") &&
        !event.affectsConfiguration("agentstat.codexHome") &&
        !event.affectsConfiguration("agentstat.claudeConfigDir") &&
        !event.affectsConfiguration("agentstat.defaultPeriod")
      ) {
        // Cost settings only affect presentation, so re-render without recollecting.
        void refreshViews();
        return;
      }
      configuration = readAgentstatConfiguration(vscode.workspace.getConfiguration("agentstat"));
      service.configure(configuration.providers);
      dashboard.setDefaultPeriod(configuration.defaultPeriod);
      for (const issue of configuration.issues) log(`Configuration: ${issue}`);
      void service
        .refresh()
        .then(refreshViews)
        .catch(() => log("Refresh after configuration change failed"));
    }),
  );

  // Keep activation cache-only; collection starts after VS Code has finished opening the view.
  context.subscriptions.push(
    deferred(() => {
      void service
        .refresh()
        .then(refreshViews)
        .catch(() => log("Deferred refresh failed"));
    }, 750),
  );
}

export function deactivate(): void {
  // Resources are disposed through ExtensionContext subscriptions.
}
