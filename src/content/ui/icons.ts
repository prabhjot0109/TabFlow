import type { CommandIconName } from "../input/commands";

const SVG_NS = "http://www.w3.org/2000/svg";

interface SVGDef {
  tag: string;
  attrs: Record<string, string>;
}

function createSVGTemplate(shapes: SVGDef[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  shapes.forEach(({ tag, attrs }) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, val] of Object.entries(attrs)) {
      el.setAttribute(key, val);
    }
    svg.appendChild(el);
  });
  return svg;
}

export const SVG_PLAY_TEMPLATE = createSVGTemplate([
  { tag: "polygon", attrs: { points: "6 3 20 12 6 21 6 3", fill: "currentColor" } },
]);

export const SVG_PAUSE_TEMPLATE = createSVGTemplate([
  { tag: "rect", attrs: { x: "14", y: "4", width: "4", height: "16", rx: "1", fill: "currentColor", stroke: "none" } },
  { tag: "rect", attrs: { x: "6", y: "4", width: "4", height: "16", rx: "1", fill: "currentColor", stroke: "none" } },
]);

export const SVG_MUTE_TEMPLATE = createSVGTemplate([
  { tag: "polygon", attrs: { points: "11 5 6 9 2 9 2 15 6 15 11 19 11 5", fill: "currentColor" } },
  { tag: "line", attrs: { x1: "22", y1: "9", x2: "16", y2: "15" } },
  { tag: "line", attrs: { x1: "16", y1: "9", x2: "22", y2: "15" } },
]);

export const SVG_UNMUTE_TEMPLATE = createSVGTemplate([
  { tag: "polygon", attrs: { points: "11 5 6 9 2 9 2 15 6 15 11 19 11 5", fill: "currentColor" } },
  { tag: "path", attrs: { d: "M15.54 8.46a5 5 0 0 1 0 7.07" } },
  { tag: "path", attrs: { d: "M19.07 4.93a10 10 0 0 1 0 14.14" } },
]);

export const SVG_PREV_TEMPLATE = createSVGTemplate([
  { tag: "polygon", attrs: { points: "19 20 9 12 19 4 19 20", fill: "currentColor" } },
  { tag: "line", attrs: { x1: "5", y1: "19", x2: "5", y2: "5" } },
]);

export const SVG_NEXT_TEMPLATE = createSVGTemplate([
  { tag: "polygon", attrs: { points: "5 4 15 12 5 20 5 4", fill: "currentColor" } },
  { tag: "line", attrs: { x1: "19", y1: "5", x2: "19", y2: "19" } },
]);

const SVG_CLOSE_TEMPLATE = createSVGTemplate([
  { tag: "line", attrs: { x1: "18", y1: "6", x2: "6", y2: "18" } },
  { tag: "line", attrs: { x1: "6", y1: "6", x2: "18", y2: "18" } },
]);

const SVG_ARROW_RIGHT_TEMPLATE = createSVGTemplate([
  { tag: "line", attrs: { x1: "5", y1: "12", x2: "19", y2: "12" } },
  { tag: "polyline", attrs: { points: "12 5 19 12 12 19" } },
]);

