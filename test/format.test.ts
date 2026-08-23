import { describe, expect, it } from "vitest";
import {
  formatDay,
  formatDuration,
  formatPercent,
  formatRelative,
  metricCount,
  metricDuration,
  metricExact,
  metricText,
  truncate,
  UNAVAILABLE,
} from "../src/views/shared/format";

describe("metric formatting", () => {
  it("keeps unknown values unavailable instead of zero", () => {
    for (const metric of [
      metricCount(undefined),
      metricExact(undefined),
      metricDuration(undefined),
      metricText(undefined),
    ]) {
      expect(metric.known).toBe(false);
      expect(metric.text).toBe(UNAVAILABLE);
      expect(metric.text).not.toBe("0");
    }
  });

  it("reports a real zero as zero", () => {
    expect(metricExact(0)).toMatchObject({ text: "0", known: true });
  });

  it("compacts large counts and keeps the exact value for assistive tech", () => {
    expect(metricCount(1_234_567, "tokens")).toMatchObject({
      text: "1.2M",
      title: "1,234,567 tokens",
      known: true,
    });
  });

  it("rejects values that are not finite", () => {
    expect(metricCount(Number.NaN).known).toBe(false);
    expect(metricExact(Number.POSITIVE_INFINITY).known).toBe(false);
  });

  it("formats durations by magnitude", () => {
    expect(formatDuration(900)).toBe("0s");
    expect(formatDuration(42_000)).toBe("42s");
    expect(formatDuration(14 * 60_000)).toBe("14m");
    expect(formatDuration(2 * 3_600_000 + 5 * 60_000)).toBe("2h 05m");
    expect(formatDuration(3_599_999)).toBe("60m");
  });

  it("formats percentages without pretending to precision", () => {
    expect(formatPercent(0.02)).toBe("<0.1%");
    expect(formatPercent(4.25)).toBe("4.3%");
    expect(formatPercent(42.4)).toBe("42%");
    expect(formatPercent(undefined)).toBe(UNAVAILABLE);
  });

  it("formats relative ages", () => {
    const now = Date.parse("2026-03-10T12:00:00.000Z");
    expect(formatRelative(now - 5_000, now)).toBe("just now");
    expect(formatRelative(now - 12 * 60_000, now)).toBe("12 min ago");
    expect(formatRelative(now - 5 * 3_600_000, now)).toBe("5 h ago");
    expect(formatRelative(now - 3 * 86_400_000, now)).toBe("3 d ago");
  });

  it("labels ISO days without shifting them across time zones", () => {
    expect(formatDay("2026-03-05", "axis")).toBe("Mar 5");
    expect(formatDay("2026-03-05", "full")).toContain("Mar 5, 2026");
  });

  it("truncates long identifiers", () => {
    expect(truncate("abcdefghij", 5)).toBe("abcd…");
    expect(truncate("abc", 5)).toBe("abc");
  });
});
