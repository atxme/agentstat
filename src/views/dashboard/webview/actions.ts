import type { ViewAction } from "../types";
import { h, icon } from "./dom";
import type { RenderContext } from "./context";

const ICONS: Record<string, string> = {
  refresh: "refresh",
  "open-settings": "gear",
  "open-diagnostics": "output",
  "clear-filters": "close",
  "show-all-time": "chart",
};

/** Renders a view action as a real button wired to the host or to local state. */
export function actionButton(context: RenderContext, action: ViewAction): HTMLButtonElement {
  return h(
    "button",
    {
      class: `button${action.primary ? " is-primary" : ""}`,
      attrs: { type: "button" },
      on: {
        click: () => {
          if (action.id === "clear-filters") context.post({ type: "clear-filters" });
          else if (action.id === "show-all-time") context.post({ type: "period", period: "all" });
          else if (action.id === "refresh") context.post({ type: "refresh" });
          else context.post({ type: "action", action: action.id });
        },
      },
    },
    icon(ICONS[action.id] ?? "info"),
    h("span", { text: action.label }),
  );
}

export function actionList(
  context: RenderContext,
  actions: ViewAction[],
  className: string,
): HTMLElement | null {
  if (actions.length === 0) return null;
  return h(
    "div",
    { class: className },
    actions.map((action) => actionButton(context, action)),
  );
}
