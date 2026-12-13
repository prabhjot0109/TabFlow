// ============================================================================
// Background Service Worker for Visual Tab Flow
// ============================================================================
// PERFORMANCE-OPTIMIZED IMPLEMENTATION (MODULAR)
// Target: <100ms overlay open, <50MB with 100 tabs, 60fps animations
// ============================================================================

import { PERF_CONFIG } from "./config";
import { LRUCache } from "./cache/lru-cache";
import { perfMetrics } from "./utils/performance";
import * as mediaTracker from "./services/media-tracker";
import * as mediaController from "./services/media-controller";
import * as closedTabs from "./services/closed-tabs";
import * as screenshot from "./services/screenshot";
import mediaObserverPath from "../content/media-observer.ts?script";
import {
  buildFlowPayload,
  buildQuickSwitchPayload,
} from "./services/tab-data";
import {
  armOrCycleQuickSwitch,
  handleMessage,
  isQuickSwitchAltCommand,
  sendMessageWithRetry,
  type QuickSwitchArmResult,
} from "./handlers/messages";
import { getCenteredPopupBounds } from "../shared/panel";
import {
  hasBroadHostAccess,
  hasBroadHostAccessSync,
  trackBroadHostAccess,
} from "../shared/host-access";
import type { Group, Tab, WindowInfo } from "../shared/types";

const DEBUG_LOGGING = false;
const log = (...args: unknown[]) => {
  if (DEBUG_LOGGING) {
    console.log(...args);
  }
};

// ============================================================================
// GLOBAL STATE
// ============================================================================

const screenshotCache = new LRUCache(
  PERF_CONFIG.MAX_CACHED_TABS,
  PERF_CONFIG.MAX_CACHE_BYTES,
);
const SCREENSHOT_PROFILE_VERSION = 2;

// Track the popup window ID to avoid duplicates
let FlowPopupWindowId: number | null = null;

// ============================================================================
// POPUP WINDOW FALLBACK (for protected pages)
// ============================================================================

async function openFlowPopup(
  tabsData: Tab[],
  groupsData: Group[],
  activeTabId: number,
  currentWindowId?: number,
  windows: WindowInfo[] = [],
): Promise<void> {
  try {
    // Check if popup already exists and is still open
    if (FlowPopupWindowId !== null) {
      try {
        const existingWindow = await chrome.windows.get(FlowPopupWindowId);
        if (existingWindow) {
          // Focus the existing popup
          await chrome.windows.update(FlowPopupWindowId, { focused: true });

          // If the popup is already open, treat repeated command as cycle-next
          log("[POPUP] Sending FlowPopupCycleNext message");
          try {
            // Send message to all extension contexts (popup will receive it)
            chrome.runtime.sendMessage({ action: "FlowPopupCycleNext" });
          } catch (err) {
            log("[POPUP] Message send error:", err);
          }
          return;
        }
      } catch {
        // Window no longer exists, proceed to create new one
        FlowPopupWindowId = null;
      }
    }

    // Store tab data in session storage for the popup to retrieve
    await chrome.storage.session.set({
      FlowTabData: {
        tabs: tabsData,
        groups: groupsData,
        activeTabId: activeTabId,
        currentWindowId,
        windows,
      },
    });

    // Get the current window to position the popup
    const currentWindow = await chrome.windows.getCurrent();
    const popupBounds = getCenteredPopupBounds(currentWindow);

    // Create popup window
    const popupWindow = await chrome.windows.create({
      url: chrome.runtime.getURL("src/flow/index.html"),
      type: "popup",
      width: popupBounds.width,
      height: popupBounds.height,
      left: popupBounds.left,
      top: popupBounds.top,
      focused: true,
    });

    if (popupWindow?.id) {
      FlowPopupWindowId = popupWindow.id;

      // Listen for window close to reset the ID
      const handleWindowRemoved = (windowId: number) => {
        if (windowId === FlowPopupWindowId) {
          FlowPopupWindowId = null;
          chrome.windows.onRemoved.removeListener(handleWindowRemoved);
        }
      };
      chrome.windows.onRemoved.addListener(handleWindowRemoved);
    }

    log("[POPUP] Flow popup window created");
  } catch (error) {
    console.error("[POPUP] Failed to create Flow popup:", error);
  }
}

