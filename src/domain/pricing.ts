/**
 * Published API list prices for the models Agentstat can encounter in local
 * session files.
 *
 * This is reference data, not a billing source. Three rules keep it honest:
 *
 * 1. Every rate is a vendor *list* price for the first-party API, tagged with
 *    the date it was recorded. Partner platforms (Bedrock, Vertex, Foundry) and
 *    negotiated or subscription plans are priced differently and are out of
 *    scope — a Claude Code Max or ChatGPT subscription is not billed per token
 *    at all.
 * 2. A model that is not in this catalog produces no cost. Nothing is inferred
 *    from a similar name, because a wrong rate is worse than no rate.
 * 3. Rates drift. `agentstat.pricing.overrides` lets a user correct any entry
 *    without waiting for a release.
 */

export type PricingVendor = "anthropic" | "openai";

/** USD per million tokens. */
export interface ModelRates {
  /** Uncached input tokens. */
  input: number;
  output: number;
  /** Tokens written to the prompt cache. Absent when the vendor does not bill it. */
  cacheWrite?: number;
  /** Tokens served from the prompt cache. */
  cacheRead?: number;
}

export interface PromotionalRates {
  rates: ModelRates;
  /** Exclusive end of the promotional window, as an ISO date. */
  endsAt: string;
  note: string;
}

export interface ModelPricing {
  /** Canonical identifier, as the vendor publishes it. */
  id: string;
  displayName: string;
  vendor: PricingVendor;
  rates: ModelRates;
  /** Rates that replace `rates` for usage recorded before `endsAt`. */
  promotion?: PromotionalRates;
  /** The vendor no longer serves this model; kept so historical sessions price. */
  retired?: boolean;
}

/**
 * When each vendor's rates were last verified, and where to check them.
 *
 * Anthropic rates are taken from the Claude API model table. OpenAI rates are
 * recorded from the public pricing page; Agentstat has no authoritative offline
 * source for them, so treat the date as the confidence boundary and prefer an
 * override if the vendor has since changed a price.
 */
export const PRICING_SOURCES: Record<PricingVendor, { asOf: string; url: string }> = {
  anthropic: { asOf: "2026-06-24", url: "https://claude.com/pricing#api" },
  openai: { asOf: "2026-05-01", url: "https://openai.com/api/pricing/" },
};

/** Anthropic bills cache writes at 1.25x and cache reads at 0.1x the input rate. */
function anthropic(id: string, displayName: string, input: number, output: number): ModelPricing {
  return {
    id,
    displayName,
    vendor: "anthropic",
    rates: {
      input,
      output,
      cacheWrite: Number((input * 1.25).toFixed(6)),
      cacheRead: Number((input * 0.1).toFixed(6)),
    },
  };
}

/** OpenAI bills cached input at a discount and does not charge for cache writes. */
function openai(
  id: string,
  displayName: string,
  input: number,
  output: number,
  cacheRead: number,
): ModelPricing {
  return { id, displayName, vendor: "openai", rates: { input, output, cacheRead } };
}

const ANTHROPIC_MODELS: ModelPricing[] = [
  anthropic("claude-fable-5", "Claude Fable 5", 10, 50),
  anthropic("claude-mythos-5", "Claude Mythos 5", 10, 50),
  anthropic("claude-opus-5", "Claude Opus 5", 5, 25),
  anthropic("claude-opus-4-8", "Claude Opus 4.8", 5, 25),
  anthropic("claude-opus-4-7", "Claude Opus 4.7", 5, 25),
  anthropic("claude-opus-4-6", "Claude Opus 4.6", 5, 25),
  anthropic("claude-opus-4-5", "Claude Opus 4.5", 5, 25),
  anthropic("claude-opus-4-1", "Claude Opus 4.1", 15, 75),
  anthropic("claude-opus-4-0", "Claude Opus 4", 15, 75),
  {
    ...anthropic("claude-sonnet-5", "Claude Sonnet 5", 3, 15),
    promotion: {
      rates: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.2 },
      endsAt: "2026-09-01",
      note: "Introductory pricing through 2026-08-31",
    },
  },
  anthropic("claude-sonnet-4-6", "Claude Sonnet 4.6", 3, 15),
  anthropic("claude-sonnet-4-5", "Claude Sonnet 4.5", 3, 15),
  anthropic("claude-sonnet-4-0", "Claude Sonnet 4", 3, 15),
  anthropic("claude-haiku-4-5", "Claude Haiku 4.5", 1, 5),
  { ...anthropic("claude-3-7-sonnet", "Claude Sonnet 3.7", 3, 15), retired: true },
  { ...anthropic("claude-3-5-sonnet", "Claude Sonnet 3.5", 3, 15), retired: true },
  { ...anthropic("claude-3-5-haiku", "Claude Haiku 3.5", 0.8, 4), retired: true },
  { ...anthropic("claude-3-opus", "Claude Opus 3", 15, 75), retired: true },
  anthropic("claude-3-haiku", "Claude Haiku 3", 0.25, 1.25),
];

