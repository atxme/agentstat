import type { MetricDisplay } from "../types";
import { h } from "./dom";

/**
 * Renders a metric so sighted users get the compact form while assistive tech
 * reads the exact value. Unknown metrics keep their marker and say why.
 */
export function metricNode(metric: MetricDisplay, className = ""): HTMLElement {
  const classes = [className, metric.known ? "" : "is-unknown", metric.partial ? "is-partial" : ""]
    .filter(Boolean)
    .join(" ");
  return h(
    "span",
    {
      class: classes,
      title: metric.title,
    },
    h("span", { attrs: { "aria-hidden": "true" }, text: metric.text }),
    h("span", { class: "visually-hidden", text: metric.title }),
  );
}
