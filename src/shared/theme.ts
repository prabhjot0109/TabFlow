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
