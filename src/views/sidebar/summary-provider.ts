import * as vscode from "vscode";
import type { UsageService } from "../../services/usage-service";
import { buildSummaryTree, type SummaryNode } from "./summary-model";

const PERIOD_LABEL = "Last 7 days";

class SummaryItem extends vscode.TreeItem {
  constructor(readonly node: SummaryNode) {
    super(
      node.label,
      node.children && node.children.length > 0
        ? node.expanded
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None,
    );
    this.id = node.id;
    this.description = node.description;
    this.tooltip = new vscode.MarkdownString(node.tooltip);
    this.contextValue = node.contextValue;
    if (node.icon) {
      this.iconPath = new vscode.ThemeIcon(
        node.icon,
        node.iconColor ? new vscode.ThemeColor(node.iconColor) : undefined,
      );
    }
    if (node.command) {
      this.command = { command: node.command, title: node.label };
    }
  }
}

/**
 * Activity Bar view. It renders the tree described by `buildSummaryTree` and
 * owns no formatting of its own, so the sidebar and the dashboard always agree.
 */
export class SummaryProvider implements vscode.TreeDataProvider<SummaryItem> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private collecting = false;

  constructor(private readonly service: UsageService) {}

  refresh(): void {
    this.changed.fire();
  }

  setCollecting(value: boolean): void {
    if (this.collecting === value) return;
    this.collecting = value;
    this.refresh();
  }

  getTreeItem(item: SummaryItem): vscode.TreeItem {
    return item;
  }

  getChildren(item?: SummaryItem): SummaryItem[] {
    if (item) return (item.node.children ?? []).map((child) => new SummaryItem(child));
    return buildSummaryTree({
      summary: this.service.summary("7d"),
      statuses: this.service.getStatuses(),
      collectedAt: this.service.getLastCollectedAt(),
      collecting: this.collecting,
      periodLabel: PERIOD_LABEL,
    }).map((node) => new SummaryItem(node));
  }
}
