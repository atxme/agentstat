import type { MetricDisplay } from "../dashboard/types";

/** Rendered whenever a provider did not report a value. Never replaced by `0`. */
export const UNAVAILABLE = "—";
export const UNAVAILABLE_TITLE = "Unavailable — not reported by the provider";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const exact = new Intl.NumberFormat("en-US");

export function unavailable(title = UNAVAILABLE_TITLE): MetricDisplay {
  return { text: UNAVAILABLE, title, known: false };
}

export function known(text: string, title = text): MetricDisplay {
  return { text, title, known: true };
}

/**
 * A value that is real but incomplete: a lower bound over the parts that
 * reported it. Rendered with a `>=` marker so it is never read as exact.
 */
export function lowerBound(text: string, title: string): MetricDisplay {
  return { text: `\u2265 ${text}`, title, known: true, partial: true };
}

/** A value derived from an estimate rather than measured. */
export function approximate(text: string, title: string): MetricDisplay {
  return { text: `~${text}`, title, known: true, partial: true };
}

/** Compact count with the exact value kept for tooltips and screen readers. */
export function metricCount(value: number | undefined, unit?: string): MetricDisplay {
  if (value === undefined || !Number.isFinite(value)) return unavailable();
  const suffix = unit ? ` ${unit}` : "";
  return known(compact.format(value), `${exact.format(value)}${suffix}`);
}

/** Full number without compaction, for columns where precision matters more. */
export function metricExact(value: number | undefined, unit?: string): MetricDisplay {
  if (value === undefined || !Number.isFinite(value)) return unavailable();
  const text = exact.format(value);
  return known(text, unit ? `${text} ${unit}` : text);
}

export function formatCompact(value: number): string {
  return compact.format(value);
}

export function formatExact(value: number): string {
  return exact.format(value);
}

export function metricText(value: string | undefined, title?: string): MetricDisplay {
  const trimmed = value?.trim();
  return trimmed ? known(trimmed, title ?? trimmed) : unavailable();
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});
const preciseMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

/** Formats USD, keeping sub-cent amounts visible rather than rounding to zero. */
export function formatMoney(value: number): string {
  if (value > 0 && value < 0.01) return "<$0.01";
  return money.format(value);
}

export function formatMoneyExact(value: number): string {
  return preciseMoney.format(value);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** `2h 05m`, `14m`, `42s`. Durations are wall-clock spans, not billed time. */
export function formatDuration(milliseconds: number): string {
  if (milliseconds < 1000) return "0s";
  if (milliseconds < MINUTE) return `${Math.round(milliseconds / 1000)}s`;
  if (milliseconds < HOUR) return `${Math.round(milliseconds / MINUTE)}m`;
  const hours = Math.floor(milliseconds / HOUR);
  const minutes = Math.round((milliseconds % HOUR) / MINUTE);
  const carried = minutes === 60 ? { h: hours + 1, m: 0 } : { h: hours, m: minutes };
  return `${carried.h}h ${String(carried.m).padStart(2, "0")}m`;
}

export function metricDuration(milliseconds: number | undefined): MetricDisplay {
  if (milliseconds === undefined || !Number.isFinite(milliseconds)) return unavailable();
  const text = formatDuration(milliseconds);
  return known(text, `${text} (${exact.format(Math.round(milliseconds / 1000))} seconds)`);
}

export function formatPercent(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return UNAVAILABLE;
  if (value > 0 && value < 0.1) return "<0.1%";
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}%`;
}

/** `just now`, `12 min ago`, `3 h ago`, `5 d ago`. */
export function formatRelative(from: number, now: number): string {
  const delta = now - from;
  if (!Number.isFinite(delta)) return UNAVAILABLE;
  if (delta < 0) return "just now";
  if (delta < MINUTE) return "just now";
  if (delta < HOUR) return `${Math.floor(delta / MINUTE)} min ago`;
  if (delta < DAY) return `${Math.floor(delta / HOUR)} h ago`;
  return `${Math.floor(delta / DAY)} d ago`;
}

const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const dayMonth = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const fullDay = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function formatDateTime(iso: string | undefined): MetricDisplay {
  if (!iso) return unavailable();
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return unavailable();
  return known(dateTime.format(time), dateTime.format(time));
}

/** Formats an ISO `YYYY-MM-DD` day at local noon so time zones cannot shift it. */
export function formatDay(day: string, style: "axis" | "full"): string {
  const time = Date.parse(`${day}T12:00:00`);
  if (!Number.isFinite(time)) return day;
  return style === "axis" ? dayMonth.format(time) : fullDay.format(time);
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatExact(count)} ${count === 1 ? singular : plural}`;
}

/** Keeps long model and project identifiers from breaking narrow layouts. */
export function truncate(value: string, max = 64): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}
