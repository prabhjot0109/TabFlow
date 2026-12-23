import { state } from "./state";
import { showTabFlow } from "./ui/overlay";
import {
  showQuickSwitch,
  closeQuickSwitch,
  advanceQuickSwitchSelection,
  commitPendingQuickSwitchIfScheduled,
  installQuickSwitchAltTracking,
  noteQuickSwitchInvocationStarting,
} from "./ui/quick-switch";
import { selectCommandNext, selectNext } from "./input/keyboard";
import { enforceSingleSelection } from "./ui/rendering";
import { closeOverlay } from "./actions";
import { closeShortcutsPopover } from "./input/command-controller";
import { installMediaObserver } from "./media-observer";

// ============================================================================
// AUTO-CLOSE ON FOCUS / VISIBILITY CHANGE
// Close the overlay as soon as the page loses focus (e.g. user switches apps)
// or the document becomes hidden (user switches tabs). This keeps the
// extension "fresh" when returning to the page.
// ============================================================================
const closeAnyOverlayIfOpen = () => {
  if (state.isOverlayVisible) closeOverlay();
  if (state.isQuickSwitchVisible) {
    if (!commitPendingQuickSwitchIfScheduled()) {
      closeQuickSwitch();
    }
  }
};

const handleExtensionMessage = (
  request: any,
  _: chrome.runtime.MessageSender,
  sendResponse: (response?: any) => void,
): boolean => {
  if (request.action === "showTabFlow") {
    // If overlay already visible, treat repeated Alt+W as cycle-next
    if (state.isOverlayVisible) {
      if (state.shortcutsOpen) {
        closeShortcutsPopover({ restoreFocus: true });
        sendResponse({ success: true, advanced: false });
        return true;
      }
      if (state.commandMode.active) {
        selectCommandNext();
        sendResponse({ success: true, advanced: true });
        return true;
      }
      selectNext();
      // Ensure only one selection is highlighted
      enforceSingleSelection(true);
      sendResponse({ success: true, advanced: true });
      return true;
    }
    showTabFlow(request.tabs, request.activeTabId, request.groups, {
      currentWindowId: request.currentWindowId,
      windows: request.windows,
    });
    sendResponse({ success: true });
  } else if (request.action === "showQuickSwitch") {
    // Quick switch (Alt+Q) - Alt+Tab style without search bar
    if (state.isQuickSwitchVisible) {
      // Cycle to next tab
      advanceQuickSwitchSelection(1);
      sendResponse({ success: true, advanced: true });
      return true;
    }
    showQuickSwitch(request.tabs, request.activeTabId, request.groups, {
      invokedViaAltShortcut: request.invokedViaAltShortcut,
      currentWindowId: request.currentWindowId,
      windows: request.windows,
    });
    sendResponse({ success: true });
  } else if (request.action === "quickSwitchCycleIfOpen") {
    if (!state.isQuickSwitchVisible) {
      noteQuickSwitchInvocationStarting();
      sendResponse({ success: true, advanced: false });
      return true;
    }
    advanceQuickSwitchSelection(1);
    sendResponse({ success: true, advanced: true });
    return true;
  }
  return true;
};

function initializeContentScript() {
  installQuickSwitchAltTracking();
  installMediaObserver();

  window.addEventListener("blur", closeAnyOverlayIfOpen);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) closeAnyOverlayIfOpen();
  });

  chrome.runtime.onMessage.addListener(handleExtensionMessage);
}

// chrome.scripting.executeScript will happily evaluate this file a second time
// in a tab that already has it — the background only injects on a failed
// sendMessage, but a partially-initialised first run puts us exactly there.
// A re-run would double every listener and, because the fresh module instance
// has no handle on the existing overlay, append a second one into the shadow
// root. The flag lives on `window` because module scope is per-injection.
const INJECTION_FLAG = "__tabFlowContentScriptLoaded";
const injectionScope = window as unknown as Record<string, boolean | undefined>;

if (!injectionScope[INJECTION_FLAG]) {
  // Flag after initialising, not before: if this throws part way the tab has
  // no working message listener, and a later injection retrying is far better
  // than a flag that permanently blocks recovery.
  initializeContentScript();
  injectionScope[INJECTION_FLAG] = true;
}