// Track the quick switch popup window ID to avoid duplicates
let QuickSwitchPopupWindowId: number | null = null;

async function openQuickSwitchPopup(
  tabsData: Tab[],
  groupsData: Group[],
  activeTabId: number,
  invokedViaAltShortcut = true,
): Promise<void> {
  try {
    // Check if popup already exists and is still open
    if (QuickSwitchPopupWindowId !== null) {
      try {
        const existingWindow = await chrome.windows.get(
          QuickSwitchPopupWindowId,
        );
        if (existingWindow) {
          // Focus the existing popup
          await chrome.windows.update(QuickSwitchPopupWindowId, {
            focused: true,
          });

          // If the popup is already open, treat repeated command as cycle-next
          log("[QUICK SWITCH] Sending QuickSwitchPopupCycleNext message");
          try {
            chrome.runtime.sendMessage({ action: "QuickSwitchPopupCycleNext" });
          } catch (err) {
            log("[QUICK SWITCH] Message send error:", err);
          }
          return;
        }
      } catch {
        // Window no longer exists, proceed to create new one
        QuickSwitchPopupWindowId = null;
      }
    }

    // Store tab data in session storage for the popup to retrieve
    await chrome.storage.session.set({
      QuickSwitchTabData: {
        tabs: tabsData,
        groups: groupsData,
        activeTabId: activeTabId,
        invokedViaAltShortcut,
      },
    });

    // Get the current window to position the popup
    const currentWindow = await chrome.windows.getCurrent();
    const popupBounds = getCenteredPopupBounds(currentWindow);

    // Create popup window with quick switch page
    const popupWindow = await chrome.windows.create({
      url: chrome.runtime.getURL("src/quick-switch/index.html"),
      type: "popup",
      width: popupBounds.width,
      height: popupBounds.height,
      left: popupBounds.left,
      top: popupBounds.top,
      focused: true,
    });

    if (popupWindow?.id) {
      QuickSwitchPopupWindowId = popupWindow.id;

      // Listen for window close to reset the ID
      const handleWindowRemoved = (windowId: number) => {
        if (windowId === QuickSwitchPopupWindowId) {
          QuickSwitchPopupWindowId = null;
          chrome.windows.onRemoved.removeListener(handleWindowRemoved);
        }
      };
      chrome.windows.onRemoved.addListener(handleWindowRemoved);
    }

    log("[POPUP] Quick Switch popup window created");
  } catch (error) {
    console.error("[POPUP] Failed to create Quick Switch popup:", error);
  }
}

// ============================================================================
// INITIALIZATION
// ============================================================================

const MEDIA_OBSERVER_SCRIPT_ID = "tabflow-media-observer";

async function bootstrapOpenMediaTabs(): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
    const targets = tabs.filter(
      (tab): tab is chrome.tabs.Tab & { id: number } =>
        typeof tab.id === "number" && !tab.discarded,
    );

    await Promise.allSettled(
      targets.map(async (tab) => {
        await mediaController.installMediaHookInTab(tab.id);
        await chrome.scripting
          .executeScript({
            target: { tabId: tab.id, allFrames: true },
            files: [mediaObserverPath],
          })
          .catch(() => {});
        await mediaController.probeTabMedia(tab.id);
      }),
    );
  } catch (error) {
    console.debug("[MEDIA] Failed to bootstrap open tabs:", error);
  }
}

async function syncMediaScriptRegistration(hasAccess: boolean): Promise<void> {
  if (typeof chrome === "undefined" || !chrome.scripting) return;

  try {
    const existing = await chrome.scripting
      .getRegisteredContentScripts({ ids: [MEDIA_OBSERVER_SCRIPT_ID] })
      .catch(() => []);

    if (!hasAccess) {
      if (existing.length > 0) {
        await chrome.scripting
          .unregisterContentScripts({ ids: [MEDIA_OBSERVER_SCRIPT_ID] })
          .catch(() => {});
      }
      return;
    }

    if (existing.length === 0) {
      await chrome.scripting.registerContentScripts([
        {
          id: MEDIA_OBSERVER_SCRIPT_ID,
          js: [mediaObserverPath],
          matches: ["http://*/*", "https://*/*"],
          allFrames: true,
          runAt: "document_idle",
          persistAcrossSessions: false,
        },
      ]);
    }

    void bootstrapOpenMediaTabs();
  } catch (error) {
    console.debug("[MEDIA] Failed to sync dynamic media script:", error);
  }
}

