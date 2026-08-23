/** Minimal DOM helpers. Nodes are built imperatively so no string ever reaches
 * `innerHTML` and provider-supplied text cannot become markup. */

/** `false` is allowed so renderers can write `condition && node`. */
export type Child = Node | string | number | boolean | null | undefined | Child[];

export interface ElementProps {
  class?: string;
  text?: string;
  title?: string;
  id?: string;
  attrs?: Record<string, string | number | boolean | undefined>;
  style?: Record<string, string>;
  on?: Partial<{
    [K in keyof HTMLElementEventMap]: (event: HTMLElementEventMap[K]) => void;
  }>;
}

function appendChild(parent: Node, child: Child): void {
  if (child === null || child === undefined || typeof child === "boolean") return;
  if (Array.isArray(child)) {
    for (const item of child) appendChild(parent, item);
    return;
  }
  parent.appendChild(
    typeof child === "string" || typeof child === "number"
      ? document.createTextNode(String(child))
      : child,
  );
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElementProps = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (props.class) element.className = props.class;
  if (props.id) element.id = props.id;
  if (props.title) element.title = props.title;
  if (props.text !== undefined) element.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) {
    if (value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? "" : String(value));
  }
  // Styles go through CSSOM so the strict `style-src` policy stays intact.
  for (const [name, value] of Object.entries(props.style ?? {})) {
    element.style.setProperty(name, value);
  }
  for (const [name, handler] of Object.entries(props.on ?? {})) {
    element.addEventListener(name, handler as EventListener);
  }
  for (const child of children) appendChild(element, child);
  return element;
}

export function clear(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/** Stroke paths for the icon set, drawn on a 24x24 grid in `currentColor`. */
const ICONS: Record<string, string[]> = {
  refresh: ["M20 11a8 8 0 1 0-2.3 5.7", "M20 5v6h-6"],
  gear: [
    "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
    "M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.5 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3 14.9H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 8.5l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10 4.6V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z",
  ],
  output: ["M4 5h16", "M4 10h10", "M4 15h16", "M4 20h7"],
  chart: ["M4 20V10", "M10 20V4", "M16 20v-7", "M22 20H2"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z", "M21 21l-4.5-4.5"],
  database: [
    "M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3Z",
    "M20 5v14c0 1.7-3.6 3-8 3s-8-1.3-8-3V5",
    "M20 12c0 1.7-3.6 3-8 3s-8-1.3-8-3",
  ],
  alert: ["M12 3 2 21h20L12 3Z", "M12 10v5", "M12 18h.01"],
  info: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 11v6", "M12 7h.01"],
  clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 6v6l4 2"],
  filter: ["M3 4h18l-7 8v7l-4 2v-9L3 4Z"],
  sparkle: [
    "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z",
    "M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z",
  ],
  chevron: ["M9 6l6 6-6 6"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  arrowUp: ["M12 19V5", "M6 11l6-6 6 6"],
  arrowDown: ["M12 5v14", "M18 13l-6 6-6-6"],
  minus: ["M5 12h14"],
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** Builds a decorative inline icon. Meaning always lives in the surrounding text. */
export function icon(name: keyof typeof ICONS | string, size = 14): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const definition of ICONS[name] ?? ICONS.info ?? []) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", definition);
    svg.appendChild(path);
  }
  return svg;
}

/** The Agentstat mark: three bars plus a spark, matching the Activity Bar icon. */
export function brandMark(size = 20): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const bars: [number, number, number][] = [
    [3, 14, 6],
    [9.75, 11, 9],
    [16.5, 8, 12],
  ];
  for (const [x, y, height] of bars) {
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", "4.5");
    rect.setAttribute("height", String(height));
    rect.setAttribute("rx", "2.25");
    svg.appendChild(rect);
  }
  const spark = document.createElementNS(SVG_NS, "path");
  spark.setAttribute("transform", "translate(20.4 3.4) scale(2.8)");
  spark.setAttribute(
    "d",
    "M0-1C.1-.35.35-.1 1 0 .35.1.1.35 0 1-.1.35-.35.1-1 0-.35-.1-.1-.35 0-1Z",
  );
  svg.appendChild(spark);
  return svg;
}
