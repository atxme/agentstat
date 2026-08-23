import type { KpiTile } from "../types";
import type { RenderContext } from "./context";
import { h, icon } from "./dom";
import { metricNode } from "./metric";

const DELTA_ICONS = { up: "arrowUp", down: "arrowDown", flat: "minus" } as const;

function deltaNode(tile: KpiTile): HTMLElement | null {
  if (!tile.delta) return null;
  return h(
    "span",
    { class: `delta is-${tile.delta.direction}`, title: tile.delta.title },
    icon(DELTA_ICONS[tile.delta.direction], 11),
    h("span", { attrs: { "aria-hidden": "true" }, text: tile.delta.text }),
    h("span", { class: "visually-hidden", text: tile.delta.title }),
  );
}

function breakdownNode(tile: KpiTile): HTMLElement | null {
  if (!tile.breakdown || tile.breakdown.length === 0) return null;
  return h(
    "dl",
    { class: "kpi-breakdown" },
    tile.breakdown.map((item) =>
      h(
        "div",
        { class: "kpi-breakdown-item" },
        h("dt", { class: "kpi-breakdown-label", text: item.label }),
        h("dd", {}, metricNode(item.value, "kpi-breakdown-value")),
      ),
    ),
  );
}

export function renderKpis(context: RenderContext): HTMLElement {
  return h(
    "ul",
    { class: "kpis", attrs: { "aria-label": "Usage summary" } },
    context.model.kpis.map((tile) =>
      h(
        "li",
        { class: "kpi" },
        h("h2", { class: `kpi-label${tile.tone ? ` tone-${tile.tone}` : ""}`, text: tile.label }),
        h("div", { class: "kpi-value-row" }, metricNode(tile.value, "kpi-value"), deltaNode(tile)),
        tile.hint ? h("p", { class: "kpi-hint", text: tile.hint }) : null,
        breakdownNode(tile),
      ),
    ),
  );
}