const SVG_COPY_TEMPLATE = createSVGTemplate([
  { tag: "rect", attrs: { x: "9", y: "9", width: "13", height: "13", rx: "2", ry: "2" } },
  { tag: "path", attrs: { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" } },
]);

export const SVG_CHECK_TEMPLATE = createSVGTemplate([
  { tag: "polyline", attrs: { points: "20 6 9 17 4 12" } },
]);

export const SVG_MOON_TEMPLATE = createSVGTemplate([
  { tag: "path", attrs: { d: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" } },
]);

export const SVG_PIN_TEMPLATE = createSVGTemplate([
  { tag: "line", attrs: { x1: "12", y1: "17", x2: "12", y2: "22" } },
  { tag: "path", attrs: { d: "M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" } },
]);

const SVG_FOLDER_PLUS_TEMPLATE = createSVGTemplate([
  { tag: "path", attrs: { d: "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" } },
  { tag: "line", attrs: { x1: "12", y1: "11", x2: "12", y2: "17" } },
  { tag: "line", attrs: { x1: "9", y1: "14", x2: "15", y2: "14" } },
]);

const SVG_PAUSE_ALL_TEMPLATE = createSVGTemplate([
  { tag: "circle", attrs: { cx: "12", cy: "12", r: "10" } },
  { tag: "line", attrs: { x1: "10", y1: "15", x2: "10", y2: "9" } },
  { tag: "line", attrs: { x1: "14", y1: "15", x2: "14", y2: "9" } },
]);

const SVG_GRID_TEMPLATE = createSVGTemplate([
  { tag: "rect", attrs: { x: "3", y: "3", width: "7", height: "7", rx: "1.5" } },
  { tag: "rect", attrs: { x: "14", y: "3", width: "7", height: "7", rx: "1.5" } },
  { tag: "rect", attrs: { x: "3", y: "14", width: "7", height: "7", rx: "1.5" } },
  { tag: "rect", attrs: { x: "14", y: "14", width: "7", height: "7", rx: "1.5" } },
]);

const SVG_LIST_TEMPLATE = createSVGTemplate([
  { tag: "line", attrs: { x1: "8", y1: "6", x2: "21", y2: "6" } },
  { tag: "line", attrs: { x1: "8", y1: "12", x2: "21", y2: "12" } },
  { tag: "line", attrs: { x1: "8", y1: "18", x2: "21", y2: "18" } },
  { tag: "line", attrs: { x1: "3", y1: "6", x2: "3.01", y2: "6" } },
  { tag: "line", attrs: { x1: "3", y1: "12", x2: "3.01", y2: "12" } },
  { tag: "line", attrs: { x1: "3", y1: "18", x2: "3.01", y2: "18" } },
]);

const SVG_HISTORY_TEMPLATE = createSVGTemplate([
  { tag: "path", attrs: { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" } },
  { tag: "path", attrs: { d: "M3 3v5h5" } },
  { tag: "path", attrs: { d: "M12 7v5l4 2" } },
]);

const SVG_CLOCK_TEMPLATE = createSVGTemplate([
  { tag: "circle", attrs: { cx: "12", cy: "12", r: "10" } },
  { tag: "polyline", attrs: { points: "12 6 12 12 16 14" } },
]);

const SVG_SEARCH_TEMPLATE = createSVGTemplate([
  { tag: "circle", attrs: { cx: "11", cy: "11", r: "8" } },
  { tag: "line", attrs: { x1: "21", y1: "21", x2: "16.65", y2: "16.65" } },
]);

const SVG_WINDOW_TEMPLATE = createSVGTemplate([
  { tag: "rect", attrs: { x: "3", y: "4", width: "18", height: "16", rx: "2" } },
  { tag: "line", attrs: { x1: "3", y1: "9", x2: "21", y2: "9" } },
]);

const SVG_FILTER_TEMPLATE = createSVGTemplate([
  { tag: "polygon", attrs: { points: "22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" } },
]);

const SVG_LAYERS_TEMPLATE = createSVGTemplate([
  { tag: "polygon", attrs: { points: "12 2 2 7 12 12 22 7 12 2" } },
  { tag: "polyline", attrs: { points: "2 17 12 22 22 17" } },
  { tag: "polyline", attrs: { points: "2 12 12 17 22 12" } },
]);

const SVG_SPARKLES_TEMPLATE = createSVGTemplate([
  { tag: "path", attrs: { d: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" } },
]);

const SVG_KEYBOARD_TEMPLATE = createSVGTemplate([
  { tag: "rect", attrs: { x: "2", y: "5", width: "20", height: "14", rx: "2" } },
  { tag: "line", attrs: { x1: "6", y1: "10", x2: "6.01", y2: "10" } },
  { tag: "line", attrs: { x1: "10", y1: "10", x2: "10.01", y2: "10" } },
  { tag: "line", attrs: { x1: "14", y1: "10", x2: "14.01", y2: "10" } },
  { tag: "line", attrs: { x1: "18", y1: "10", x2: "18.01", y2: "10" } },
  { tag: "line", attrs: { x1: "7", y1: "14", x2: "17", y2: "14" } },
]);

const SVG_TERMINAL_TEMPLATE = createSVGTemplate([
  { tag: "polyline", attrs: { points: "7 6 14 12 7 18" } },
  { tag: "line", attrs: { x1: "14", y1: "18", x2: "20", y2: "18" } },
]);

const SVG_SETTINGS_TEMPLATE = createSVGTemplate([
  { tag: "circle", attrs: { cx: "12", cy: "12", r: "3" } },
  {
    tag: "path",
    attrs: {
      d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
    },
  },
]);

const COMMAND_ICON_MAP: Record<CommandIconName, SVGSVGElement> = {
  "arrow-right": SVG_ARROW_RIGHT_TEMPLATE,
  copy: SVG_COPY_TEMPLATE,
  pin: SVG_PIN_TEMPLATE,
  "folder-plus": SVG_FOLDER_PLUS_TEMPLATE,
  close: SVG_CLOSE_TEMPLATE,
  play: SVG_PLAY_TEMPLATE,
  pause: SVG_PAUSE_TEMPLATE,
  mute: SVG_MUTE_TEMPLATE,
  unmute: SVG_UNMUTE_TEMPLATE,
  prev: SVG_PREV_TEMPLATE,
  next: SVG_NEXT_TEMPLATE,
  "pause-all": SVG_PAUSE_ALL_TEMPLATE,
  grid: SVG_GRID_TEMPLATE,
  list: SVG_LIST_TEMPLATE,
  history: SVG_HISTORY_TEMPLATE,
  clock: SVG_CLOCK_TEMPLATE,
  search: SVG_SEARCH_TEMPLATE,
  window: SVG_WINDOW_TEMPLATE,
  filter: SVG_FILTER_TEMPLATE,
  layers: SVG_LAYERS_TEMPLATE,
  sparkles: SVG_SPARKLES_TEMPLATE,
  keyboard: SVG_KEYBOARD_TEMPLATE,
  terminal: SVG_TERMINAL_TEMPLATE,
  settings: SVG_SETTINGS_TEMPLATE,
  group: SVG_LAYERS_TEMPLATE,
  moon: SVG_MOON_TEMPLATE,
};

export function cloneSVG(template: SVGSVGElement): SVGSVGElement {
  return template.cloneNode(true) as SVGSVGElement;
}

export function createCommandIcon(name: CommandIconName): SVGSVGElement {
  return cloneSVG(COMMAND_ICON_MAP[name] ?? SVG_TERMINAL_TEMPLATE);
}

export function createCommandPromptIcon(): SVGSVGElement {
  const svg = createSVGTemplate([
    { tag: "polyline", attrs: { points: "9 6 16 12 9 18" } },
  ]);
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  return svg;
}

export function createGoogleLogoIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "web-search-google-icon");
  svg.setAttribute("aria-hidden", "true");

  const paths: Array<{ d: string; fill: string }> = [
    {
      d: "M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z",
      fill: "#4285F4",
    },
    {
      d: "M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z",
      fill: "#34A853",
    },
    {
      d: "M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z",
      fill: "#FBBC05",
    },
    {
      d: "M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z",
      fill: "#EA4335",
    },
  ];

  for (const { d, fill } of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", fill);
    svg.appendChild(path);
  }
  return svg;
}

export function createMediaIcon(
  type: "play" | "pause" | "mute" | "unmute" | "prev" | "next",
): SVGSVGElement {
  switch (type) {
    case "play":
      return cloneSVG(SVG_PLAY_TEMPLATE);
    case "pause":
      return cloneSVG(SVG_PAUSE_TEMPLATE);
    case "mute":
      return cloneSVG(SVG_MUTE_TEMPLATE);
    case "unmute":
      return cloneSVG(SVG_UNMUTE_TEMPLATE);
    case "prev":
      return cloneSVG(SVG_PREV_TEMPLATE);
    case "next":
      return cloneSVG(SVG_NEXT_TEMPLATE);
  }
}

export function createCloseIcon(): SVGSVGElement {
  return cloneSVG(SVG_CLOSE_TEMPLATE);
}

export function createCopyIcon(copied = false): SVGSVGElement {
  return cloneSVG(copied ? SVG_CHECK_TEMPLATE : SVG_COPY_TEMPLATE);
}

export function createMediaButton(
  className: string,
  action: string,
  svgTemplate: SVGSVGElement,
  title: string,
  pressed?: boolean,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = className;
  btn.dataset.action = action;
  btn.title = title;
  btn.type = "button";
  btn.setAttribute("aria-label", title);
  if (typeof pressed === "boolean") {
    btn.setAttribute("aria-pressed", String(pressed));
  }
  btn.appendChild(cloneSVG(svgTemplate));
  return btn;
}
