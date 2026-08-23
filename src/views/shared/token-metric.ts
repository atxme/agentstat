import type { CostEstimate } from "../../services/analytics/cost";
import type { MetricDisplay } from "../dashboard/types";
import {
  approximate,
  formatCompact,
  formatExact,
  formatMoney,
  formatMoneyExact,
  known,
  lowerBound,
  metricCount,
  unavailable,
} from "./format";

/** The token aggregate shape analytics publishes on summaries, rows and days. */
export interface TokenAggregateLike {
  totalTokens?: number;
  knownTotalTokens?: number;
  tokenCompleteness: "complete" | "partial" | "unavailable";
}

const PARTIAL_TOTAL_TITLE =
  "some requests in this selection did not report a token total, so this is a lower bound";

/**
 * Renders a token aggregate honestly.
 *
 * An exact total is shown plainly. When only part of the selection reported a
 * total, the known sum is shown as a lower bound rather than passed off as
 * exact. A missing total is never replaced by zero.
 */
export function tokenMetric(aggregate: TokenAggregateLike): MetricDisplay {
  if (aggregate.totalTokens !== undefined) return metricCount(aggregate.totalTokens, "tokens");
  if (aggregate.knownTotalTokens !== undefined) {
    return lowerBound(
      formatCompact(aggregate.knownTotalTokens),
      `At least ${formatExact(aggregate.knownTotalTokens)} tokens — ${PARTIAL_TOTAL_TITLE}`,
    );
  }
  return unavailable("No request in this selection reported a token total");
}

/** Renders a cost estimate, marked approximate unless every request was priced exactly. */
export function costMetric(estimate: CostEstimate): MetricDisplay {
  if (estimate.amount === undefined) {
    return unavailable(
      estimate.reasons[0] ?? "No model in this selection has a published rate in the catalogue",
    );
  }
  const detail = [
    `Estimated ${formatMoneyExact(estimate.amount)} at list API prices`,
    ...estimate.reasons,
  ].join(". ");
  return estimate.precision === "complete"
    ? known(formatMoney(estimate.amount), detail)
    : approximate(formatMoney(estimate.amount), detail);
}
