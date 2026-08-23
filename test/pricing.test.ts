import { describe, expect, it } from "vitest";
import {
  MODEL_CATALOG,
  modelDisplayName,
  normalizeModelId,
  PRICING_SOURCES,
  ratesAt,
  resolveModelPricing,
} from "../src/domain/pricing";

describe("model catalogue", () => {
  it("covers both vendors with complete, plausible rates", () => {
    expect(MODEL_CATALOG.some((entry) => entry.vendor === "anthropic")).toBe(true);
    expect(MODEL_CATALOG.some((entry) => entry.vendor === "openai")).toBe(true);
    for (const entry of MODEL_CATALOG) {
      expect(entry.rates.input).toBeGreaterThan(0);
      // Output is never cheaper than input for any published model.
      expect(entry.rates.output).toBeGreaterThanOrEqual(entry.rates.input);
      expect(entry.rates.cacheRead ?? 0).toBeLessThanOrEqual(entry.rates.input);
      expect(entry.displayName).not.toBe("");
    }
  });

  it("has unique identifiers", () => {
    const ids = MODEL_CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("prices Anthropic cache writes above reads and OpenAI writes not at all", () => {
    const sonnet = resolveModelPricing("claude-sonnet-4-6");
    expect(sonnet?.rates).toMatchObject({ input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3 });
    const codex = resolveModelPricing("gpt-5-codex");
    expect(codex?.rates.cacheWrite).toBeUndefined();
    expect(codex?.rates.cacheRead).toBe(0.125);
  });

  it("records where and when each vendor's rates came from", () => {
    for (const source of Object.values(PRICING_SOURCES)) {
      expect(source.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(source.url).toMatch(/^https:\/\//);
    }
  });
});

describe("model resolution", () => {
  it("strips dated snapshots and platform prefixes", () => {
    expect(normalizeModelId("claude-sonnet-4-5-20250929")).toBe("claude-sonnet-4-5");
    expect(normalizeModelId("claude-opus-4-5@20251101")).toBe("claude-opus-4-5");
    expect(normalizeModelId("gpt-4o-2024-08-06")).toBe("gpt-4o");
    expect(normalizeModelId("us.anthropic.claude-opus-5")).toBe("claude-opus-5");
    expect(normalizeModelId("openai/gpt-5")).toBe("gpt-5");
    expect(normalizeModelId("  Claude-Opus-5  ")).toBe("claude-opus-5");
  });

  it("resolves the models the providers actually write", () => {
    expect(resolveModelPricing("claude-sonnet-4-5-20250929")?.displayName).toBe(
      "Claude Sonnet 4.5",
    );
    expect(resolveModelPricing("gpt-5-codex")?.displayName).toBe("GPT-5 Codex");
    expect(modelDisplayName("claude-haiku-4-5-20251001")).toBe("Claude Haiku 4.5");
  });

  it("prefers the longer identifier instead of a shared prefix", () => {
    expect(resolveModelPricing("gpt-5-mini")?.id).toBe("gpt-5-mini");
    expect(resolveModelPricing("gpt-5")?.id).toBe("gpt-5");
  });

  it("refuses to price an unknown model rather than guess from a prefix", () => {
    // A future release is a different model with different rates.
    expect(resolveModelPricing("gpt-5.1")).toBeUndefined();
    expect(resolveModelPricing("claude-opus-9")).toBeUndefined();
    expect(resolveModelPricing("some-local-llama")).toBeUndefined();
    expect(resolveModelPricing(undefined)).toBeUndefined();
    expect(resolveModelPricing("")).toBeUndefined();
    expect(modelDisplayName("gpt-5.1")).toBeUndefined();
  });

  it("applies promotional rates only inside their window", () => {
    const sonnet = resolveModelPricing("claude-sonnet-5");
    if (!sonnet?.promotion) throw new Error("expected a promotional rate to exercise");
    expect(ratesAt(sonnet, new Date("2026-08-20T00:00:00.000Z")).input).toBe(2);
    expect(ratesAt(sonnet, new Date("2026-09-15T00:00:00.000Z")).input).toBe(3);
  });

  it("uses standard rates for models without a promotion", () => {
    const opus = resolveModelPricing("claude-opus-5");
    if (!opus) throw new Error("expected Claude Opus 5 in the catalogue");
    expect(ratesAt(opus, new Date("2020-01-01T00:00:00.000Z"))).toBe(opus.rates);
  });
});
