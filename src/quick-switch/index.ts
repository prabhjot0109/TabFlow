// ============================================================================
// Quick Switch Popup - Protected page fallback using the same overlay engine
// as injected quick switch on normal websites.
// ============================================================================

import {
  showQuickSwitch,
  closeQuickSwitch,
  advanceQuickSwitchSelection,
  commitPendingQuickSwitchIfScheduled,
  installQuickSwitchAltTracking,
  setQuickSwitchCloseHandler,
} from "../content/ui/quick-switch";
import { state } from "../content/state";
import type { Group, Tab, WindowInfo } from "../shared/types";
import {
  closePopupWindowSoon,
  getActiveTabId,
  initializeProtectedPopup,
} from "../shared/protected-popup";

type QuickSwitchPayload = {
  tabs: Tab[];
  groups: Group[];
  activeTabId: number | null;
  currentWindowId?: number | null;
  windows?: WindowInfo[];
  invokedViaAltShortcut: boolean;
};

// Minimum time (ms) the popup must be open before blur can close it.
// This prevents the popup from closing due to transient focus changes during
// window creation or when there are many tabs causing slow render.
const MIN_POPUP_DISPLAY_MS = 100;
const SWITCH_TO_TAB_ACK_TIMEOUT_MS = 150;

let isPopupClosing = false;

function finishPopupClose(commitPromise?: Promise<void>): void {
  if (isPopupClosing) return;
  isPopupClosing = true;

  if (!commitPromise) {
    closePopupWindowSoon();
    return;
  }

  // Wait briefly for switchToTab IPC to complete before closing the popup
  // window, so window.close() never cuts off the tab-switch message.
  Promise.race([
    commitPromise,
    new Promise<void>((resolve) =>
      setTimeout(resolve, SWITCH_TO_TAB_ACK_TIMEOUT_MS),
    ),
  ]).finally(() => {
    closePopupWindowSoon();
  });
}

function setupPopupLifecycle(): void {
  const popupOpenTime = Date.now();

  // Debounced close — only close if the popup has been visible long enough.
  // This prevents premature closing from transient focus shifts during
  // window creation and tab switching.
  let blurCloseTimer: ReturnType<typeof setTimeout> | null = null;

  const debouncedClose = () => {
    if (blurCloseTimer) clearTimeout(blurCloseTimer);
    blurCloseTimer = setTimeout(() => {
      if (commitPendingQuickSwitchIfScheduled()) {
        return;
      }
      if (state.isQuickSwitchVisible) {
        closeQuickSwitch();
      } else {
        finishPopupClose();
      }
    }, 50);
  };

  // Cancel debounced close if focus returns to the popup
  window.addEventListener("focus", () => {
    if (blurCloseTimer) {
      clearTimeout(blurCloseTimer);
      blurCloseTimer = null;
    }
  });

  // Auto-close once focus leaves the popup (e.g. tab switch completed or user
  // clicked outside). Keyboard commit/cancel (Alt release, Enter, Escape) is
  // handled by the shared overlay engine and calls finishPopupClose via
  // setQuickSwitchCloseHandler so there is no timer race.
  window.addEventListener("blur", () => {
    const elapsed = Date.now() - popupOpenTime;
    if (elapsed < MIN_POPUP_DISPLAY_MS) {
      return;
    }
    debouncedClose();
  });
}

async function requestTabsFromBackground(): Promise<QuickSwitchPayload | null> {
  try {
    const response = await chrome.runtime.sendMessage({
      action: "getTabsForQuickSwitch",
    });

    if (!response?.success || !Array.isArray(response.tabs)) {
      return null;
    }

    const tabs = response.tabs as Tab[];
    const currentWindowId =
      typeof response.currentWindowId === "number"
        ? response.currentWindowId
        : null;
    const windows = (
      Array.isArray(response.windows) ? response.windows : []
    ) as WindowInfo[];
    const activeTabId =
      typeof response.activeTabId === "number"
        ? response.activeTabId
        : getActiveTabId(tabs, currentWindowId);

    return {
      tabs,
      groups: (Array.isArray(response.groups) ? response.groups : []) as Group[],
      activeTabId,
      currentWindowId,
      windows,
      invokedViaAltShortcut:
        typeof response.invokedViaAltShortcut === "boolean"
          ? response.invokedViaAltShortcut
          : true,
    };
  } catch (error) {
    console.error("[QS POPUP] Failed to request tabs:", error);
    return null;
  }
}

function parseStoredQuickSwitchPayload(stored: unknown): QuickSwitchPayload | null {
  const quickSwitchState = stored as
    | {
        tabs?: Tab[];
        groups?: Group[];
        activeTabId?: number;
        currentWindowId?: number;
        windows?: WindowInfo[];
        invokedViaAltShortcut?: boolean;
      }
    | undefined;

  if (
    !quickSwitchState ||
    !Array.isArray(quickSwitchState.tabs) ||
    quickSwitchState.tabs.length === 0
  ) {
    return null;
  }

  const currentWindowId =
    typeof quickSwitchState.currentWindowId === "number"
      ? quickSwitchState.currentWindowId
      : null;

  return {
    tabs: quickSwitchState.tabs,
    groups: Array.isArray(quickSwitchState.groups) ? quickSwitchState.groups : [],
    activeTabId:
      typeof quickSwitchState.activeTabId === "number"
        ? quickSwitchState.activeTabId
        : getActiveTabId(quickSwitchState.tabs, currentWindowId),
    currentWindowId,
    windows: Array.isArray(quickSwitchState.windows)
      ? quickSwitchState.windows
      : [],
    invokedViaAltShortcut:
      typeof quickSwitchState.invokedViaAltShortcut === "boolean"
        ? quickSwitchState.invokedViaAltShortcut
        : true,
  };
}

async function initialize(): Promise<void> {
  installQuickSwitchAltTracking();
  setQuickSwitchCloseHandler(finishPopupClose);
  await initializeProtectedPopup<QuickSwitchPayload>({
    storageKey: "QuickSwitchTabData",
    errorLabel: "[QS POPUP]",
    overlayId: "quick-switch-overlay",
    containerSelector: ".tab-flow-container.quick-switch-container",
    parseStored: parseStoredQuickSwitchPayload,
    fallbackLoader: requestTabsFromBackground,
    isEmpty: (payload) => payload.tabs.length === 0,
    setupLifecycle: setupPopupLifecycle,
    render: async (payload) => {
      await showQuickSwitch(payload.tabs, payload.activeTabId, payload.groups, {
        invokedViaAltShortcut: payload.invokedViaAltShortcut,
        currentWindowId: payload.currentWindowId,
        windows: payload.windows,
      });
    },
    cycleAction: {
      action: "QuickSwitchPopupCycleNext",
      onCycle: () => {
        advanceQuickSwitchSelection(1);
      },
    },
  });
}

initialize().catch((error) => {
  console.error("[QS POPUP] Initialization failed:", error);
  closePopupWindowSoon();
});
