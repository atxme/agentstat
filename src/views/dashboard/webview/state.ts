import type { DashboardViewModel, FilterDimension } from "../types";

export type SessionSortColumn =
  "started" | "provider" | "duration" | "requests" | "tokens" | "cost";
export type SortDirection = "asc" | "desc";
export type BreakdownSort = "value" | "sessions" | "label";

/**
 * Presentation-only state owned by the webview: how the received rows are
 * ordered, searched and paged. It never derives a metric, and it survives model
 * updates so a refresh does not throw the reader back to the top of the page.
 */
export interface ClientState {
  sessionSort: SessionSortColumn;
  sessionDirection: SortDirection;
  sessionSearch: string;
  sessionVisible: number;
  expandedSessions: string[];
  breakdownSort: Record<FilterDimension, BreakdownSort>;
  breakdownSearch: Record<FilterDimension, string>;
}

export function createClientState(model: DashboardViewModel): ClientState {
  return {
    sessionSort: "started",
    sessionDirection: "desc",
    sessionSearch: "",
    sessionVisible: model.sessions.pageSize,
    expandedSessions: [],
    breakdownSort: { provider: "value", model: "value", project: "value" },
    breakdownSearch: { provider: "", model: "", project: "" },
  };
}

const DIMENSIONS: FilterDimension[] = ["provider", "model", "project"];
const SORT_COLUMNS: SessionSortColumn[] = ["started", "provider", "duration", "requests", "tokens"];
const BREAKDOWN_SORTS: BreakdownSort[] = ["value", "sessions", "label"];

function pick<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  return typeof value === "string" && (allowed as string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** Rehydrates persisted state defensively; anything unexpected falls back. */
export function restoreClientState(raw: unknown, model: DashboardViewModel): ClientState {
  const base = createClientState(model);
  if (typeof raw !== "object" || raw === null) return base;
  const source = raw as Record<string, unknown>;
  const sortSource = (source.breakdownSort ?? {}) as Record<string, unknown>;
  const searchSource = (source.breakdownSearch ?? {}) as Record<string, unknown>;
  return {
    sessionSort: pick(source.sessionSort, SORT_COLUMNS, base.sessionSort),
    sessionDirection: pick(source.sessionDirection, ["asc", "desc"], base.sessionDirection),
    sessionSearch: typeof source.sessionSearch === "string" ? source.sessionSearch : "",
    sessionVisible:
      typeof source.sessionVisible === "number" && source.sessionVisible > 0
        ? Math.min(
            source.sessionVisible,
            Math.max(model.sessions.rows.length, model.sessions.pageSize),
          )
        : base.sessionVisible,
    expandedSessions: Array.isArray(source.expandedSessions)
      ? source.expandedSessions.filter((value): value is string => typeof value === "string")
      : [],
    breakdownSort: DIMENSIONS.reduce(
      (accumulator, dimension) => {
        accumulator[dimension] = pick(sortSource[dimension], BREAKDOWN_SORTS, "value");
        return accumulator;
      },
      { ...base.breakdownSort },
    ),
    breakdownSearch: DIMENSIONS.reduce(
      (accumulator, dimension) => {
        const value = searchSource[dimension];
        accumulator[dimension] = typeof value === "string" ? value : "";
        return accumulator;
      },
      { ...base.breakdownSearch },
    ),
  };
}
