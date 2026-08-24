import { actionButton } from "./actions";
import type { RenderContext } from "./context";
import { h } from "./dom";
import { metricNode } from "./metric";

/**
 * States what the cost figures mean wherever they appear. Shown next to the
 * sources so the disclosure sits with the data provenance.
 */
function pricingNote(context: RenderContext): HTMLElement | null {
  const { pricing } = context.model;
  if (!pricing.enabled) return null;
  return h(
    "p",
    { class: "pricing-note" },
    h("strong", { text: `${pricing.label}: ` }),
    h("span", { text: pricing.disclosure }),
    h("span", { class: "pricing-note-meta", text: ` ${pricing.asOf}` }),
    pricing.caveats.length > 0
      ? h("span", { class: "pricing-note-meta", text: ` ${pricing.caveats.join(" ")}` })
      : null,
  );
}

export function renderProviders(context: RenderContext): HTMLElement {
  const { providers } = context.model;
  return h(
    "section",
    { class: "panel", attrs: { "aria-labelledby": "providers-title" } },
    h(
      "div",
      { class: "panel-header" },
      h("h2", { class: "panel-title", id: "providers-title", text: "Sources" }),
      h("span", { class: "panel-meta", text: "Read-only, local only" }),
    ),
    h(
      "div",
      { class: "panel-body" },
      providers.length === 0
        ? h("p", { class: "panel-empty", text: "No provider has reported a status yet." })
        : h(
            "ul",
            { class: "provider-list" },
            providers.map((provider) =>
              h(
                "li",
                { class: `provider-card tone-${provider.tone}` },
                h(
                  "div",
                  { class: "provider-head" },
                  h("h3", { class: "provider-name", text: provider.name }),
                  h("span", { class: "provider-state", text: provider.headline }),
                  h("span", { class: "provider-count" }, metricNode(provider.sessions)),
                ),
                h(
                  "p",
                  { class: "provider-diagnostics" },
                  h("span", { text: "Last success " }),
                  metricNode(provider.lastSuccess),
                ),
                h("p", { class: "provider-detail", text: provider.detail }),
                provider.diagnostics
                  ? h("p", { class: "provider-diagnostics", text: provider.diagnostics })
                  : null,
                provider.unsupported.length > 0
                  ? h("p", {
                      class: "provider-diagnostics",
                      text: `Not reported by this source: ${provider.unsupported.join(", ")}.`,
                    })
                  : null,
                provider.actions.length > 0
                  ? h(
                      "div",
                      { class: "provider-actions" },
                      provider.actions.map((action) =>
                        actionButton(context, { ...action, primary: false }),
                      ),
                    )
                  : null,
              ),
            ),
          ),
      pricingNote(context),
    ),
  );
}