async function initialize(): Promise<void> {
  log("═══════════════════════════════════════════════════════");
  log("Visual Tab Flow - Performance Optimized (Modular)");
  log("═══════════════════════════════════════════════════════");
  log(
    `Cache: Max ${PERF_CONFIG.MAX_CACHED_TABS} tabs, ${(
      PERF_CONFIG.MAX_CACHE_BYTES /
      1024 /
      1024
    ).toFixed(2)}MB`,
  );
  log(`Rate Limit: 1 capture per ${PERF_CONFIG.THROTTLE_INTERVAL}ms`);
  log(`Target: <100ms overlay open, <50MB memory, 60fps`);
  log("═══════════════════════════════════════════════════════");

  await loadCacheSettings();
  await refreshScreenshotCacheIfProfileChanged();
  await trackBroadHostAccess();

  // Load persisted data
  await mediaTracker.loadTabsWithMedia();
  await screenshot.loadQualityTierFromStorage();
  await closedTabs.initClosedTabsTracker();

  await syncMediaScriptRegistration(hasBroadHostAccessSync());

  if (typeof chrome !== "undefined" && chrome.permissions) {
    const handlePermissionChange = () => {
      void hasBroadHostAccess().then((granted) => {
        void syncMediaScriptRegistration(granted);
      });
    };
    chrome.permissions.onAdded.addListener(handlePermissionChange);
    chrome.permissions.onRemoved.addListener(handlePermissionChange);
  }

  // Initialize tabs after a short delay
  setTimeout(() => {
    void mediaTracker.initializeAudibleTabs();
  }, 100);
}

// Capture the tab the user just invoked the switcher from. A keyboard command
// (or action click) grants `activeTab` for the current tab, which is all
// `captureVisibleTab` needs — no broad host permission required. This is the
// capture that always runs; the activation capture below only runs once the
// user has opted into broad host access.
//
// The capture is awaited and taken with `immediate` (no settle delay) so it
// happens BEFORE the overlay is drawn over the page — otherwise the screenshot
// would include our own overlay. It returns instantly when the cache is still
// fresh, so repeated opens stay fast.
async function captureInvokedTab(tab: chrome.tabs.Tab): Promise<void> {
  if (typeof tab.id !== "number" || !screenshot.isTabCapturable(tab)) {
    return;
  }
  try {
    await screenshot.captureTabScreenshot(tab.id, screenshotCache, null, {
      immediate: true,
    });
  } catch (error) {
    console.debug("[CAPTURE] Failed to capture invoked tab:", error);
  }
}

// Capturing as tabs are activated is what populates previews beyond the single
// tab the switcher was invoked from — captureVisibleTab can only ever photograph
// the foreground tab, so this is the only way coverage accumulates. A plain tab
// switch is not a user invocation, so it needs broad host access and stays a
// no-op until the user opts in from the options page.
const ACTIVATION_CAPTURE_DELAY = 400;
let activationCaptureTimer: ReturnType<typeof setTimeout> | null = null;
let pendingActivationTabId: number | null = null;

// Bumped every time the switcher is invoked. An activation capture queued just
// beforehand must not go through once the overlay is on screen, or it
// photographs our own UI and files it as that tab's preview. Cancelling the
// timer is not enough on its own: a capture already in flight can spend over a
// second waiting for a slot, so it re-checks this before taking the shot.
let invocationEpoch = 0;

function beginInvocation(): void {
  invocationEpoch++;
  if (activationCaptureTimer) {
    clearTimeout(activationCaptureTimer);
    activationCaptureTimer = null;
  }
  pendingActivationTabId = null;
}

function scheduleActivationCapture(tabId: number): void {
  if (!hasBroadHostAccessSync()) return;

  // Only the tab the user settles on is worth a capture; cycling past a dozen
  // tabs should not spend a dozen slots.
  pendingActivationTabId = tabId;
  if (activationCaptureTimer) clearTimeout(activationCaptureTimer);

  activationCaptureTimer = setTimeout(() => {
    activationCaptureTimer = null;
    const target = pendingActivationTabId;
    pendingActivationTabId = null;
    if (target !== null) void captureActivatedTab(target);
  }, ACTIVATION_CAPTURE_DELAY);
}

