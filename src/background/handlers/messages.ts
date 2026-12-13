// ============================================================================
// MESSAGE HANDLERS
// Handles all message communication with content scripts
// ============================================================================

import { PERF_CONFIG } from "../config";
import { LRUCache } from "../cache/lru-cache";
import * as mediaTracker from "../services/media-tracker";
import * as mediaController from "../services/media-controller";
import * as launcherSearch from "../services/launcher-search";
import * as closedTabs from "../services/closed-tabs";
import * as screenshot from "../services/screenshot";
import {
  buildFlowPayload,
  buildQuickSwitchPayload,
} from "../services/tab-data";
import { shortcutUsesAlt } from "../../content/input/quick-switch-alt";

// Import content script via CRXJS special query to get output filename
import contentScriptPath from "../../content/index.ts?script";

const DEBUG_LOGGING = false;
const log = (...args: unknown[]) => {
  if (DEBUG_LOGGING) {
    console.log(...args);
  }
};

type MessageAction =
  | "FlowPopupCycleNext"
  | "QuickSwitchPopupCycleNext"
  | "reportMediaPresence"
  | "getRecentlyClosed"
  | "restoreSession"
  | "restoreClosedTab"
  | "switchToTab"
  | "closeTab"
  | "closeTabs"
  | "duplicateTab"
  | "togglePin"
  | "toggleMute"
  | "togglePlayPause"
  | "mediaControl"
  | "pauseAllMedia"
  | "muteAllMedia"
  | "searchWeb"
  | "searchBookmarks"
  | "openUrl"
  | "openTabFlow"
  | "openQuickSwitch"
  | "openOptionsPage"
  | "refreshTabList"
  | "captureTabScreenshot"
  | "getCacheStats"
  | "setQualityTier"
  | "updateCacheSettings"
  | "createGroup"
  | "getTabsForFlow"
  | "getTabsForQuickSwitch";

type IncomingMessage =
  | { action: "FlowPopupCycleNext" }
  | { action: "QuickSwitchPopupCycleNext" }
  | {
      action: "reportMediaPresence";
      hasMedia?: boolean;
      isPlaying?: boolean;
      canPrev?: boolean;
      canNext?: boolean;
      mediaTitle?: string;
    }
  | { action: "getRecentlyClosed"; maxResults?: number }
  | { action: "restoreSession"; sessionId?: string }
  | { action: "restoreClosedTab"; url?: string }
  | { action: "switchToTab"; tabId?: number }
  | { action: "closeTab"; tabId?: number }
  | { action: "closeTabs"; tabIds?: number[] }
  | { action: "duplicateTab"; tabId?: number }
  | { action: "togglePin"; tabId?: number }
  | { action: "toggleMute"; tabId?: number }
  | { action: "togglePlayPause"; tabId?: number }
  | {
      action: "mediaControl";
      tabId?: number;
      command?: mediaController.MediaCommand;
    }
  | { action: "pauseAllMedia"; tabIds?: number[] }
  | { action: "muteAllMedia"; tabIds?: number[]; muted?: boolean }
  | { action: "searchWeb"; query?: string }
  | { action: "searchBookmarks"; query?: string; limit?: number }
  | { action: "openUrl"; url?: string }
  | { action: "openTabFlow" }
  | { action: "openQuickSwitch" }
  | { action: "openOptionsPage" }
  | { action: "refreshTabList" }
  | { action: "captureTabScreenshot"; tabId?: number; forceQuality?: string }
  | { action: "getCacheStats" }
  | { action: "setQualityTier"; tier?: string }
  | { action: "updateCacheSettings"; maxTabs?: number; maxMB?: number }
  | { action: "createGroup"; tabId?: number }
  | { action: "getTabsForFlow"; windowId?: number }
  | { action: "getTabsForQuickSwitch" };

type MessageResponse = {
  success: boolean;
  error?: string;
  [key: string]: unknown;
};

