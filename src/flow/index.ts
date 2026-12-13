// ============================================================================
// Flow Popup - Protected page fallback using the same overlay engine
// as injected Flow on normal websites.
// ============================================================================

import { showTabFlow } from "../content/ui/overlay";
import { selectNext } from "../content/input/keyboard";
import { enforceSingleSelection } from "../content/ui/rendering";
import { state } from "../content/state";
import type { Group, Tab, WindowInfo } from "../shared/types";
import {
  closePopupWindowSoon,
  getActiveTabId,
  initializeProtectedPopup,
} from "../shared/protected-popup";

type FlowPayload = {
  tabs: Tab[];
  groups: Group[];
  activeTabId: number | null;
  currentWindowId?: number | null;
  windows?: WindowInfo[];
};

function setupPopupLifecycle(closePopupWindowSoon: () => void): void {
  let monitor: number | undefined;
  const cleanupAndClose = () => {
    if (monitor !== undefined) {
      window.clearInterval(monitor);
      monitor = undefined;
    }
    closePopupWindowSoon();
  };
  // Close once focus moves to another tab/window.
  window.addEventListener("blur", cleanupAndClose);

  // Escape should close popup window when no sub-palette is open.
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        event.key === "Escape" &&
        !state.shortcutsOpen &&
        !state.commandMode.active
      ) {
        cleanupAndClose();
      }
    },
    true,
  );

  // If the overlay is closed without blur, close popup shell too.
  monitor = window.setInterval(() => {
    if (!state.isOverlayVisible && !state.isClosing) {
      if (monitor !== undefined) {
        window.clearInterval(monitor);
        monitor = undefined;
      }
      closePopupWindowSoon();
    }
  }, 120);
}

async function requestTabsFromBackground(): Promise<FlowPayload | null> {
  try {
    const response = await chrome.runtime.sendMessage({ action: "getTabsForFlow" });
    if (!response?.success || !Array.isArray(response.tabs)) {
      return null;
    }

    const tabs = response.tabs as Tab[];
    const groups = (Array.isArray(response.groups) ? response.groups : []) as Group[];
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
        : (tabs.find(
            (tab) =>
              tab.active &&
              (currentWindowId === null || tab.windowId === currentWindowId) &&
              typeof tab.id === "number",
          )?.id ?? getActiveTabId(tabs));
    return {
      tabs,
      groups,
      activeTabId,
      currentWindowId,
      windows,
    };
  } catch (error) {
    console.error("[FLOW POPUP] Failed to request tabs:", error);
    return null;
  }
}

function parseStoredFlowPayload(stored: unknown): FlowPayload | null {
  const flowState = stored as
    | {
        tabs?: Tab[];
        groups?: Group[];
        activeTabId?: number;
        currentWindowId?: number;
        windows?: WindowInfo[];
      }
    | undefined;

  if (!flowState || !Array.isArray(flowState.tabs) || flowState.tabs.length === 0) {
    return null;
  }

  return {
    tabs: flowState.tabs,
    groups: Array.isArray(flowState.groups) ? flowState.groups : [],
    activeTabId:
      typeof flowState.activeTabId === "number"
        ? flowState.activeTabId
        : getActiveTabId(flowState.tabs),
    currentWindowId:
      typeof flowState.currentWindowId === "number"
        ? flowState.currentWindowId
        : null,
    windows: Array.isArray(flowState.windows) ? flowState.windows : [],
  };
}

async function initialize(): Promise<void> {
  await initializeProtectedPopup<FlowPayload>({
    storageKey: "FlowTabData",
    errorLabel: "[FLOW POPUP]",
    overlayId: "visual-tab-flow-overlay",
    containerSelector: ".tab-flow-container",
    parseStored: parseStoredFlowPayload,
    fallbackLoader: requestTabsFromBackground,
    isEmpty: (payload) => payload.tabs.length === 0,
    setupLifecycle: setupPopupLifecycle,
    render: (payload) => {
      showTabFlow(payload.tabs, payload.activeTabId, payload.groups, {
        currentWindowId: payload.currentWindowId,
        windows: payload.windows,
      });
    },
    cycleAction: {
      action: "FlowPopupCycleNext",
      onCycle: () => {
        selectNext();
        enforceSingleSelection(true);
      },
    },
  });
}

initialize().catch((error) => {
  console.error("[FLOW POPUP] Initialization failed:", error);
  closePopupWindowSoon();
});
