import type { SessionRow } from "../types";
import type { RenderContext } from "./context";
import { h, icon } from "./dom";
import { metricNode } from "./metric";
import type { SessionSortColumn } from "./state";

interface Column {
  id: SessionSortColumn;
  label: string;
  numeric: boolean;
}

const BASE_COLUMNS: Column[] = [
  { id: "provider", label: "Session", numeric: false },
  { id: "started", label: "Started", numeric: false },
  { id: "duration", label: "Duration", numeric: true },
  { id: "requests", label: "Requests", numeric: true },
  { id: "tokens", label: "Tokens", numeric: true },
];

function compare(a: SessionRow, b: SessionRow, column: SessionSortColumn): number {
  if (column === "cost") {
    const left = a.sortKeys.cost;
    const right = b.sortKeys.cost;
    if (left === undefined && right === undefined) return 0;
    if (left === undefined) return 1;
    if (right === undefined) return -1;
    return left - right;
  }
  if (column === "provider") return a.sortKeys.provider.localeCompare(b.sortKeys.provider);
  const left = a.sortKeys[column];
  const right = b.sortKeys[column];
  // Unknown metrics always sort last, in both directions.
  if (left === undefined && right === undefined) return 0;
  if (left === undefined) return 1;
  if (right === undefined) return -1;
  return left - right;
}

function detailRow(row: SessionRow, columnCount: number): HTMLElement {
  const items = [
    { label: "Session id", value: { text: row.id, title: row.id, known: true } },
    { label: "Provider", value: { text: row.provider, title: row.provider, known: true } },
    { label: "Project", value: row.project },
    {
      label: row.modelList.length > 1 ? "Models" : "Model",
      value:
        row.modelList.length > 1
          ? { text: row.modelList.join(", "), title: row.modelList.join(", "), known: true }
          : row.models,
    },
    { label: "Started", value: row.started },
    { label: "Ended", value: row.ended },
    { label: "Duration", value: row.duration },
    { label: "Requests", value: row.requests },
    { label: "Tokens", value: row.tokens },
    ...(row.cost ? [{ label: "Estimated cost", value: row.cost }] : []),
    ...row.details,
  ];
  return h(
    "tr",
    { class: "session-detail" },
    h(
      "td",
      { attrs: { colspan: columnCount } },
      h(
        "dl",
        { class: "session-detail-grid" },
        items.map((item) =>
          h(
            "div",
            {},
            h("dt", { class: "session-detail-label", text: item.label }),
            h("dd", {}, metricNode(item.value, "session-detail-value")),
          ),
        ),
      ),
    ),
  );
}

