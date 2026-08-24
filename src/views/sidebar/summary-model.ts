import type { ProviderStatus } from "../../providers/provider";
import type { AnalyticsSummary } from "../../services/analytics/analytics";
import type { CostEstimate } from "../../services/analytics/cost";
import {
  formatDateTime,
  formatRelative,
  metricDuration,
  metricExact,
  pluralize,
  unavailable,
} from "../shared/format";
import { costMetric, tokenMetric } from "../shared/token-metric";
import {
  providerGuidance,
  providerHeadline,
  providerStateKind,
  providerTone,
} from "../shared/provider-state";
import { isStale } from "../shared/freshness";

/** A tree row, described without any VS Code type so it can be unit tested. */
export interface SummaryNode {
  id: string;
  label: string;
  description?: string;
  tooltip: string;
  /** Codicon identifier. */
  icon?: string;
  /** Theme colour identifier applied to the icon. */
  iconColor?: string;
  contextValue?: string;
  command?: string;
  children?: SummaryNode[];
  expanded?: boolean;
}

export interface SummaryInput {
  summary: AnalyticsSummary;
  statuses: ProviderStatus[];
  collectedAt?: string;
  collecting: boolean;
  periodLabel: string;
  /** Present only when cost estimation is enabled in settings. */
  cost?: CostEstimate;
  now?: Date;
}

const TONE_COLORS: Record<string, string | undefined> = {
  ok: "charts.green",
  info: "charts.blue",
  warning: "charts.yellow",
  error: "charts.red",
  muted: "disabledForeground",
};

function metricNode(
  id: string,
  label: string,
  value: { text: string; title: string; known: boolean; partial?: boolean },
  icon: string,
): SummaryNode {
  return {
    id,
    label,
    description: value.text,
    tooltip: `${label}: ${value.title}`,
    icon,
    iconColor: value.known && !value.partial ? undefined : "disabledForeground",
    contextValue: "agentstat.metric",
  };
}

/**
 * Builds the Activity Bar tree. Returns an empty array before the first
 * collection so the view falls back to its welcome content.
 */
export function buildSummaryTree(input: SummaryInput): SummaryNode[] {
  const now = input.now ?? new Date();
  if (input.collecting && !input.collectedAt) {
    return [
      {
        id: "collecting",
        label: "Collecting usage…",
        tooltip: "Agentstat is reading local provider files.",
        icon: "loading~spin",
        contextValue: "agentstat.loading",
      },
    ];
  }
  if (!input.collectedAt && input.statuses.length === 0) return [];

  const { summary } = input;
  const collectedTime = input.collectedAt ? new Date(input.collectedAt).getTime() : Number.NaN;
  const stale = isStale(input.collectedAt, now);
  const freshnessText = input.collecting
    ? "Collecting…"
    : Number.isFinite(collectedTime)
      ? formatRelative(collectedTime, now.getTime())
      : "Never";

  const overview: SummaryNode = {
    id: "overview",
    label: "Overview",
    description: input.periodLabel,
    tooltip: `Usage for ${input.periodLabel.toLowerCase()}`,
    icon: "pulse",
    contextValue: "agentstat.group",
    expanded: true,
    children: [
      {
        ...metricNode("tokens", "Tokens", tokenMetric(summary), "symbol-number"),
        command: "agentstat.openDashboard",
      },
      {
        ...metricNode(
          "sessions",
          "Sessions",
          metricExact(summary.sessions, "sessions"),
          "list-unordered",
        ),
        command: "agentstat.openDashboard",
      },
      ...(input.cost
        ? [
            {
              ...metricNode("cost", "Est. cost", costMetric(input.cost), "credit-card"),
              command: "agentstat.openDashboard",
            },
          ]
        : []),
      metricNode("requests", "Requests", metricExact(summary.requests, "requests"), "arrow-swap"),
      metricNode(
        "span",
        "Session span",
        summary.durationCompleteness === "complete"
          ? metricDuration(summary.durationMs)
          : unavailable(
              summary.durationCompleteness === "partial"
                ? "Partial — some sessions have no complete span in this period"
                : "No session reported a duration",
            ),
        "watch",
      ),
      {
        id: "collected",
        label: "Collected",
        description: freshnessText,
        tooltip: input.collectedAt
          ? `Last collection: ${formatDateTime(input.collectedAt).title}`
          : "Agentstat has not read provider files yet.",
        icon: input.collecting ? "loading~spin" : stale ? "warning" : "clock",
        iconColor: stale ? TONE_COLORS.warning : undefined,
        contextValue: "agentstat.freshness",
        command: "agentstat.refresh",
      },
    ],
  };

  const providers: SummaryNode = {
    id: "providers",
    label: "Providers",
    description: `${summary.providerCount} active`,
    tooltip: "Local provider sources Agentstat reads.",
    icon: "server",
    contextValue: "agentstat.group",
    expanded: true,
    children: input.statuses.map((status) => {
      const kind = providerStateKind(status);
      const tone = providerTone(kind);
      const guidance = providerGuidance(kind, status.displayName);
      return {
        id: `provider:${status.id}`,
        label: status.displayName,
        description:
          kind === "ok" ? pluralize(status.recordCount, "session") : providerHeadline(kind),
        tooltip: guidance ? `${status.message}\n\n${guidance}` : status.message,
        icon:
          kind === "ok"
            ? "pass-filled"
            : tone === "error"
              ? "error"
              : tone === "muted"
                ? "circle-slash"
                : "warning",
        iconColor: TONE_COLORS[tone],
        contextValue: `agentstat.provider.${kind}`,
        command: "agentstat.openDashboard",
      };
    }),
  };

  if (providers.children?.length === 0) {
    providers.children = [
      {
        id: "providers:none",
        label: "No provider detected",
        tooltip: "Install Codex CLI or Claude Code, or configure a data directory.",
        icon: "circle-slash",
        iconColor: TONE_COLORS.muted,
        contextValue: "agentstat.provider.none",
      },
    ];
  }

  return [overview, providers];
}
