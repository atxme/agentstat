import type { RenderContext } from "./context";
import { clear, h } from "./dom";
import { renderBreakdowns } from "./render-breakdowns";
import { renderChart } from "./render-chart";
import { renderEmptyState, renderSkeleton } from "./render-empty";
import { renderFilterBar, renderNotices, renderTopbar } from "./render-header";
import { renderKpis } from "./render-kpis";
import { renderProviders } from "./render-providers";
import { renderSessions } from "./render-sessions";

/** States that replace the data body with a single explanatory screen. */
const BODY_STATES = new Set(["loading", "welcome", "no-providers", "no-data", "error"]);

function renderBody(context: RenderContext): HTMLElement {
  const { state } = context.model;
  const content = h("div", {
    class: "panels",
    id: "dashboard-content",
    attrs: { role: "region", "aria-label": "Usage data" },
  });

  if (BODY_STATES.has(state)) {
    const empty = renderEmptyState(context);
    if (empty) content.appendChild(empty);
    if (state === "loading") content.appendChild(renderSkeleton());
    if (state !== "loading" && context.model.providers.length > 0) {
      content.appendChild(renderProviders(context));
    }
    return content;
  }

  // `empty-selection` keeps the controls and breakdowns visible so the reader can
  // widen the selection without losing context.
  if (state === "empty-selection") {
    const empty = renderEmptyState(context);
    if (empty) content.appendChild(empty);
    content.appendChild(renderProviders(context));
    return content;
  }

  content.append(
    renderChart(context),
    renderBreakdowns(context),
    renderSessions(context),
    renderProviders(context),
  );
  return content;
}

/** Focus and caret carried across a re-render so typing and arrow keys survive. */
interface FocusSnapshot {
  id: string;
  selectionStart: number | null;
  selectionEnd: number | null;
}

function captureFocus(): FocusSnapshot | undefined {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.id) return undefined;
  const text = active instanceof HTMLInputElement ? active : undefined;
  return {
    id: active.id,
    selectionStart: text?.selectionStart ?? null,
    selectionEnd: text?.selectionEnd ?? null,
  };
}

function restoreFocus(snapshot: FocusSnapshot | undefined): void {
  if (!snapshot) return;
  const target = document.getElementById(snapshot.id);
  if (!(target instanceof HTMLElement)) return;
  target.focus({ preventScroll: true });
  if (target instanceof HTMLInputElement && snapshot.selectionStart !== null) {
    // `search` inputs only accept a selection range when they hold a value.
    try {
      target.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
    } catch {
      // Some input types reject range selection; focus alone is enough there.
    }
  }
}

export function renderDashboard(root: HTMLElement, context: RenderContext): void {
  const focus = captureFocus();
  const scroll = window.scrollY;

  clear(root);
  root.setAttribute("aria-busy", context.model.freshness.collecting ? "true" : "false");
  root.append(renderTopbar(context));

  const notices = renderNotices(context);
  if (notices) root.appendChild(notices);

  const filters = renderFilterBar(context);
  if (filters) root.appendChild(filters);

  if (!BODY_STATES.has(context.model.state)) root.appendChild(renderKpis(context));
  root.appendChild(renderBody(context));

  restoreFocus(focus);
  // Re-rendering resets the scroll offset; only correct it when it actually moved.
  if (window.scrollY !== scroll) window.scrollTo({ top: scroll });
}
