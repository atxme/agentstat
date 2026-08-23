import type { ChartMetricId, ChartPoint } from "../types";
import type { RenderContext } from "./context";
import { h } from "./dom";

function barClass(point: ChartPoint): string {
  if (!point.active) return "chart-bar is-idle";
  if (!point.known) return "chart-bar is-unknown";
  return point.partial ? "chart-bar is-partial" : "chart-bar";
}

function metricControl(context: RenderContext): HTMLElement {
  const { metrics } = context.model.chart;
  const buttons = metrics.map((option) =>
    h("button", {
      class: "segmented-option",
      text: option.label,
      title: option.available
        ? `Show daily ${option.label.toLowerCase()}`
        : (option.unavailableReason ?? "Unavailable"),
      attrs: {
        type: "button",
        role: "radio",
        "aria-checked": option.selected ? "true" : "false",
        "aria-disabled": option.available ? undefined : "true",
        disabled: !option.available,
        tabindex: option.selected ? 0 : -1,
      },
      on: {
        click: () => {
          if (option.available) context.post({ type: "chart-metric", metric: option.id });
        },
      },
    }),
  );
  return h(
    "div",
    { class: "segmented", attrs: { role: "radiogroup", "aria-label": "Chart metric" } },
    buttons,
  );
}

/**
 * Daily activity as focusable bars. Only one bar sits in the tab order; arrow
 * keys walk the series, which keeps a 180-day range usable with a keyboard.
 */
export function renderChart(context: RenderContext): HTMLElement {
  const { chart } = context.model;
  const tooltip = h("div", {
    class: "chart-tooltip",
    attrs: { hidden: true, "aria-hidden": "true" },
  });
  const plot = h("div", { class: "chart-plot" });
  const bars: HTMLButtonElement[] = [];

  const maxValue = chart.points.reduce(
    (best, point) => (point.known ? Math.max(best, point.value ?? 0) : best),
    0,
  );

  const showTooltip = (button: HTMLButtonElement, point: ChartPoint): void => {
    tooltip.replaceChildren(
      h("div", { class: "chart-tooltip-day", text: point.title }),
      h("div", { text: point.display }),
    );
    tooltip.hidden = false;
    const plotBox = plot.getBoundingClientRect();
    const barBox = button.getBoundingClientRect();
    const left = barBox.left - plotBox.left + barBox.width / 2;
    tooltip.style.setProperty("left", `${Math.max(0, Math.min(left, plotBox.width - 8))}px`);
    tooltip.style.setProperty("top", "0px");
    tooltip.style.setProperty("transform", "translate(-50%, -100%)");
  };

  const hideTooltip = (): void => {
    tooltip.hidden = true;
  };

  const focusAt = (index: number): void => {
    const target = bars[Math.max(0, Math.min(index, bars.length - 1))];
    target?.focus();
  };

  const list = h(
    "ol",
    { class: "chart-bars", attrs: { role: "list" } },
    chart.points.map((point, index) => {
      const height = maxValue > 0 && point.known ? ((point.value ?? 0) / maxValue) * 100 : 0;
      const button = h("button", {
        class: "chart-bar-button",
        id: `chart-bar-${point.day}`,
        attrs: {
          type: "button",
          tabindex: index === chart.points.length - 1 ? 0 : -1,
          "aria-label": `${point.title}: ${point.display}`,
        },
        style: { "--ag-bar-height": `${Math.max(height, point.known && point.active ? 2 : 0)}%` },
        on: {
          focus: () => showTooltip(button, point),
          blur: hideTooltip,
          mouseenter: () => showTooltip(button, point),
          mouseleave: hideTooltip,
          keydown: (event) => {
            const key = (event as KeyboardEvent).key;
            if (key === "ArrowRight") focusAt(index + 1);
            else if (key === "ArrowLeft") focusAt(index - 1);
            else if (key === "Home") focusAt(0);
            else if (key === "End") focusAt(bars.length - 1);
            else return;
            event.preventDefault();
          },
        },
      });
      bars.push(button);
      button.appendChild(h("span", { class: "chart-bar-fill" }));
      return h("li", { class: barClass(point) }, button);
    }),
  );

  plot.append(list, tooltip);

  const labels = h(
    "div",
    { class: "chart-labels", attrs: { "aria-hidden": "true" } },
    chart.points.map((point) => h("span", { class: "chart-label", text: point.axisLabel })),
  );

  const legendItem = (className: string, label: string): HTMLElement =>
    h(
      "span",
      { class: "chart-legend" },
      h("span", { class: `chart-legend-swatch${className}` }),
      h("span", { text: label }),
    );

  return h(
    "section",
    { class: "panel", attrs: { "aria-labelledby": "chart-title" } },
    h(
      "div",
      { class: "panel-header" },
      h("h2", { class: "panel-title", id: "chart-title", text: "Activity" }),
      h("span", { class: "panel-meta", text: context.model.periodLabel }),
      h("div", { class: "panel-tools" }, metricControl(context)),
    ),
    h(
      "div",
      { class: "panel-body" },
      h(
        "figure",
        { attrs: { role: "group", "aria-label": chart.description } },
        h(
          "div",
          { class: "chart" },
          h(
            "div",
            { class: "chart-axis", attrs: { "aria-hidden": "true" } },
            h("span", { text: chart.maxDisplay }),
            h("span", { text: chart.midDisplay }),
            h("span", { text: "0" }),
          ),
          h("div", {}, plot, labels),
        ),
        h(
          "figcaption",
          { class: "chart-footer" },
          h("span", { text: chart.description }),
          h("span", { class: "chart-footer-spacer" }),
          legendItem("", metricLabel(chart.metric)),
          legendItem(" is-idle", "No activity"),
          legendItem(" is-partial", "Lower bound"),
          legendItem(" is-unknown", "Unavailable"),
        ),
      ),
    ),
  );
}

function metricLabel(metric: ChartMetricId): string {
  if (metric === "tokens") return "Tokens";
  if (metric === "sessions") return "Sessions";
  if (metric === "requests") return "Requests";
  return "Duration";
}
