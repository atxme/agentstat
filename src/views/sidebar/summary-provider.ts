import * as vscode from "vscode";
import type { UsageService } from "../../services/usage-service";

class SummaryItem extends vscode.TreeItem {
  constructor(label: string, description: string, command?: vscode.Command) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.command = command;
  }
}

export class SummaryProvider implements vscode.TreeDataProvider<SummaryItem> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly service: UsageService) {}

  refresh(): void {
    this.changed.fire();
  }

  getTreeItem(item: SummaryItem): vscode.TreeItem {
    return item;
  }

  getChildren(): SummaryItem[] {
    const summary = this.service.summary("7d");
    const items = [
      new SummaryItem(
        "Last 7 days",
        `${summary.sessions} sessions · ${summary.totalTokens === undefined ? "—" : summary.totalTokens.toLocaleString()} tokens`,
        { command: "agentstat.openDashboard", title: "Open dashboard" },
      ),
    ];
    for (const status of summary.statuses) {
      items.push(
        new SummaryItem(
          status.displayName,
          status.available ? `${status.recordCount} sessions` : status.message,
        ),
      );
    }
    return items;
  }
}