async function captureActivatedTab(tabId: number): Promise<void> {
  const epoch = invocationEpoch;

  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active || !screenshot.isTabCapturable(tab)) return;

    // A recent preview is good enough; don't spend quota re-shooting it.
    if (screenshotCache.isFresh(tabId, PERF_CONFIG.SCREENSHOT_CACHE_DURATION)) {
      return;
    }

    await screenshot.captureTabScreenshot(tabId, screenshotCache, null, {
      shouldAbort: () => epoch !== invocationEpoch,
    });
  } catch (error) {
    console.debug("[CAPTURE] Activation capture skipped:", error);
  }
}

async function refreshScreenshotCacheIfProfileChanged(): Promise<void> {
  try {
    const result = await chrome.storage.local.get(["screenshotProfileVersion"]);
    const storedVersion =
      typeof result.screenshotProfileVersion === "number"
        ? result.screenshotProfileVersion
        : 0;

    if (storedVersion >= SCREENSHOT_PROFILE_VERSION) {
      return;
    }

    screenshotCache.clear();
    await chrome.storage.local.set({
      screenshotProfileVersion: SCREENSHOT_PROFILE_VERSION,
    });
  } catch (error) {
    console.warn("[CACHE] Failed to refresh screenshot cache profile:", error);
  }
}

async function loadCacheSettings(): Promise<void> {
  try {
    const result = await chrome.storage.local.get([
      "cacheMaxTabs",
      "cacheMaxMB",
    ]);

    const maxTabs =
      typeof result.cacheMaxTabs === "number"
        ? result.cacheMaxTabs
        : PERF_CONFIG.MAX_CACHED_TABS;

    const maxMB =
      typeof result.cacheMaxMB === "number"
        ? result.cacheMaxMB
        : PERF_CONFIG.MAX_CACHE_BYTES / 1024 / 1024;

    await screenshotCache.ready;
    screenshotCache.resize(maxTabs, Math.round(maxMB * 1024 * 1024));
    log(`[CACHE] Limits set to ${maxTabs} tabs, ${Math.round(maxMB)}MB total`);
  } catch (error) {
    console.warn("[CACHE] Failed to load cache settings:", error);
  }
}

// ============================================================================
// TAB EVENT LISTENERS
// ============================================================================

if (typeof chrome !== "undefined" && chrome.tabs) {
  // Recency needs no bookkeeping here — Chrome stamps tabs.Tab.lastAccessed
  // itself, which is what sortTabsByRecent reads. This listener exists only to
  // queue a preview capture, and only when broad host access has been granted.
  chrome.tabs.onActivated.addListener(
    (activeInfo: chrome.tabs.OnActivatedInfo) => {
      try {
        scheduleActivationCapture(activeInfo.tabId);
      } catch (e) {
        console.debug("[TAB] Error in onActivated:", e);
      }
    },
  );

  // Listen for tab updates
  chrome.tabs.onCreated?.addListener((tab: chrome.tabs.Tab) => {
    try {
      closedTabs.recordLiveTab(tab);
    } catch (e) {
      console.debug("[TAB] Error in onCreated:", e);
    }
  });

  chrome.tabs.onUpdated.addListener(
    (
      tabId: number,
      changeInfo: chrome.tabs.OnUpdatedInfo,
      tab: chrome.tabs.Tab,
    ) => {
      try {
        closedTabs.recordLiveTab(tab);
        if (changeInfo.status === "loading") {
          mediaTracker.removeMediaTab(tabId);
          if (
            hasBroadHostAccessSync() &&
            tab.url &&
            /^https?:\/\//i.test(tab.url)
          ) {
            void mediaController.installMediaHookInTab(tabId);
          }
        }

        if (changeInfo.audible !== undefined) {
          mediaTracker.reportAudibleChange(
            tabId,
            changeInfo.audible,
            Boolean(tab.mutedInfo?.muted),
          );
        }

        if (changeInfo.mutedInfo !== undefined) {
          if (tab.mutedInfo?.muted) {
            mediaTracker.reportMediaState(
              tabId,
              { hasMedia: true },
              mediaTracker.AUDIBLE_SIGNAL_FRAME_ID,
            );
          } else if (!tab.audible) {
            mediaTracker.reportAudibleChange(tabId, false, false);
          }
        }
      } catch (e) {
        console.debug("[TAB] Error in onUpdated:", e);
      }
    },
  );

  // Clean up when tabs are closed
  chrome.tabs.onRemoved.addListener((tabId: number) => {
    try {
      void closedTabs.recordClosedTabById(tabId);
      screenshotCache.delete(tabId);
      mediaTracker.removeMediaTab(tabId);
      console.debug(`[CLEANUP] Removed tab ${tabId} from cache`);
    } catch (e) {
      console.debug("[TAB] Error in onRemoved:", e);
    }
  });
} else {
  console.error("[INIT] chrome.tabs API not available");
}

