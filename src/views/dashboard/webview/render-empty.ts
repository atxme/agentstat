import { actionButton } from "./actions";
import type { RenderContext } from "./context";
import { h, icon } from "./dom";

export function renderEmptyState(context: RenderContext): HTMLElement | null {
  const { emptyState } = context.model;
  if (!emptyState) return null;
  return h(
    "section",
    { class: "empty-state", attrs: { role: "status" } },
    h("span", { class: "empty-icon" }, icon(emptyState.icon, 20)),
    h("h2", { class: "empty-title", text: emptyState.title }),
    h("p", { class: "empty-description", text: emptyState.description }),
    emptyState.actions.length > 0
      ? h(
          "div",
          { class: "empty-actions" },
          emptyState.actions.map((action) => actionButton(context, action)),
        )
      : null,
  );
}

/** Placeholder shown while the first collection runs, so the layout does not jump. */
export function renderSkeleton(): HTMLElement {
  return h(
    "div",
    { class: "skeleton", attrs: { "aria-hidden": "true" } },
    h("div", { class: "skeleton-block" }),
    h("div", { class: "skeleton-block is-tall" }),
    h("div", { class: "skeleton-block" }),
  );
}
