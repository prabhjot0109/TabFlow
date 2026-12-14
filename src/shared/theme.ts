export type ThemeMode = "light" | "dark";
export type ThemePreference = ThemeMode | "system";

const THEME_STORAGE_KEY = "TabFlowTheme";

let cachedThemePreference: ThemePreference = "system";
const listeners = new Set<(pref: ThemePreference) => void>();

function normalizeThemePreference(value: unknown): ThemePreference {
  if (value === "light" || value === "dark") {
    return value;
  }
  return "system";
}

function notifyThemeListeners(): void {
  for (const listener of listeners) {
    try {
      listener(cachedThemePreference);
    } catch {
      // Ignore listener errors.
    }
  }
}

try {
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    chrome.storage.local.get([THEME_STORAGE_KEY], (result) => {
      if (!chrome.runtime?.lastError) {
        const next = normalizeThemePreference(result[THEME_STORAGE_KEY]);
        if (next !== cachedThemePreference) {
          cachedThemePreference = next;
          notifyThemeListeners();
        }
      }
    });
  }
} catch {
  // Ignore storage errors outside extension contexts.
}

try {
  if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !(THEME_STORAGE_KEY in changes)) return;
      const next = normalizeThemePreference(changes[THEME_STORAGE_KEY]?.newValue);
      if (next !== cachedThemePreference) {
        cachedThemePreference = next;
        notifyThemeListeners();
      }
    });
  }
} catch {
  // Ignore storage listener errors.
}

export function getCachedThemePreference(): ThemePreference {
  return cachedThemePreference;
}

export function resolveEffectiveTheme(
  pref: ThemePreference = cachedThemePreference,
): ThemeMode {
  if (pref === "light" || pref === "dark") {
    return pref;
  }
  try {
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: light)").matches
    ) {
      return "light";
    }
  } catch {
    // Default to dark below.
  }
  return "dark";
}

export function applyThemeAttribute(
  element: HTMLElement | null | undefined,
  pref: ThemePreference = cachedThemePreference,
): void {
  if (!element) return;
  if (pref === "light" || pref === "dark") {
    element.dataset.theme = pref;
  } else {
    delete element.dataset.theme;
  }
}

export function setThemePreference(mode: ThemeMode): void {
  cachedThemePreference = mode;
  notifyThemeListeners();
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.set({ [THEME_STORAGE_KEY]: mode });
    }
  } catch {
    // Ignore storage errors.
  }
}

export function toggleThemePreference(): ThemeMode {
  const next: ThemeMode =
    resolveEffectiveTheme(cachedThemePreference) === "dark" ? "light" : "dark";
  setThemePreference(next);
  return next;
}

export function subscribeThemePreference(
  listener: (pref: ThemePreference) => void,
): () => void {
  listeners.add(listener);
  listener(cachedThemePreference);
  return () => {
    listeners.delete(listener);
  };
}

const SVG_NS = "http://www.w3.org/2000/svg";

function createThemeSvgElement(tag: string): SVGElement {
  return document.createElementNS(SVG_NS, tag);
}

function createThemeSunIcon(): SVGSVGElement {
  const svg = createThemeSvgElement("svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const circle = createThemeSvgElement("circle");
  circle.setAttribute("cx", "12");
  circle.setAttribute("cy", "12");
  circle.setAttribute("r", "4");
  svg.appendChild(circle);

  const rays = [
    ["12", "2", "12", "4"],
    ["12", "20", "12", "22"],
    ["4.93", "4.93", "6.34", "6.34"],
    ["17.66", "17.66", "19.07", "19.07"],
    ["2", "12", "4", "12"],
    ["20", "12", "22", "12"],
    ["6.34", "17.66", "4.93", "19.07"],
    ["19.07", "4.93", "17.66", "6.34"],
  ];
  for (const [x1, y1, x2, y2] of rays) {
    const line = createThemeSvgElement("line");
    line.setAttribute("x1", x1);
    line.setAttribute("y1", y1);
    line.setAttribute("x2", x2);
    line.setAttribute("y2", y2);
    svg.appendChild(line);
  }
  return svg;
}

function createThemeMoonIcon(): SVGSVGElement {
  const svg = createThemeSvgElement("svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const path = createThemeSvgElement("path");
  path.setAttribute("d", "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z");
  svg.appendChild(path);
  return svg;
}

export function syncThemeToggleButton(
  btn: HTMLButtonElement | null | undefined,
): void {
  if (!btn) return;
  const effective = resolveEffectiveTheme();
  const isDark = effective === "dark";
  const label = isDark ? "Switch to Light Theme" : "Switch to Dark Theme";
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-pressed", String(!isDark));
  btn.replaceChildren(isDark ? createThemeSunIcon() : createThemeMoonIcon());
}