// ============================================================================
// COMMAND HANDLER
// ============================================================================

// Broad host access is what turns previews from "the tab you invoked from"
// into "every tab", but it cannot be requested from here — that needs a user
// gesture. Open the options page once on install so the toggle is the first
// thing a new user sees, rather than something they find months later.
if (typeof chrome !== "undefined" && chrome.runtime?.onInstalled) {
  chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason !== "install") return;
    chrome.runtime.openOptionsPage().catch((error) => {
      console.debug("[INIT] Could not open options page on install:", error);
    });
  });
}

if (typeof chrome !== "undefined" && chrome.commands) {
  chrome.commands.onCommand.addListener((command, tab) => {
    if (command === "show-tab-flow" || command === "cycle-next-tab") {
      handleShowTabFlow();
    } else if (command === "quick-switch") {
      handleQuickSwitch(tab);
    }
  });
}

async function probeUnprobedMediaTabs(windowId: number): Promise<void> {
  if (!hasBroadHostAccessSync()) return;

  try {
    const tabs = await chrome.tabs.query({ windowType: "normal" });
    const candidates = tabs.filter(
      (tab): tab is chrome.tabs.Tab & { id: number } =>
        typeof tab.id === "number" &&
        !tab.discarded &&
        Boolean(tab.url && /^https?:\/\//i.test(tab.url)) &&
        !mediaTracker.hasRealFrameReport(tab.id),
    );
    if (candidates.length === 0) return;

    // Prioritize audible/muted tabs and current-window tabs first, cap total to keep overlay open <100ms.
    candidates.sort((a, b) => {
      const aMedia = Number(Boolean(a.audible || a.mutedInfo?.muted));
      const bMedia = Number(Boolean(b.audible || b.mutedInfo?.muted));
      if (aMedia !== bMedia) return bMedia - aMedia;
      return Number(b.windowId === windowId) - Number(a.windowId === windowId);
    });
    const batch = candidates.slice(0, 12);

    await Promise.race([
      Promise.allSettled(
        batch.map((tab) => mediaController.probeTabMedia(tab.id)),
      ),
      new Promise<void>((resolve) => setTimeout(resolve, 40)),
    ]);
  } catch {
    // Ignore probe errors
  }
}

// Handle showing the Tab Flow - OPTIMIZED FOR <100ms
async function handleShowTabFlow(): Promise<void> {
  beginInvocation();

  // Ensure cache is ready — cap the wait so a slow IndexedDB can't hang startup.
  if (screenshotCache.ready) {
    await Promise.race([
      screenshotCache.ready,
      new Promise<void>((resolve) => setTimeout(resolve, 300)),
    ]);
  }
  const startTime = performance.now();

  try {
    // If the protected-page fallback popup is currently focused, the command
    // should cycle selection inside that popup (matching the in-page overlay
    // behavior) instead of attempting to inject into the popup tab.
    try {
      const currentWindow = await chrome.windows.getCurrent();
      const [currentActiveTab] = await chrome.tabs.query({
        active: true,
        windowId: currentWindow.id,
      });

      const FlowUrl = chrome.runtime.getURL("src/flow/index.html");
      if (
        currentWindow?.type === "popup" &&
        currentActiveTab?.url === FlowUrl
      ) {
        chrome.runtime.sendMessage({ action: "FlowPopupCycleNext" });
        return;
      }
    } catch {
      // Ignore detection errors and proceed with normal flow
    }

    const currentWindow = await chrome.windows.getLastFocused({
      populate: false,
      windowTypes: ["normal"],
    }).catch(() => null) ?? await chrome.windows.getCurrent();
    if (typeof currentWindow?.id !== "number") {
      console.warn("[INJECT] No current window ID found");
      return;
    }

    // Get active tab first so we can capture its clean preview BEFORE the
    // overlay is drawn over the page (otherwise the screenshot includes the
    // overlay) and before we build the payload, so the payload carries it.
    const [activeTab] = await chrome.tabs.query({
      active: true,
      windowId: currentWindow.id,
    });

    if (!activeTab || typeof activeTab.id !== "number") {
      console.warn("[INJECT] No active tab found to open overlay");
      return;
    }

    const capturable = screenshot.isTabCapturable(activeTab);
    await Promise.all([
      capturable ? captureInvokedTab(activeTab) : Promise.resolve(),
      capturable ? mediaController.probeTabMedia(activeTab.id) : Promise.resolve(null),
      probeUnprobedMediaTabs(currentWindow.id),
    ]);

    const {
      tabs: tabsData,
      groups: groupsData,
      currentWindowId,
      windows,
    } = await buildFlowPayload(currentWindow.id, screenshotCache, {
      recordCacheMetrics: true,
    });

    if (!capturable) {
      console.log(
        "[INJECT] Protected page detected, opening popup window fallback...",
      );
      // Open popup window for protected pages
      await openFlowPopup(
        tabsData,
        groupsData,
        activeTab.id,
        currentWindowId,
        windows,
      );
      return;
    }

    let delivered = false;
    try {
      delivered = await sendMessageWithRetry(activeTab.id, {
        action: "showTabFlow",
        tabs: tabsData,
        groups: groupsData,
        activeTabId: activeTab.id,
        currentWindowId,
        windows,
      });
    } catch (error) {
      console.error("[ERROR] Failed to send Tab Flow message:", error);
    }

    if (!delivered) {
      console.warn(
        "[INJECT] Content script unavailable. Falling back to popup window.",
      );
      await openFlowPopup(
        tabsData,
        groupsData,
        activeTab.id,
        currentWindowId,
        windows,
      );
      return;
    }

    const duration = performance.now() - startTime;
    perfMetrics.recordOverlayOpen(duration);
  } catch (error) {
    console.error("[ERROR] Failed to show Tab Flow:", error);
  }
}

// Handle Quick Switch (Alt+Q) - Alt+Tab style switching without search
async function handleQuickSwitch(
  commandTab?: chrome.tabs.Tab,
  options: { fromToolbarPopup?: boolean } = {},
): Promise<void> {
  beginInvocation();

  // FAST PATH: If Quick Switch popup already exists, cycle selection and return
  if (QuickSwitchPopupWindowId !== null) {
    try {
      const existingWindow = await chrome.windows.get(QuickSwitchPopupWindowId);
      if (existingWindow) {
        // Focus the existing popup
        await chrome.windows.update(QuickSwitchPopupWindowId, {
          focused: true,
        });
        // Cycle to next tab
        log("[QUICK SWITCH] Popup exists, sending cycle message");
        try {
          chrome.runtime.sendMessage({ action: "QuickSwitchPopupCycleNext" });
        } catch (err) {
          log("[QUICK SWITCH] Message send error:", err);
        }
        return;
      }
    } catch {
      // Window no longer exists, clear the ID and continue
      QuickSwitchPopupWindowId = null;
    }
  }

  const quickSwitchPopupPrefix = chrome.runtime
    .getURL("src/quick-switch/index.html")
    .split("?")[0];

  // FAST PATH: If currently focused on quick switch popup, cycle and return.
  try {
    if (commandTab?.url?.startsWith(quickSwitchPopupPrefix)) {
      const win =
        typeof commandTab.windowId === "number"
          ? await chrome.windows.get(commandTab.windowId).catch(() => null)
          : null;
      if (win?.type === "popup") {
        log("[QUICK SWITCH] Inside popup, sending cycle message");
        chrome.runtime.sendMessage({ action: "QuickSwitchPopupCycleNext" });
        return;
      }
    } else if (!commandTab) {
      const currentWindow = await chrome.windows.getCurrent();
      const [currentActiveTab] = await chrome.tabs.query({
        active: true,
        windowId: currentWindow.id,
      });

      if (
        currentWindow?.type === "popup" &&
        currentActiveTab?.url?.startsWith(quickSwitchPopupPrefix)
      ) {
        log("[QUICK SWITCH] Inside popup, sending cycle message");
        chrome.runtime.sendMessage({ action: "QuickSwitchPopupCycleNext" });
        return;
      }
    }
  } catch {
    // Ignore detection errors and proceed with normal flow
  }

  try {
    let activeTab = commandTab;
    let targetWindowId =
      typeof commandTab?.windowId === "number" ? commandTab.windowId : undefined;

    if (!activeTab || typeof activeTab.id !== "number" || typeof targetWindowId !== "number") {
      const currentWindow =
        (await chrome.windows
          .getLastFocused({ populate: false, windowTypes: ["normal"] })
          .catch(() => null)) ?? (await chrome.windows.getCurrent());
      targetWindowId = currentWindow?.id;
      const [queriedTab] = await chrome.tabs.query({
        active: true,
        windowId: targetWindowId,
      });
      activeTab = queriedTab;
    }

    if (!activeTab || typeof activeTab.id !== "number") {
      console.warn("[QUICK SWITCH] No active tab found");
      return;
    }

    const capturable = screenshot.isTabCapturable(activeTab);
    let armResult: QuickSwitchArmResult = "uninjectable";

    // FAST PATH: Cycle if already open, or inject/arm Alt tracking immediately
    // before screenshot capture so a quick Alt release isn't missed.
    if (capturable) {
      armResult = await armOrCycleQuickSwitch(activeTab.id);
      if (armResult === "cycled") {
        return;
      }
    }

    // The command invocation grants activeTab for this tab, so refresh its
    // preview now — awaited and taken before the overlay is drawn so the
    // overlay isn't captured. Returns instantly when the cache is fresh.
    const [detectedAltShortcut] = await Promise.all([
      isQuickSwitchAltCommand(),
      capturable ? captureInvokedTab(activeTab) : Promise.resolve(),
    ]);
    const invokedViaAltShortcut = options.fromToolbarPopup
      ? false
      : detectedAltShortcut;

    if (typeof targetWindowId !== "number") {
      console.warn("[QUICK SWITCH] No current window ID found");
      return;
    }

    const { tabs: tabsData, groups: groupsData } = await buildQuickSwitchPayload(
      targetWindowId,
      screenshotCache,
    );

    // For protected or unscriptable pages, open popup window fallback that runs
    // the same quick-switch overlay behavior as injected pages.
    if (!capturable || armResult === "uninjectable") {
      log("[QUICK SWITCH] Opening popup window fallback");
      await openQuickSwitchPopup(
        tabsData,
        groupsData,
        activeTab.id,
        invokedViaAltShortcut,
      );
      return;
    }

    let delivered = false;
    try {
      delivered = await sendMessageWithRetry(activeTab.id, {
        action: "showQuickSwitch",
        tabs: tabsData,
        groups: groupsData,
        activeTabId: activeTab.id,
        invokedViaAltShortcut,
      });
    } catch (error) {
      console.error("[ERROR] Failed to send Quick Switch message:", error);
    }

    if (!delivered) {
      console.warn(
        "[INJECT] Content script unavailable. Falling back to popup window.",
      );
      await openQuickSwitchPopup(
        tabsData,
        groupsData,
        activeTab.id,
        invokedViaAltShortcut,
      );
      return;
    }

    log("[QUICK SWITCH] Quick switch overlay triggered");
  } catch (error) {
    console.error("[ERROR] Failed to show quick switch:", error);
  }
}

// ============================================================================
// MESSAGE LISTENER
// ============================================================================

if (
  typeof chrome !== "undefined" &&
  chrome.runtime &&
  chrome.runtime.onMessage
) {
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    handleMessage(
      request,
      sender,
      sendResponse,
      screenshotCache,
      handleShowTabFlow,
      () => handleQuickSwitch(undefined, { fromToolbarPopup: true }),
    );
    return true; // Keep channel open for async response
  });
}

// ============================================================================
// START INITIALIZATION
// ============================================================================

initialize().catch((error) => {
  console.error("[INIT] Failed to initialize:", error);
});