const OPENAI_MODELS: ModelPricing[] = [
  openai("gpt-5-codex", "GPT-5 Codex", 1.25, 10, 0.125),
  openai("gpt-5", "GPT-5", 1.25, 10, 0.125),
  openai("gpt-5-mini", "GPT-5 mini", 0.25, 2, 0.025),
  openai("gpt-5-nano", "GPT-5 nano", 0.05, 0.4, 0.005),
  openai("codex-mini-latest", "Codex mini", 1.5, 6, 0.375),
  openai("o3", "o3", 2, 8, 0.5),
  openai("o4-mini", "o4-mini", 1.1, 4.4, 0.275),
  openai("gpt-4.1", "GPT-4.1", 2, 8, 0.5),
  openai("gpt-4.1-mini", "GPT-4.1 mini", 0.4, 1.6, 0.1),
  openai("gpt-4.1-nano", "GPT-4.1 nano", 0.1, 0.4, 0.025),
  openai("gpt-4o", "GPT-4o", 2.5, 10, 1.25),
  openai("gpt-4o-mini", "GPT-4o mini", 0.15, 0.6, 0.075),
];

export const MODEL_CATALOG: readonly ModelPricing[] = [...ANTHROPIC_MODELS, ...OPENAI_MODELS];

const BY_ID = new Map(MODEL_CATALOG.map((entry) => [entry.id, entry]));

/**
 * Identifiers that name a catalogued model without matching its canonical id.
 * Kept explicit: guessing from a shared prefix would price `gpt-5.1` as `gpt-5`.
 */
const ALIASES: Record<string, string> = {
  "claude-opus-4": "claude-opus-4-0",
  "claude-sonnet-4": "claude-sonnet-4-0",
  "claude-3-5-sonnet-v2": "claude-3-5-sonnet",
  "gpt-5-codex-latest": "gpt-5-codex",
  "gpt-4o-latest": "gpt-4o",
  "chatgpt-4o-latest": "gpt-4o",
  o3mini: "o4-mini",
};

/** Platform prefixes seen in provider logs: `openai/gpt-5`, `us.anthropic.claude-opus-5`. */
const PLATFORM_PREFIX = /^(?:[a-z]{2}\.)?(?:anthropic|openai|azure|bedrock|vertex|openrouter)[./]/;
/** Version suffixes: `-20250929`, `@20251101`, `-2024-08-06`. */
const VERSION_SUFFIX = /[-@](?:\d{8}|\d{4}-\d{2}-\d{2})$/;

/** Reduces a raw model string to the identifier the catalogue is keyed on. */
export function normalizeModelId(raw: string): string {
  let value = raw.trim().toLowerCase();
  value = value.replace(PLATFORM_PREFIX, "");
  value = value.replace(VERSION_SUFFIX, "");
  return value;
}

/**
 * Finds the catalogue entry for a raw model string, or `undefined` when the
 * model is unknown. Matching is exact after normalization by design.
 */
export function resolveModelPricing(raw: string | undefined): ModelPricing | undefined {
  if (!raw) return undefined;
  const normalized = normalizeModelId(raw);
  if (!normalized) return undefined;
  const aliased = ALIASES[normalized] ?? normalized;
  return BY_ID.get(aliased);
}

/** Vendor display name for a raw model string, when it is a known model. */
export function modelDisplayName(raw: string | undefined): string | undefined {
  return resolveModelPricing(raw)?.displayName;
}

/** The rates in force for usage recorded at `at`, honouring any promotion. */
export function ratesAt(pricing: ModelPricing, at: Date): ModelRates {
  const promotion = pricing.promotion;
  if (!promotion) return pricing.rates;
  const ends = Date.parse(promotion.endsAt);
  const time = at.getTime();
  return Number.isFinite(ends) && Number.isFinite(time) && time < ends
    ? promotion.rates
    : pricing.rates;
}
