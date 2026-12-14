export type LayoutViewMode = "grid" | "list";

function normalizeViewMode(value: unknown, fallback: LayoutViewMode): LayoutViewMode {
  return value === "grid" || value === "list" ? value : fallback;
}

export class ViewModeStore {
  private readonly storageKey: string;
  private value: LayoutViewMode;
  private readonly listeners = new Set<(mode: LayoutViewMode) => void>();
  private initialized = false;

  constructor(storageKey: string, defaultValue: LayoutViewMode = "grid") {
    this.storageKey = storageKey;
    this.value = defaultValue;
  }

  private ensureStorageSync(): void {
    if (this.initialized) return;
    this.initialized = true;
    try {
      if (typeof chrome === "undefined" || !chrome.storage?.local) return;

      chrome.storage.local.get([this.storageKey], (result) => {
        if (chrome.runtime?.lastError) return;
        const next = normalizeViewMode(result?.[this.storageKey], this.value);
        if (next !== this.value) {
          this.value = next;
          this.notify();
        }
      });

      chrome.storage.onChanged?.addListener((changes, areaName) => {
        if (areaName !== "local" || !(this.storageKey in changes)) return;
        const next = normalizeViewMode(changes[this.storageKey]?.newValue, this.value);
        if (next !== this.value) {
          this.value = next;
          this.notify();
        }
      });
    } catch {
      // Ignore storage errors in restricted or non-extension contexts.
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.value);
      } catch {
        // Ignore listener errors.
      }
    }
  }

  get(): LayoutViewMode {
    this.ensureStorageSync();
    return this.value;
  }

  set(mode: LayoutViewMode): void {
    this.ensureStorageSync();
    this.value = mode;
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.set({ [this.storageKey]: mode });
      }
    } catch {
      // Ignore storage errors.
    }
    this.notify();
  }

  toggle(): LayoutViewMode {
    const next: LayoutViewMode = this.get() === "grid" ? "list" : "grid";
    this.set(next);
    return next;
  }

  subscribe(listener: (mode: LayoutViewMode) => void): () => void {
    this.ensureStorageSync();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const tabFlowViewMode = new ViewModeStore("TabFlowViewMode", "grid");
export const quickSwitchViewMode = new ViewModeStore("QuickSwitchViewMode", "grid");
