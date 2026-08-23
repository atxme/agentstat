import type { DataCompleteness, UsageSegment } from "../../domain/usage";
import {
  normalizeModelId,
  ratesAt,
  resolveModelPricing,
  type ModelRates,
} from "../../domain/pricing";

/**
 * List-price cost estimation over normalized usage segments.
 *
 * Segments, not sessions, are the unit: a session can span several models, and
 * each segment carries the model that actually produced it.
 *
 * Token semantics follow `docs/data-model.md`: `cachedTokens` is a subset of
 * `inputTokens` and `reasoningTokens` is a subset of `outputTokens`, so a
 * segment costs
 *
 *     (inputTokens - cachedTokens) x input + cachedTokens x cacheRead
 *   + outputTokens x output
 *
 * and reasoning is never charged twice.
 *
 * This is an estimate at published API list prices. It is not a bill: it ignores
 * subscription plans, negotiated rates, partner platforms, batch discounts, and
 * minimum charges.
 */

export type CostPrecision = Exclude<DataCompleteness, "partial"> | "approximate";

export interface CostEstimate {
  /** USD. Present whenever at least one segment could be priced. */
  amount?: number;
  precision: CostPrecision;
  /** Segments that produced a price, out of those considered. */
  pricedSegments: number;
  totalSegments: number;
  /** Distinct model identifiers that could not be priced. */
  unpricedModels: string[];
  /** Human-readable caveats, most significant first. */
  reasons: string[];
}

export interface CostOptions {
  /**
   * Per-model rate overrides keyed by model id, letting a user correct a stale
   * catalogue entry without a release. Keys are normalized before lookup.
   */
  overrides?: Record<string, Partial<ModelRates>>;
}

const UNAVAILABLE: CostEstimate = {
  precision: "unavailable",
  pricedSegments: 0,
  totalSegments: 0,
  unpricedModels: [],
  reasons: [],
};

function overrideFor(
  model: string,
  options: CostOptions | undefined,
): Partial<ModelRates> | undefined {
  const overrides = options?.overrides;
  if (!overrides) return undefined;
  const normalized = normalizeModelId(model);
  return overrides[normalized] ?? overrides[model];
}

interface SegmentCost {
  amount: number;
  approximate: boolean;
  reason?: string;
}

function priceSegment(segment: UsageSegment, options?: CostOptions): SegmentCost | undefined {
  if (!segment.model) return undefined;
  const pricing = resolveModelPricing(segment.model);
  if (!pricing) return undefined;

  const base = ratesAt(pricing, new Date(segment.timestamp));
  const rates: ModelRates = { ...base, ...overrideFor(segment.model, options) };
  const { inputTokens, outputTokens, cachedTokens } = segment.tokens;
  if (inputTokens === undefined || outputTokens === undefined) return undefined;

  let approximate = false;
  let reason: string | undefined;

  // `cachedTokens` is part of `inputTokens`; only the remainder pays full price.
  const cached = cachedTokens ?? 0;
  const billableInput = Math.max(0, inputTokens - cached);
  const cacheRead = rates.cacheRead ?? rates.input;

  if (cachedTokens === undefined) {
    // Without the cached subset every input token is charged at full price,
    // which can only overstate the result.
    approximate = true;
    reason = "Cached input is not reported, so input is priced at the full rate.";
  } else if (rates.cacheWrite !== undefined && rates.cacheWrite !== cacheRead) {
    // Anthropic bills cache writes above cache reads, but the parsers publish a
    // single merged cached figure, so the cheaper rate is applied throughout.
    approximate = true;
    reason = "Cache writes and cache reads are merged, so cached input uses the cache-read rate.";
  }

  const amount =
    (billableInput * rates.input + cached * cacheRead + outputTokens * rates.output) / 1_000_000;
  return { amount, approximate, reason };
}

/** Estimates the cost of a set of segments. */
export function estimateCost(segments: UsageSegment[], options?: CostOptions): CostEstimate {
  if (segments.length === 0) return { ...UNAVAILABLE, precision: "unavailable" };

  let amount = 0;
  let priced = 0;
  let approximate = false;
  const unpricedModels = new Set<string>();
  const reasons = new Set<string>();

  for (const segment of segments) {
    const cost = priceSegment(segment, options);
    if (!cost) {
      unpricedModels.add(segment.model ?? "Unknown");
      continue;
    }
    amount += cost.amount;
    priced += 1;
    if (cost.approximate) {
      approximate = true;
      if (cost.reason) reasons.add(cost.reason);
    }
  }

  if (priced === 0) {
    return {
      precision: "unavailable",
      pricedSegments: 0,
      totalSegments: segments.length,
      unpricedModels: [...unpricedModels],
      reasons: ["No model in this selection has a published rate in the catalogue."],
    };
  }

  const partial = priced < segments.length;
  if (partial) {
    reasons.add(
      `${segments.length - priced} of ${segments.length} requests could not be priced and are excluded.`,
    );
  }

  return {
    amount,
    precision: approximate || partial ? "approximate" : "complete",
    pricedSegments: priced,
    totalSegments: segments.length,
    unpricedModels: [...unpricedModels],
    reasons: [...reasons],
  };
}

/**
 * Estimates cost per group, using the same rules as {@link estimateCost}.
 * Generic over the carrier so callers can group by a field of the owning
 * session (provider, project) as easily as by one of the segment.
 */
export function estimateCostByKey<T>(
  items: T[],
  segmentOf: (item: T) => UsageSegment,
  keyOf: (item: T) => string | undefined,
  fallbackKey: string,
  options?: CostOptions,
): Map<string, CostEstimate> {
  const groups = new Map<string, UsageSegment[]>();
  for (const item of items) {
    const key = keyOf(item) ?? fallbackKey;
    const group = groups.get(key);
    if (group) group.push(segmentOf(item));
    else groups.set(key, [segmentOf(item)]);
  }
  return new Map([...groups].map(([key, group]) => [key, estimateCost(group, options)]));
}