const MESSAGE_ACTIONS: ReadonlySet<MessageAction> = new Set([
  "FlowPopupCycleNext",
  "QuickSwitchPopupCycleNext",
  "reportMediaPresence",
  "getRecentlyClosed",
  "restoreSession",
  "restoreClosedTab",
  "switchToTab",
  "closeTab",
  "closeTabs",
  "duplicateTab",
  "togglePin",
  "toggleMute",
  "togglePlayPause",
  "mediaControl",
  "pauseAllMedia",
  "muteAllMedia",
  "searchWeb",
  "searchBookmarks",
  "openUrl",
  "openTabFlow",
  "openQuickSwitch",
  "openOptionsPage",
  "refreshTabList",
  "captureTabScreenshot",
  "getCacheStats",
  "setQualityTier",
  "updateCacheSettings",
  "createGroup",
  "getTabsForFlow",
  "getTabsForQuickSwitch",
]);

function parseIncomingMessage(request: unknown): IncomingMessage | null {
  if (!request || typeof request !== "object") return null;
  const action = (request as { action?: unknown }).action;
  if (
    typeof action !== "string" ||
    !MESSAGE_ACTIONS.has(action as MessageAction)
  ) {
    return null;
  }
  return request as IncomingMessage;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function handleMessage(
  request: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: MessageResponse) => void,
  screenshotCache: LRUCache,
  showTabFlow: () => Promise<void>,
  showQuickSwitch?: () => Promise<void>,
): Promise<void> {
  try {
    const parsedRequest = parseIncomingMessage(request);
    if (!parsedRequest) {
      console.error("[ERROR] Invalid message received:", request);
      sendResponse({ success: false, error: "Invalid message format" });
      return;
    }

    switch (parsedRequest.action) {
      case "FlowPopupCycleNext":
        // Internal message used to control the standalone Flow popup.
        // The popup page listens for this; background can safely ack it too.
        sendResponse({ success: true });
        break;

      case "QuickSwitchPopupCycleNext":
        // Internal message used to control the standalone Quick Switch popup.
        // The popup page listens for this; background can safely ack it too.
        sendResponse({ success: true });
        break;

      case "reportMediaPresence":
        if (sender.tab && sender.tab.id) {
          mediaTracker.reportMediaState(
            sender.tab.id,
            {
              hasMedia: parsedRequest.hasMedia === true,
              isPlaying:
                typeof parsedRequest.isPlaying === "boolean"
                  ? parsedRequest.isPlaying
                  : undefined,
              canPrev:
                typeof parsedRequest.canPrev === "boolean"
                  ? parsedRequest.canPrev
                  : undefined,
              canNext:
                typeof parsedRequest.canNext === "boolean"
                  ? parsedRequest.canNext
                  : undefined,
              mediaTitle:
                typeof parsedRequest.mediaTitle === "string"
                  ? parsedRequest.mediaTitle
                  : undefined,
            },
            typeof sender.frameId === "number" ? sender.frameId : 0,
          );
        }
        sendResponse({ success: true });
        break;

      case "getRecentlyClosed":
        try {
          const uiMax = Math.min(
            100,
            typeof parsedRequest.maxResults === "number"
              ? parsedRequest.maxResults
              : 100
          );
          const items = await closedTabs.getRecentlyClosedItems(uiMax);
          sendResponse({ success: true, items });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to get recently closed:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "restoreSession":
        try {
          if (
            !parsedRequest.sessionId ||
            typeof parsedRequest.sessionId !== "string"
          ) {
            sendResponse({ success: false, error: "Invalid sessionId" });
            return;
          }
          const restored = await chrome.sessions.restore(parsedRequest.sessionId);
          sendResponse({ success: true, restored });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to restore session:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "restoreClosedTab": {
        const url =
          typeof parsedRequest.url === "string" ? parsedRequest.url.trim() : "";
        if (!closedTabs.isTrackableClosedUrl(url)) {
          sendResponse({ success: false, error: "Invalid URL" });
          return;
        }
        try {
          const tabId = await openUrlInTargetWindow(sender, url);
          await closedTabs.removeTrackedClosedTab(url);
          sendResponse({ success: true, tabId });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to restore closed tab:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "switchToTab":
        if (!parsedRequest.tabId || typeof parsedRequest.tabId !== "number") {
          sendResponse({ success: false, error: "Invalid tab ID" });
          return;
        }
        try {
          const targetTab = await chrome.tabs.update(parsedRequest.tabId, { active: true });
          // Also focus the window containing the target tab — critical for
          // quick switch popup fallback where the popup is a separate window.
          if (targetTab?.windowId) {
            await chrome.windows.update(targetTab.windowId, { focused: true });
          }
          sendResponse({ success: true });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to switch to tab:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "closeTab":
        if (!parsedRequest.tabId || typeof parsedRequest.tabId !== "number") {
          sendResponse({ success: false, error: "Invalid tab ID" });
          return;
        }
        try {
          const tab = await chrome.tabs.get(parsedRequest.tabId).catch(() => null);
          if (!tab) {
            console.warn("[WARNING] Tab no longer exists:", parsedRequest.tabId);
            sendResponse({ success: false, error: "Tab no longer exists" });
            return;
          }
          await chrome.tabs.remove(parsedRequest.tabId);
          sendResponse({ success: true });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to close tab:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "closeTabs": {
        const requestedIds = Array.isArray(parsedRequest.tabIds)
          ? Array.from(
              new Set(
                parsedRequest.tabIds.filter(
                  (id): id is number =>
                    typeof id === "number" && Number.isInteger(id) && id > 0,
                ),
              ),
            )
          : [];
        if (requestedIds.length === 0) {
          sendResponse({ success: false, error: "No valid tab IDs provided" });
          return;
        }
        try {
          const checks = await Promise.all(
            requestedIds.map(async (id) => ({
              id,
              exists: Boolean(await chrome.tabs.get(id).catch(() => null)),
            })),
          );
          const existingIds = checks
            .filter((entry) => entry.exists)
            .map((entry) => entry.id);
          const missingTabIds = checks
            .filter((entry) => !entry.exists)
            .map((entry) => entry.id);

          let closedTabIds: number[] = [];
          if (existingIds.length > 0) {
            try {
              await chrome.tabs.remove(existingIds);
              closedTabIds = existingIds;
            } catch {
              const individualResults = await Promise.allSettled(
                existingIds.map(async (id) => {
                  await chrome.tabs.remove(id);
                  return id;
                }),
              );
              closedTabIds = individualResults
                .filter(
                  (res): res is PromiseFulfilledResult<number> =>
                    res.status === "fulfilled",
                )
                .map((res) => res.value);
            }
          }

          sendResponse({
            success: closedTabIds.length > 0 || missingTabIds.length > 0,
            closedTabIds,
            missingTabIds,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to close tabs:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }


      case "duplicateTab":
        if (!parsedRequest.tabId || typeof parsedRequest.tabId !== "number") {
          sendResponse({ success: false, error: "Invalid tab ID" });
          return;
        }
        try {
          const tab = await chrome.tabs.get(parsedRequest.tabId).catch(() => null);
          if (!tab) {
            console.warn("[WARNING] Tab no longer exists:", parsedRequest.tabId);
            sendResponse({ success: false, error: "Tab no longer exists" });
            return;
          }

          let duplicatedTab: chrome.tabs.Tab | undefined;

          try {
            // First try chrome.tabs.create with active: false so the user
            // stays on the current tab without any flicker. This works for
            // regular http/https pages.
            duplicatedTab = await chrome.tabs.create({
              windowId: tab.windowId,
              url: tab.url,
              active: false,
              index: tab.index + 1,
              openerTabId: tab.id,
              pinned: tab.pinned,
            });
          } catch {
            // chrome.tabs.create fails on protected URLs (chrome://,
            // chrome-extension://, edge://, etc.). Fall back to
            // chrome.tabs.duplicate which works on all pages.
            duplicatedTab = await chrome.tabs.duplicate(parsedRequest.tabId);

            // duplicate() activates the new tab by default, so switch back
            // to the original tab to keep the user in place.
            if (duplicatedTab?.id) {
              await chrome.tabs.update(parsedRequest.tabId, { active: true });
            }
          }

          // Copy original tab's cached screenshot to the duplicated tab
          if (duplicatedTab?.id && tab.id) {
            const cachedScreenshot = screenshotCache.get(tab.id);
            if (cachedScreenshot) {
              screenshotCache.set(duplicatedTab.id, cachedScreenshot.data);
            }
          }

          sendResponse({ success: true, duplicatedTabId: duplicatedTab?.id });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to duplicate tab:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "togglePin":
        if (!parsedRequest.tabId || typeof parsedRequest.tabId !== "number") {
          sendResponse({ success: false, error: "Invalid tab ID" });
          return;
        }
        try {
          const tab = await chrome.tabs.get(parsedRequest.tabId);
          const nextPinned = !Boolean(tab.pinned);
          const updatedTab = await chrome.tabs.update(parsedRequest.tabId, {
            pinned: nextPinned,
          });
          sendResponse({
            success: true,
            pinned: Boolean(updatedTab?.pinned ?? nextPinned),
            index: updatedTab?.index,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to toggle pin:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "toggleMute":
        if (!parsedRequest.tabId || typeof parsedRequest.tabId !== "number") {
          sendResponse({ success: false, error: "Invalid tab ID" });
          return;
        }
        try {
          const tab = await chrome.tabs.get(parsedRequest.tabId);
          const newMutedStatus = !(tab.mutedInfo?.muted ?? false);
          const updatedTab = await chrome.tabs.update(parsedRequest.tabId, {
            muted: newMutedStatus,
          });
          sendResponse({
            success: true,
            muted: updatedTab?.mutedInfo?.muted ?? newMutedStatus,
            audible: Boolean(updatedTab?.audible),
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to toggle mute:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "togglePlayPause":
        if (!parsedRequest.tabId || typeof parsedRequest.tabId !== "number") {
          sendResponse({ success: false, error: "Invalid tab ID" });
          return;
        }
        try {
          const response = await mediaController.executeTabMediaCommand(
            parsedRequest.tabId,
            "togglePlayPause",
          );
          sendResponse(response as unknown as MessageResponse);
        } catch (error: unknown) {
          console.error("[ERROR] Failed to toggle play/pause:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "mediaControl": {
        if (!parsedRequest.tabId || typeof parsedRequest.tabId !== "number") {
          sendResponse({ success: false, error: "Invalid tab ID" });
          return;
        }
        const command = parsedRequest.command;
        if (
          command !== "togglePlayPause" &&
          command !== "play" &&
          command !== "pause" &&
          command !== "next" &&
          command !== "previous"
        ) {
          sendResponse({ success: false, error: "Invalid media command" });
          return;
        }
        try {
          const response = await mediaController.executeTabMediaCommand(
            parsedRequest.tabId,
            command,
          );
          sendResponse(response as unknown as MessageResponse);
        } catch (error: unknown) {
          console.error("[ERROR] Failed to run media command:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "pauseAllMedia": {
        try {
          const requestedIds = Array.isArray(parsedRequest.tabIds)
            ? parsedRequest.tabIds.filter(
                (id): id is number => typeof id === "number",
              )
            : [];
          const results = await Promise.all(
            requestedIds.map(async (tabId) => {
              const res = await mediaController.executeTabMediaCommand(
                tabId,
                "pause",
              );
              return { tabId, ...res };
            }),
          );
          sendResponse({ success: true, results });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to pause all media:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "muteAllMedia": {
        try {
          const requestedIds = Array.isArray(parsedRequest.tabIds)
            ? parsedRequest.tabIds.filter(
                (id): id is number => typeof id === "number",
              )
            : [];
          const targetMuted = parsedRequest.muted !== false;
          const updated = await Promise.all(
            requestedIds.map(async (tabId) => {
              try {
                const updatedTab = await chrome.tabs.update(tabId, {
                  muted: targetMuted,
                });
                return {
                  tabId,
                  success: true,
                  muted: updatedTab?.mutedInfo?.muted ?? targetMuted,
                  audible: Boolean(updatedTab?.audible),
                };
              } catch {
                return {
                  tabId,
                  success: false,
                  muted: targetMuted,
                  audible: false,
                };
              }
            }),
          );
          sendResponse({ success: true, updated });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to mute/unmute all tabs:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "searchWeb": {
        const query =
          typeof parsedRequest.query === "string"
            ? parsedRequest.query.trim()
            : "";
        if (!query) {
          sendResponse({ success: false, error: "Empty search query" });
          return;
        }
        try {
          const tabId = await openUrlInTargetWindow(
            sender,
            `https://www.google.com/search?q=${encodeURIComponent(query)}`,
          );
          sendResponse({ success: true, tabId });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to open web search:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "searchBookmarks": {
        const query =
          typeof parsedRequest.query === "string" ? parsedRequest.query : "";
        const limit =
          typeof parsedRequest.limit === "number" ? parsedRequest.limit : 30;
        try {
          const result = await launcherSearch.searchBookmarks(query, limit);
          sendResponse({ success: true, ...result });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to search bookmarks:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "openUrl": {
        const url =
          typeof parsedRequest.url === "string" ? parsedRequest.url.trim() : "";
        if (!launcherSearch.isNavigableBookmarkUrl(url)) {
          sendResponse({ success: false, error: "Invalid URL" });
          return;
        }
        try {
          const tabId = await openUrlInTargetWindow(sender, url);
          sendResponse({ success: true, tabId });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to open URL:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "openTabFlow":
        try {
          await showTabFlow();
          sendResponse({ success: true });
        } catch (error: unknown) {
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "openQuickSwitch":
        try {
          if (showQuickSwitch) {
            await showQuickSwitch();
          }
          sendResponse({ success: true });
        } catch (error: unknown) {
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "openOptionsPage":
        try {
          await chrome.runtime.openOptionsPage();
          sendResponse({ success: true });
        } catch (error: unknown) {
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "refreshTabList":
        try {
          await showTabFlow();
          sendResponse({ success: true });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to refresh tab list:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "captureTabScreenshot":
        if (!parsedRequest.tabId || typeof parsedRequest.tabId !== "number") {
          sendResponse({ success: false, error: "Invalid tab ID" });
          return;
        }
        try {
          const forceQuality =
            typeof parsedRequest.forceQuality === "string"
              ? parsedRequest.forceQuality
              : null;
          const capturedScreenshot = await screenshot.captureTabScreenshot(
            parsedRequest.tabId,
            screenshotCache,
            forceQuality
          );
          sendResponse({
            success: !!capturedScreenshot,
            screenshot: capturedScreenshot,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to capture screenshot:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "getCacheStats":
        try {
          const stats = screenshotCache.getStats();
          sendResponse({ success: true, stats });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to get cache stats:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "setQualityTier":
        try {
          const tier = parsedRequest.tier || PERF_CONFIG.DEFAULT_QUALITY_TIER;
          if (screenshot.setCurrentQualityTier(tier)) {
            chrome.storage.local.set({ qualityTier: tier });
            // Force fresh captures at the new tier instead of serving stale cache.
            screenshotCache.clear();
            log(`[SETTINGS] Quality tier changed to: ${tier}`);
            sendResponse({ success: true, tier });
          } else {
            sendResponse({ success: false, error: "Invalid quality tier" });
          }
        } catch (error: unknown) {
          console.error("[ERROR] Failed to set quality tier:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "updateCacheSettings":
        try {
          const rawTabs = parsedRequest.maxTabs;
          const rawMB = parsedRequest.maxMB;
          if (typeof rawTabs !== "number" || typeof rawMB !== "number") {
            sendResponse({ success: false, error: "Invalid cache settings" });
            return;
          }

          const maxTabs = Math.min(300, Math.max(20, Math.floor(rawTabs)));
          const maxMB = Math.min(200, Math.max(10, Math.floor(rawMB)));

          screenshotCache.resize(maxTabs, maxMB * 1024 * 1024);
          chrome.storage.local.set({ cacheMaxTabs: maxTabs, cacheMaxMB: maxMB });
          sendResponse({ success: true, maxTabs, maxMB });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to update cache settings:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "createGroup":
        try {
          if (parsedRequest.tabId && chrome.tabs.group) {
            const targetTab = await chrome.tabs
              .get(parsedRequest.tabId)
              .catch(() => null);
            const groupId = await chrome.tabs.group({
              tabIds: parsedRequest.tabId,
              createProperties:
                typeof targetTab?.windowId === "number"
                  ? { windowId: targetTab.windowId }
                  : undefined,
            });
            sendResponse({ success: true, groupId });
          } else {
            sendResponse({
              success: false,
              error: "Missing tabId or API not supported",
            });
          }
        } catch (error: unknown) {
          console.error("[GROUPS] Failed to create group:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "getTabsForFlow":
        // Used by the popup window fallback and duplicateTab refresh
        try {
          let targetWindowId: number | null = null;
          if (typeof parsedRequest.windowId === "number") {
            const preferred = await chrome.windows
              .get(parsedRequest.windowId)
              .catch(() => null);
            if (preferred?.type === "normal") {
              targetWindowId = parsedRequest.windowId;
            }
          }
          if (targetWindowId === null) {
            targetWindowId = await resolveTargetNormalWindowId(sender);
          }
          if (targetWindowId === null) {
            sendResponse({
              success: false,
              error: "No normal browser window available",
            });
            return;
          }

          const {
            tabs: tabsData,
            groups: groupsData,
            currentWindowId,
            windows,
          } = await buildFlowPayload(targetWindowId, screenshotCache);
          const activeTab = tabsData.find(
            (tab) =>
              tab.active &&
              tab.windowId === currentWindowId &&
              typeof tab.id === "number",
          );

          sendResponse({
            success: true,
            tabs: tabsData,
            groups: groupsData,
            currentWindowId,
            windows,
            activeTabId: activeTab?.id ?? null,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to get tabs for Flow:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      case "getTabsForQuickSwitch":
        // Used by the Quick Switch popup window to request tab data directly
        try {
          const targetWindowId = await resolveTargetNormalWindowId(sender);
          if (targetWindowId === null) {
            sendResponse({
              success: false,
              error: "No normal browser window available",
            });
            return;
          }

          const { tabs: tabsData, groups: groupsData } = await buildQuickSwitchPayload(
            targetWindowId,
            screenshotCache,
          );
          const invokedViaAltShortcut = await isQuickSwitchAltCommand();

          sendResponse({
            success: true,
            tabs: tabsData,
            groups: groupsData,
            invokedViaAltShortcut,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to get tabs for Quick Switch:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;

      default:
        console.warn("[WARNING] Unknown action received.");
        sendResponse({ success: false, error: "Unknown action" });
    }
  } catch (error: unknown) {
    console.error(`[ERROR] Message handler failed:`, error);
    sendResponse({ success: false, error: getErrorMessage(error) });
  }
}

async function openUrlInTargetWindow(
  sender: chrome.runtime.MessageSender,
  url: string,
): Promise<number | undefined> {
  const targetWindowId = await resolveTargetNormalWindowId(sender);
  const created = await chrome.tabs.create({
    url,
    active: true,
    ...(targetWindowId !== null ? { windowId: targetWindowId } : {}),
  });
  if (created.windowId) {
    await chrome.windows
      .update(created.windowId, { focused: true })
      .catch(() => {});
  }
  return created.id;
}

async function resolveTargetNormalWindowId(
  sender: chrome.runtime.MessageSender
): Promise<number | null> {
  const senderWindowId = sender.tab?.windowId;
  if (typeof senderWindowId === "number") {
    const senderWindow = await chrome.windows.get(senderWindowId).catch(() => null);
    if (senderWindow?.type === "normal") {
      return senderWindowId;
    }
  }

  const lastFocusedNormal = await chrome.windows
    .getLastFocused({
      populate: false,
      windowTypes: ["normal"],
    })
    .catch(() => null);
  if (typeof lastFocusedNormal?.id === "number") {
    return lastFocusedNormal.id;
  }

  const normalWindows = await chrome.windows.getAll({
    populate: false,
    windowTypes: ["normal"],
  });
  if (normalWindows.length === 0) return null;

  const focusedNormal = normalWindows.find((window) => window.focused);
  if (typeof focusedNormal?.id === "number") {
    return focusedNormal.id;
  }

  const fallbackWindow = normalWindows.find(
    (window): window is chrome.windows.Window & { id: number } =>
      typeof window.id === "number"
  );
  return fallbackWindow?.id ?? null;
}

function isMissingConnectionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("Could not establish connection");
}

function isProtectedInjectionError(message: string): boolean {
  return (
    message.includes("cannot be scripted") ||
    message.includes("Cannot access a chrome://") ||
    message.includes("Cannot access a chrome-extension://") ||
    (message.includes("Cannot access") && message.includes("URL"))
  );
}

function isMissingHostPermissionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("Extension manifest must request permission") ||
    message.includes("Cannot access contents of the page") ||
    message.includes("permission")
  );
}

async function tryInjectContentScript(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [contentScriptPath],
    });
    return true;
  } catch (injectErr: unknown) {
    const msg = getErrorMessage(injectErr);
    if (isProtectedInjectionError(msg)) {
      console.warn(
        "[INJECT] Cannot inject on this page (protected URL). Try on a regular webpage."
      );
      return false;
    }

    if (isMissingHostPermissionError(injectErr)) {
      // `activeTab` only covers the tab the switcher was invoked from, so any
      // other tab needs the optional host permission. It cannot be requested
      // from here — chrome.permissions.request needs a user gesture, which a
      // service worker does not have — so the opt-in lives in the options page.
      console.warn(
        "[INJECT] No host access for this tab. Enable full site access in Tab Flow's options to reach tabs you haven't opened the switcher from."
      );
      return false;
    }

    throw injectErr;
  }
}

// executeScript resolves once the file has evaluated, but the content script's
// onMessage listener can register a tick or two later, and on a busy page that
// gap stretches. A single fixed delay was losing that race and dropping the
// user into the popup-window fallback, so poll briefly instead.
const INJECTION_HANDSHAKE_ATTEMPTS = 6;
const INJECTION_HANDSHAKE_INTERVAL_MS = 25;

async function sendMessageAfterInjection<T>(
  tabId: number,
  message: Record<string, unknown>,
): Promise<T | null> {
  for (let attempt = 0; attempt < INJECTION_HANDSHAKE_ATTEMPTS; attempt++) {
    await new Promise((resolve) =>
      setTimeout(resolve, INJECTION_HANDSHAKE_INTERVAL_MS),
    );

    try {
      return (await chrome.tabs.sendMessage(tabId, message)) as T;
    } catch (err: unknown) {
      // Anything other than "not listening yet" will not fix itself by waiting.
      if (!isMissingConnectionError(err)) return null;
    }
  }

  console.warn("[INJECT] Content script did not respond after injection.");
  return null;
}

async function sendMessageWithRetryResponse<T>(
  tabId: number,
  message: Record<string, unknown>,
  retries = 1,
): Promise<T | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  } catch (err: unknown) {
    if (retries > 0 && isMissingConnectionError(err)) {
      try {
        const injected = await tryInjectContentScript(tabId);
        if (!injected) {
          return null;
        }

        return await sendMessageAfterInjection<T>(tabId, message);
      } catch {
        return null;
      }
    }
    throw err;
  }
}

export async function isQuickSwitchAltCommand(): Promise<boolean> {
  try {
    if (typeof chrome === "undefined" || !chrome.commands?.getAll) {
      return true;
    }
    const commands = await chrome.commands.getAll();
    const quickSwitchCmd = commands.find((cmd) => cmd.name === "quick-switch");
    return shortcutUsesAlt(quickSwitchCmd?.shortcut);
  } catch {
    return true;
  }
}

export type QuickSwitchArmResult =
  | "cycled"
  | "armed"
  | "uninjectable"
  | "unknown";

export async function armOrCycleQuickSwitch(
  tabId: number,
): Promise<QuickSwitchArmResult> {
  try {
    const response = await new Promise<
      { advanced?: boolean } | "timeout" | null
    >((resolve, reject) => {
      const timer = setTimeout(() => resolve("timeout"), 80);
      chrome.tabs
        .sendMessage(tabId, { action: "quickSwitchCycleIfOpen" })
        .then((res) => {
          clearTimeout(timer);
          resolve(res as { advanced?: boolean } | null);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });

    if (response === "timeout") {
      return "unknown";
    }
    if (response?.advanced) {
      return "cycled";
    }
    return "armed";
  } catch (err: unknown) {
    if (isMissingConnectionError(err)) {
      try {
        const injected = await tryInjectContentScript(tabId);
        return injected ? "armed" : "uninjectable";
      } catch {
        return "uninjectable";
      }
    }
    return "unknown";
  }
}

// Send message with automatic script injection
export async function sendMessageWithRetry(
  tabId: number,
  message: Record<string, unknown>,
  retries = 1
): Promise<boolean> {
  const response = await sendMessageWithRetryResponse(
    tabId,
    message,
    retries,
  );
  return response !== null;
}