export function renderSessions(context: RenderContext): HTMLElement {
  const { sessions } = context.model;
  const { state } = context;
  const term = state.sessionSearch.trim().toLowerCase();
  const matched = sessions.rows.filter(
    (row) =>
      term === "" ||
      [row.provider, row.project.title, row.models.title, row.id].some((value) =>
        value.toLowerCase().includes(term),
      ),
  );
  const ordered = [...matched].sort((a, b) => {
    const result = compare(a, b, state.sessionSort);
    return state.sessionDirection === "asc" ? result : -result;
  });
  const visible = ordered.slice(0, state.sessionVisible);
  const columns: Column[] = context.model.pricing.enabled
    ? [...BASE_COLUMNS, { id: "cost", label: context.model.pricing.label, numeric: true }]
    : BASE_COLUMNS;
  const columnCount = columns.length + 1;

  const headerCell = (column: Column): HTMLElement => {
    const active = state.sessionSort === column.id;
    return h(
      "th",
      {
        class: column.numeric ? "is-numeric" : "",
        attrs: {
          scope: "col",
          "aria-sort": active
            ? state.sessionDirection === "asc"
              ? "ascending"
              : "descending"
            : "none",
        },
      },
      h(
        "button",
        {
          class: "sort-button",
          attrs: { type: "button" },
          title: `Sort by ${column.label.toLowerCase()}`,
          on: {
            click: () =>
              context.update((next) => {
                if (next.sessionSort === column.id) {
                  next.sessionDirection = next.sessionDirection === "asc" ? "desc" : "asc";
                } else {
                  next.sessionSort = column.id;
                  next.sessionDirection =
                    column.numeric || column.id === "started" ? "desc" : "asc";
                }
              }),
          },
        },
        h("span", { text: column.label }),
        h(
          "span",
          { class: "sort-indicator" },
          icon(state.sessionDirection === "asc" ? "arrowUp" : "arrowDown", 11),
        ),
      ),
    );
  };

  const bodyRows: HTMLElement[] = [];
  for (const row of visible) {
    const expanded = state.expandedSessions.includes(row.id);
    bodyRows.push(
      h(
        "tr",
        { class: `session-row${expanded ? " is-open" : ""}` },
        h(
          "td",
          { attrs: { "data-label": "Session" } },
          h(
            "div",
            { class: "session-cell-primary" },
            h(
              "span",
              { class: "session-provider" },
              h("span", { class: `session-provider-dot is-${row.providerId}` }),
              h("span", { text: row.provider }),
            ),
            h("span", {
              class: `session-sub${row.project.known ? "" : " is-unknown"}`,
              text: row.project.text,
              title: row.project.title,
            }),
            h("span", {
              class: `session-sub${row.models.known ? "" : " is-unknown"}`,
              text: row.models.text,
              title: row.models.title,
            }),
          ),
        ),
        h(
          "td",
          { attrs: { "data-label": "Started" } },
          h(
            "div",
            { class: "session-cell-primary" },
            metricNode(row.started, "session-started"),
            h("span", { class: "session-sub", text: row.relative }),
          ),
        ),
        h(
          "td",
          { class: "is-numeric", attrs: { "data-label": "Duration" } },
          metricNode(row.duration),
        ),
        h(
          "td",
          { class: "is-numeric", attrs: { "data-label": "Requests" } },
          metricNode(row.requests),
        ),
        h("td", { class: "is-numeric", attrs: { "data-label": "Tokens" } }, metricNode(row.tokens)),
        row.cost
          ? h(
              "td",
              { class: "is-numeric", attrs: { "data-label": context.model.pricing.label } },
              metricNode(row.cost),
            )
          : null,
        h(
          "td",
          { class: "is-numeric" },
          h(
            "button",
            {
              class: "session-toggle",
              attrs: {
                type: "button",
                "aria-expanded": expanded ? "true" : "false",
                "aria-label": `${expanded ? "Hide" : "Show"} details for the ${row.provider} session started ${row.started.title}`,
              },
              on: {
                click: () =>
                  context.update((next) => {
                    next.expandedSessions = expanded
                      ? next.expandedSessions.filter((id) => id !== row.id)
                      : [...next.expandedSessions, row.id];
                  }),
              },
            },
            icon("chevron", 13),
          ),
        ),
      ),
    );
    if (expanded) bodyRows.push(detailRow(row, columnCount));
  }

  const searchId = "sessions-search";
  const remaining = ordered.length - visible.length;

  return h(
    "section",
    { class: "panel", attrs: { "aria-labelledby": "sessions-title" } },
    h(
      "div",
      { class: "panel-header" },
      h("h2", { class: "panel-title", id: "sessions-title", text: "Recent sessions" }),
      h("span", {
        class: "panel-meta",
        text:
          sessions.total > sessions.rows.length
            ? `${visible.length} of ${sessions.rows.length} shown · ${sessions.total} in period`
            : `${visible.length} of ${ordered.length} shown`,
      }),
      h(
        "div",
        { class: "panel-tools" },
        h("label", { class: "visually-hidden", text: "Search sessions", attrs: { for: searchId } }),
        h("input", {
          class: "breakdown-search",
          id: searchId,
          attrs: {
            type: "search",
            placeholder: "Search provider, project, model…",
            value: state.sessionSearch,
          },
          on: {
            input: (event) => {
              const value = (event.target as HTMLInputElement).value;
              context.update((next) => {
                next.sessionSearch = value;
                next.sessionVisible = sessions.pageSize;
              });
            },
          },
        }),
      ),
    ),
    visible.length === 0
      ? h("p", {
          class: "panel-empty",
          text:
            sessions.rows.length === 0 ? sessions.emptyMessage : "No sessions match this search.",
        })
      : h(
          "div",
          { class: "table-scroll" },
          h(
            "table",
            { class: "sessions-table" },
            h("caption", {
              class: "visually-hidden",
              text: "Recent agent sessions in the selected period",
            }),
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                columns.map(headerCell),
                h(
                  "th",
                  { attrs: { scope: "col" } },
                  h("span", { class: "visually-hidden", text: "Details" }),
                ),
              ),
            ),
            h("tbody", {}, bodyRows),
          ),
        ),
    remaining > 0
      ? h(
          "div",
          { class: "table-footer" },
          h(
            "button",
            {
              class: "button",
              attrs: { type: "button" },
              on: {
                click: () =>
                  context.update((next) => {
                    next.sessionVisible += sessions.pageSize;
                  }),
              },
            },
            h("span", { text: `Show ${Math.min(remaining, sessions.pageSize)} more` }),
          ),
          h("span", { text: `${remaining} remaining` }),
        )
      : null,
    sessions.total > sessions.rows.length
      ? h("p", {
          class: "table-footer",
          text: `Only the ${sessions.rows.length} most recent sessions are loaded. Narrow the period or filters to inspect older ones.`,
        })
      : null,
  );
}
