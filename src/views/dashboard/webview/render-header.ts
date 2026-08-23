import type { PeriodId, Tone } from "../types";
import { actionButton } from "./actions";
import type { RenderContext } from "./context";
import { brandMark, h, icon } from "./dom";

const NOTICE_ICONS: Record<Tone, string> = {
  ok: "info",
  info: "info",
  warning: "alert",
  error: "alert",
  muted: "info",
};

/**
 * Segmented period control implemented as a real radio group: arrow keys move
 * and select, Home/End jump, and only the selected option stays in tab order.
 */
function periodControl(context: RenderContext): HTMLElement {
  const options = context.model.periods;
  const buttons: HTMLButtonElement[] = [];

  const select = (period: PeriodId): void => context.post({ type: "period", period });

  const focusAt = (index: number): void => {
    const target = buttons[(index + buttons.length) % buttons.length];
    if (!target) return;
    target.focus();
    const period = target.dataset.period as PeriodId | undefined;
    if (period) select(period);
  };

  options.forEach((option, index) => {
    const button = h("button", {
      class: "segmented-option",
      text: option.label,
      title: option.title,
      attrs: {
        type: "button",
        role: "radio",
        "aria-checked": option.selected ? "true" : "false",
        "data-period": option.id,
        tabindex: option.selected ? 0 : -1,
      },
      on: {
        click: () => select(option.id),
        keydown: (event) => {
          const key = (event as KeyboardEvent).key;
          if (key === "ArrowRight" || key === "ArrowDown") focusAt(index + 1);
          else if (key === "ArrowLeft" || key === "ArrowUp") focusAt(index - 1);
          else if (key === "Home") focusAt(0);
          else if (key === "End") focusAt(buttons.length - 1);
          else return;
          event.preventDefault();
        },
      },
    });
    buttons.push(button);
  });

  return h(
    "div",
    { class: "segmented", attrs: { role: "radiogroup", "aria-label": "Time period" } },
    buttons,
  );
}

function freshness(context: RenderContext): HTMLElement {
  const { freshness: state } = context.model;
  return h(
    "p",
    {
      class: `freshness tone-${state.tone}${state.collecting ? " is-collecting" : ""}`,
      attrs: { role: "status", "aria-live": "polite" },
      title: state.detail,
    },
    h("span", { class: "freshness-dot" }),
    h("span", { class: "freshness-text", text: state.label }),
    h("span", { class: "visually-hidden", text: `. ${state.detail}` }),
  );
}

export function renderTopbar(context: RenderContext): HTMLElement {
  const { model } = context;
  const iconButton = (label: string, name: string, onClick: () => void): HTMLButtonElement =>
    h(
      "button",
      {
        class: "button",
        title: label,
        attrs: { type: "button", "aria-label": label },
        on: { click: onClick },
      },
      icon(name),
    );

  return h(
    "header",
    { class: "topbar" },
    h(
      "div",
      { class: "brand" },
      h("span", { class: "brand-mark" }, brandMark()),
      h("h1", { class: "brand-name", text: model.brand.name }),
      h("span", { class: "brand-period", text: model.periodLabel }),
    ),
    h("div", { class: "topbar-spacer" }),
    h(
      "div",
      { class: "topbar-controls" },
      freshness(context),
      periodControl(context),
      h(
        "button",
        {
          class: "button is-primary",
          attrs: {
            type: "button",
            "aria-label": "Refresh usage data",
            disabled: model.freshness.collecting,
          },
          on: { click: () => context.post({ type: "refresh" }) },
        },
        icon("refresh"),
        h("span", { text: model.freshness.collecting ? "Refreshing…" : "Refresh" }),
      ),
      iconButton("Open Agentstat settings", "gear", () =>
        context.post({ type: "action", action: "open-settings" }),
      ),
      iconButton("View diagnostics output", "output", () =>
        context.post({ type: "action", action: "open-diagnostics" }),
      ),
    ),
  );
}

export function renderNotices(context: RenderContext): HTMLElement | null {
  const { notices } = context.model;
  if (notices.length === 0) return null;
  return h(
    "div",
    { class: "notices" },
    notices.map((notice) =>
      h(
        "div",
        {
          class: `notice tone-${notice.tone}`,
          attrs: { role: notice.tone === "error" ? "alert" : "status" },
        },
        icon(NOTICE_ICONS[notice.tone], 16),
        h(
          "div",
          { class: "notice-body" },
          h("p", { class: "notice-title", text: notice.title }),
          notice.detail ? h("p", { class: "notice-detail", text: notice.detail }) : null,
          notice.actions.length > 0
            ? h(
                "div",
                { class: "notice-actions" },
                notice.actions.map((action) => actionButton(context, action)),
              )
            : null,
        ),
      ),
    ),
  );
}

export function renderFilterBar(context: RenderContext): HTMLElement | null {
  const { filters } = context.model;
  if (filters.length === 0) return null;
  return h(
    "div",
    { class: "filterbar", attrs: { role: "region", "aria-label": "Active filters" } },
    h("span", { class: "filterbar-label", text: "Filters" }),
    filters.map((chip) =>
      h(
        "button",
        {
          class: "chip",
          title: `Remove filter ${chip.title}`,
          attrs: { type: "button", "aria-label": `Remove filter ${chip.title}` },
          on: {
            click: () =>
              context.post({ type: "toggle-filter", dimension: chip.dimension, value: chip.value }),
          },
        },
        h("span", { class: "chip-label", text: chip.title }),
        h("span", { class: "chip-remove" }, icon("close", 11)),
      ),
    ),
    h(
      "button",
      {
        class: "button",
        attrs: { type: "button" },
        on: { click: () => context.post({ type: "clear-filters" }) },
      },
      h("span", { text: "Reset filters" }),
    ),
  );
}
