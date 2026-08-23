import type { BreakdownGroup, BreakdownRow } from "../types";
import type { RenderContext } from "./context";
import { h } from "./dom";
import { metricNode } from "./metric";
import type { BreakdownSort } from "./state";

/** Rows are only reordered and text-filtered here; every value comes from the host. */
const SORTS: { id: BreakdownSort; label: string }[] = [
  { id: "value", label: "Tokens" },
  { id: "sessions", label: "Sessions" },
  { id: "label", label: "Name" },
];

const SEARCH_THRESHOLD = 8;

function sortRows(rows: BreakdownRow[], sort: BreakdownSort): BreakdownRow[] {
  const ordered = [...rows];
  if (sort === "label") {
    ordered.sort((a, b) => a.label.localeCompare(b.label));
  } else if (sort === "sessions") {
    ordered.sort((a, b) => b.sessions - a.sessions || a.label.localeCompare(b.label));
  } else {
    ordered.sort(
      (a, b) =>
        (b.sortValue ?? Number.NEGATIVE_INFINITY) - (a.sortValue ?? Number.NEGATIVE_INFINITY) ||
        b.sessions - a.sessions,
    );
  }
  return ordered;
}

function rowNode(context: RenderContext, group: BreakdownGroup, row: BreakdownRow): HTMLElement {
  const description = [
    `${row.label}.`,
    `${row.value.title}.`,
    row.percent === undefined ? "Share unavailable." : `${row.percentDisplay} of tokens.`,
    `${row.sessionsDisplay}.`,
    row.cost ? `${row.cost.title}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return h(
    "li",
    {},
    h(
      "button",
      {
        class: "breakdown-row",
        attrs: {
          type: "button",
          "aria-pressed": row.active ? "true" : "false",
          "aria-label": `${row.active ? "Remove filter" : "Filter by"} ${group.title.replace(/s$/, "")} ${description}`,
        },
        on: {
          click: () => context.post({ type: "toggle-filter", dimension: group.id, value: row.key }),
        },
      },
      h("span", { class: "breakdown-row-label", text: row.label, title: row.label }),
      metricNode(row.value, "breakdown-row-value"),
      h(
        "span",
        { class: "breakdown-row-track", attrs: { "aria-hidden": "true" } },
        h("span", {
          // Without an exact share the bar shows its indeterminate hatch rather
          // than a width the data does not support.
          class: `breakdown-row-fill${row.percent === undefined ? " is-unknown" : ""}`,
          style: { "--ag-fill": `${row.percent === undefined ? 100 : Math.max(row.percent, 2)}%` },
        }),
      ),
      h(
        "span",
        { class: "breakdown-row-meta", attrs: { "aria-hidden": "true" } },
        h("span", { text: row.sessionsDisplay }),
        row.cost
          ? h("span", { class: "breakdown-row-cost", text: row.cost.text, title: row.cost.title })
          : null,
        h("span", { text: row.percentDisplay }),
      ),
    ),
  );
}

function groupNode(context: RenderContext, group: BreakdownGroup): HTMLElement {
  const search = context.state.breakdownSearch[group.id];
  const sort = context.state.breakdownSort[group.id];
  const term = search.trim().toLowerCase();
  const visible = sortRows(group.rows, sort).filter(
    (row) => term === "" || row.label.toLowerCase().includes(term),
  );
  const listId = `breakdown-${group.id}-list`;

  const tools: HTMLElement[] = [];
  if (group.rows.length > 1) {
    const selectId = `breakdown-${group.id}-sort`;
    tools.push(
      h(
        "span",
        { class: "panel-select-wrap" },
        h("label", {
          class: "visually-hidden",
          text: `Sort ${group.title.toLowerCase()} by`,
          attrs: { for: selectId },
        }),
        h(
          "select",
          {
            class: "panel-select",
            id: selectId,
            on: {
              change: (event) => {
                const value = (event.target as HTMLSelectElement).value as BreakdownSort;
                context.update((state) => {
                  state.breakdownSort[group.id] = value;
                });
              },
            },
          },
          SORTS.map((option) =>
            h("option", {
              text: option.label,
              attrs: { value: option.id, selected: option.id === sort },
            }),
          ),
        ),
      ),
    );
  }

  const body: HTMLElement[] = [];
  if (group.rows.length >= SEARCH_THRESHOLD) {
    const inputId = `breakdown-${group.id}-search`;
    body.push(
      h(
        "div",
        { class: "breakdown-search-wrap" },
        h("label", {
          class: "visually-hidden",
          text: `Filter ${group.title.toLowerCase()} by name`,
          attrs: { for: inputId },
        }),
        h("input", {
          class: "breakdown-search",
          id: inputId,
          attrs: {
            type: "search",
            placeholder: `Filter ${group.title.toLowerCase()}…`,
            value: search,
            "aria-controls": listId,
          },
          on: {
            input: (event) => {
              const value = (event.target as HTMLInputElement).value;
              context.update((state) => {
                state.breakdownSearch[group.id] = value;
              });
            },
          },
        }),
      ),
    );
  }

  body.push(
    visible.length > 0
      ? h(
          "ul",
          { class: "breakdown-list", id: listId },
          visible.map((row) => rowNode(context, group, row)),
        )
      : h("p", {
          class: "panel-empty",
          text: group.rows.length === 0 ? group.emptyMessage : "No entries match this filter.",
        }),
  );

  return h(
    "section",
    { class: "panel", attrs: { "aria-labelledby": `breakdown-${group.id}-title` } },
    h(
      "div",
      { class: "panel-header" },
      h("h2", { class: "panel-title", id: `breakdown-${group.id}-title`, text: group.title }),
      h("span", { class: "panel-meta", text: String(group.rows.length) }),
      tools.length > 0 ? h("div", { class: "panel-tools" }, tools) : null,
    ),
    h("div", { class: "panel-body" }, body),
  );
}

export function renderBreakdowns(context: RenderContext): HTMLElement {
  return h(
    "div",
    { class: "breakdown-grid" },
    context.model.breakdowns.map((group) => groupNode(context, group)),
  );
}
