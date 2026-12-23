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
import { isQuickSwitchAltCommand } from "../services/content-script";
import { getErrorMessage } from "../utils/chrome-errors";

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
  | "groupTabs"
  | "setTabsPinned"
  | "setTabsMuted"
  | "moveTabsToNewWindow"
  | "discardTabs"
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
  | { action: "groupTabs"; tabIds?: number[] }
  | { action: "setTabsPinned"; tabIds?: number[]; pinned?: boolean }
  | { action: "setTabsMuted"; tabIds?: number[]; muted?: boolean }
  | { action: "moveTabsToNewWindow"; tabIds?: number[] }
  | { action: "discardTabs"; tabIds?: number[] }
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
  "groupTabs",
  "setTabsPinned",
  "setTabsMuted",
  "moveTabsToNewWindow",
  "discardTabs",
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

      case "groupTabs": {
        const requestedIds = normalizeTabIds(parsedRequest.tabIds);
        if (requestedIds.length === 0 || !chrome.tabs.group) {
          sendResponse({
            success: false,
            error: "No valid tab IDs provided or API not supported",
          });
          return;
        }
        try {
          const tabs = (
            await Promise.all(
              requestedIds.map((id) => chrome.tabs.get(id).catch(() => null)),
            )
          ).filter(
            (tab): tab is chrome.tabs.Tab & { id: number } =>
              Boolean(tab && typeof tab.id === "number"),
          );
          if (tabs.length === 0) {
            sendResponse({ success: false, error: "Selected tabs no longer exist" });
            return;
          }

          const byWindow = new Map<number, number[]>();
          for (const tab of tabs) {
            const list = byWindow.get(tab.windowId);
            if (list) {
              list.push(tab.id);
            } else {
              byWindow.set(tab.windowId, [tab.id]);
            }
          }

          const groupIds: number[] = [];
          const grouped: Array<{ tabId: number; groupId: number }> = [];
          for (const [windowId, ids] of byWindow.entries()) {
            const groupId = await chrome.tabs.group({
              tabIds: ids.length === 1 ? ids[0] : (ids as [number, ...number[]]),
              createProperties: { windowId },
            });
            groupIds.push(groupId);
            for (const id of ids) {
              grouped.push({ tabId: id, groupId });
            }
          }

          sendResponse({
            success: true,
            groupId: groupIds[0],
            groupIds,
            grouped,
          });
        } catch (error: unknown) {
          console.error("[GROUPS] Failed to group tabs:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "setTabsPinned": {
        const requestedIds = normalizeTabIds(parsedRequest.tabIds);
        if (requestedIds.length === 0) {
          sendResponse({ success: false, error: "No valid tab IDs provided" });
          return;
        }
        const targetPinned = Boolean(parsedRequest.pinned);
        try {
          const updated = await Promise.all(
            requestedIds.map(async (tabId) => {
              try {
                const tab = await chrome.tabs.update(tabId, { pinned: targetPinned });
                return {
                  tabId,
                  success: true,
                  pinned: Boolean(tab?.pinned ?? targetPinned),
                  index: tab?.index,
                };
              } catch {
                return { tabId, success: false, pinned: targetPinned };
              }
            }),
          );
          sendResponse({
            success: updated.some((entry) => entry.success),
            updated,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to pin tabs:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "setTabsMuted": {
        const requestedIds = normalizeTabIds(parsedRequest.tabIds);
        if (requestedIds.length === 0) {
          sendResponse({ success: false, error: "No valid tab IDs provided" });
          return;
        }
        const targetMuted = Boolean(parsedRequest.muted);
        try {
          const updated = await Promise.all(
            requestedIds.map(async (tabId) => {
              try {
                const tab = await chrome.tabs.update(tabId, { muted: targetMuted });
                return {
                  tabId,
                  success: true,
                  muted: Boolean(tab?.mutedInfo?.muted ?? targetMuted),
                  audible: Boolean(tab?.audible),
                };
              } catch {
                return { tabId, success: false, muted: targetMuted, audible: false };
              }
            }),
          );
          sendResponse({
            success: updated.some((entry) => entry.success),
            updated,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to mute tabs:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "moveTabsToNewWindow": {
        const requestedIds = normalizeTabIds(parsedRequest.tabIds);
        if (requestedIds.length === 0) {
          sendResponse({ success: false, error: "No valid tab IDs provided" });
          return;
        }
        try {
          const existingIds: number[] = [];
          for (const id of requestedIds) {
            const tab = await chrome.tabs.get(id).catch(() => null);
            if (tab?.id) existingIds.push(tab.id);
          }
          if (existingIds.length === 0) {
            sendResponse({ success: false, error: "Selected tabs no longer exist" });
            return;
          }

          const [firstId, ...restIds] = existingIds;
          const newWindow = await chrome.windows.create({
            tabId: firstId,
            focused: true,
          });
          if (restIds.length > 0 && typeof newWindow?.id === "number") {
            await chrome.tabs.move(restIds, {
              windowId: newWindow.id,
              index: -1,
            });
          }

          sendResponse({
            success: true,
            windowId: newWindow?.id,
            movedTabIds: existingIds,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to move tabs to new window:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

      case "discardTabs": {
        const requestedIds = normalizeTabIds(parsedRequest.tabIds);
        if (requestedIds.length === 0 || !chrome.tabs.discard) {
          sendResponse({
            success: false,
            error: "No valid tab IDs provided or discard API not supported",
          });
          return;
        }
        try {
          const discardedTabIds: number[] = [];
          let skippedCount = 0;
          await Promise.all(
            requestedIds.map(async (tabId) => {
              const tab = await chrome.tabs.get(tabId).catch(() => null);
              if (!tab || tab.active || tab.discarded || tab.audible) {
                skippedCount++;
                return;
              }
              try {
                const discarded = await chrome.tabs.discard(tabId);
                if (discarded?.id) {
                  discardedTabIds.push(discarded.id);
                } else {
                  discardedTabIds.push(tabId);
                }
              } catch {
                skippedCount++;
              }
            }),
          );
          sendResponse({
            success: discardedTabIds.length > 0 || skippedCount > 0,
            discardedTabIds,
            skippedCount,
          });
        } catch (error: unknown) {
          console.error("[ERROR] Failed to discard tabs:", error);
          sendResponse({ success: false, error: getErrorMessage(error) });
        }
        break;
      }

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

          sendResponse({
            success: true,
            tabs: tabsData,
            groups: groupsData,
            currentWindowId,
            windows,
            activeTabId: findActiveTabIdForWindow(tabsData, currentWindowId),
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

          const {
            tabs: tabsData,
            groups: groupsData,
            currentWindowId,
            windows,
          } = await buildQuickSwitchPayload(targetWindowId, screenshotCache);
          const invokedViaAltShortcut = await isQuickSwitchAltCommand();

          sendResponse({
            success: true,
            tabs: tabsData,
            groups: groupsData,
            currentWindowId,
            windows,
            activeTabId: findActiveTabIdForWindow(tabsData, currentWindowId),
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

function normalizeTabIds(rawIds: unknown): number[] {
  if (!Array.isArray(rawIds)) return [];
  return Array.from(
    new Set(
      rawIds.filter(
        (id): id is number =>
          typeof id === "number" && Number.isInteger(id) && id > 0,
      ),
    ),
  );
}

function findActiveTabIdForWindow(
  tabs: ReadonlyArray<{ id?: number; windowId?: number; active?: boolean }>,
  windowId: number,
): number | null {
  const activeTab = tabs.find(
    (tab) =>
      tab.active && tab.windowId === windowId && typeof tab.id === "number",
  );
  return activeTab?.id ?? null;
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

