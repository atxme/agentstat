import { describe, expect, it } from "vitest";
import { estimateCost, estimateCostByKey } from "../src/services/analytics/cost";
import { segment } from "./helpers/usage";

describe("cost estimation", () => {
  it("charges the uncached remainder of input, cached input at the cache rate, and output", () => {
    // GPT-5 Codex: $1.25 input, $10 output, $0.125 cached, per million tokens.
    const estimate = estimateCost([
      segment({
        model: "gpt-5-codex",
        inputTokens: 1_000_000,
        cachedTokens: 400_000,
        outputTokens: 100_000,
      }),
    ]);
    // 600k x 1.25 + 400k x 0.125 + 100k x 10, per million.
    expect(estimate.amount).toBeCloseTo(0.75 + 0.05 + 1, 10);
    expect(estimate.precision).toBe("complete");
  });

  it("never bills reasoning twice, because it is a subset of output", () => {
    const withReasoning = estimateCost([
      segment({
        model: "gpt-5-codex",
        inputTokens: 1000,
        outputTokens: 1000,
        reasoningTokens: 900,
      }),
    ]);
    const withoutReasoning = estimateCost([
      segment({ model: "gpt-5-codex", inputTokens: 1000, outputTokens: 1000 }),
    ]);
    expect(withReasoning.amount).toBe(withoutReasoning.amount);
  });

  it("marks Anthropic usage approximate because cache writes and reads are merged", () => {
    const estimate = estimateCost([
      segment({
        model: "claude-opus-5",
        inputTokens: 1_000_000,
        cachedTokens: 500_000,
        outputTokens: 0,
      }),
    ]);
    // 500k x $5 + 500k x $0.50 (cache read), per million.
    expect(estimate.amount).toBeCloseTo(2.5 + 0.25, 10);
    expect(estimate.precision).toBe("approximate");
    expect(estimate.reasons.join(" ")).toContain("cache-read rate");
  });

  it("flags an over-estimate when the cached subset is not reported", () => {
    const estimate = estimateCost([
      segment({ model: "gpt-5-codex", inputTokens: 1_000_000, outputTokens: 0 }),
    ]);
    expect(estimate.amount).toBeCloseTo(1.25, 10);
    expect(estimate.precision).toBe("approximate");
    expect(estimate.reasons.join(" ")).toContain("full rate");
  });

  it("prices each segment with its own model", () => {
    const estimate = estimateCost([
      segment({ model: "gpt-5-codex", inputTokens: 1_000_000, cachedTokens: 0, outputTokens: 0 }),
      segment({
        model: "claude-haiku-4-5",
        inputTokens: 1_000_000,
        cachedTokens: 0,
        outputTokens: 0,
      }),
    ]);
    expect(estimate.amount).toBeCloseTo(1.25 + 1, 10);
  });

  it("uses the promotional rate for usage inside its window", () => {
    const promotional = estimateCost([
      segment({
        model: "claude-sonnet-5",
        timestamp: "2026-08-20T10:00:00.000Z",
        inputTokens: 1_000_000,
        cachedTokens: 0,
        outputTokens: 0,
      }),
    ]);
    const standard = estimateCost([
      segment({
        model: "claude-sonnet-5",
        timestamp: "2026-09-20T10:00:00.000Z",
        inputTokens: 1_000_000,
        cachedTokens: 0,
        outputTokens: 0,
      }),
    ]);
    expect(promotional.amount).toBeCloseTo(2, 10);
    expect(standard.amount).toBeCloseTo(3, 10);
  });

  it("excludes unpriceable requests and says so instead of counting them as free", () => {
    const estimate = estimateCost([
      segment({ model: "gpt-5-codex", inputTokens: 1_000_000, cachedTokens: 0, outputTokens: 0 }),
      segment({ model: "some-local-model", inputTokens: 5_000_000, outputTokens: 5_000_000 }),
    ]);
    expect(estimate.amount).toBeCloseTo(1.25, 10);
    expect(estimate.precision).toBe("approximate");
    expect(estimate.pricedSegments).toBe(1);
    expect(estimate.totalSegments).toBe(2);
    expect(estimate.unpricedModels).toEqual(["some-local-model"]);
    expect(estimate.reasons.join(" ")).toContain("could not be priced");
  });

  it("returns no amount when nothing can be priced", () => {
    for (const segments of [
      [],
      [segment({ model: undefined, inputTokens: 10, outputTokens: 10 })],
      [segment({ model: "unknown-model", inputTokens: 10, outputTokens: 10 })],
      // A total without the input/output split cannot be priced.
      [segment({ model: "gpt-5-codex", totalTokens: 500 })],
    ]) {
      const estimate = estimateCost(segments);
      expect(estimate.amount).toBeUndefined();
      expect(estimate.precision).toBe("unavailable");
    }
  });

  it("applies user overrides, including for a model absent from the catalogue", () => {
    const overrides = { "gpt-5-codex": { input: 10 } };
    const estimate = estimateCost(
      [segment({ model: "gpt-5-codex", inputTokens: 1_000_000, cachedTokens: 0, outputTokens: 0 })],
      { overrides },
    );
    expect(estimate.amount).toBeCloseTo(10, 10);
  });

  it("matches an override against the normalized identifier", () => {
    const estimate = estimateCost(
      [
        segment({
          model: "claude-sonnet-4-5-20250929",
          inputTokens: 1_000_000,
          cachedTokens: 0,
          outputTokens: 0,
        }),
      ],
      { overrides: { "claude-sonnet-4-5": { input: 42 } } },
    );
    expect(estimate.amount).toBeCloseTo(42, 10);
  });

  it("groups cost by any key the caller chooses", () => {
    const items = [
      {
        key: "Codex",
        segment: segment({
          model: "gpt-5-codex",
          inputTokens: 1_000_000,
          cachedTokens: 0,
          outputTokens: 0,
        }),
      },
      {
        key: "Claude Code",
        segment: segment({
          model: "claude-haiku-4-5",
          inputTokens: 1_000_000,
          cachedTokens: 0,
          outputTokens: 0,
        }),
      },
    ];
    const costs = estimateCostByKey(
      items,
      (item) => item.segment,
      (item) => item.key,
      "Unknown",
    );
    expect(costs.get("Codex")?.amount).toBeCloseTo(1.25, 10);
    expect(costs.get("Claude Code")?.amount).toBeCloseTo(1, 10);
  });
});
