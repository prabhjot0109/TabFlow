import { LRUCache } from "../cache/lru-cache";
import { perfMetrics } from "../utils/performance";
import * as mediaTracker from "./media-tracker";
import * as tabTracker from "./tab-tracker";
import * as screenshot from "./screenshot";
import type { Group, Tab, WindowInfo } from "../../shared/types";

const RECENT_PREVIEW_LIMIT = 30;
const CROSS_WINDOW_PREVIEW_LIMIT = 15;

type BuildTabsOptions = {
  includeScreenshots?: boolean;
  recordCacheMetrics?: boolean;
};

type TabWithId = chrome.tabs.Tab & { id: number };

function toSharedTab(
  tab: TabWithId,
  screenshotData: string | null,
  fallbackMetadata?: { title: string; favIconUrl?: string },
  windowLabel?: string,
): Tab {
  const summary = mediaTracker.getTabMediaSummary(tab.id);
  const isPlaying = summary.isPlaying || Boolean(tab.audible);
  const isMuted = Boolean(tab.mutedInfo?.muted);

  return {
    id: tab.id,
    windowId: tab.windowId,
    windowLabel,
    title: tab.title && tab.title !== "Untitled" ? tab.title : (fallbackMetadata?.title || "Untitled"),
    url: tab.url || tab.pendingUrl || "",
    favIconUrl: tab.favIconUrl ? tab.favIconUrl : fallbackMetadata?.favIconUrl,
    screenshot: screenshotData,
    pinned: tab.pinned,
    index: tab.index,
    lastAccessed: typeof tab.lastAccessed === "number" ? tab.lastAccessed : undefined,
    active: tab.active,
    audible: tab.audible,
    isPlaying,
    canPrev: summary.canPrev,
    canNext: summary.canNext,
    mediaTitle: summary.mediaTitle,
    mutedInfo: tab.mutedInfo,
    groupId: tab.groupId,
    hasMedia: summary.hasMedia || isPlaying || isMuted,
  };
}

function buildUrlMetadataMap(
  tabs: TabWithId[],
): Map<string, { title: string; favIconUrl?: string }> {
  const urlMetadataMap = new Map<string, { title: string; favIconUrl?: string }>();
  for (const tab of tabs) {
    if (tab.title && tab.title !== "Untitled" && tab.url) {
      urlMetadataMap.set(tab.url, { title: tab.title, favIconUrl: tab.favIconUrl });
    }
  }
  return urlMetadataMap;
}

function buildWindowInfos(
  normalWindows: chrome.windows.Window[],
  currentWindowId: number,
  tabs: TabWithId[],
): WindowInfo[] {
  const tabCounts = new Map<number, number>();
  for (const tab of tabs) {
    if (typeof tab.windowId === "number") {
      tabCounts.set(tab.windowId, (tabCounts.get(tab.windowId) || 0) + 1);
    }
  }

  const others = normalWindows
    .filter(
      (win): win is chrome.windows.Window & { id: number } =>
        typeof win.id === "number" &&
        win.id !== currentWindowId &&
        (tabCounts.get(win.id) || 0) > 0,
    )
    .sort((a, b) => a.id - b.id);

  const currentWindow = normalWindows.find((win) => win.id === currentWindowId);
  const ordered: Array<{ id: number; incognito: boolean; isCurrent: boolean }> = [
    {
      id: currentWindowId,
      incognito: Boolean(currentWindow?.incognito),
      isCurrent: true,
    },
    ...others.map((win) => ({
      id: win.id,
      incognito: Boolean(win.incognito),
      isCurrent: false,
    })),
  ];

  return ordered.map((win, index) => {
    const number = index + 1;
    const shortLabel = `Win ${number}`;
    const label = win.isCurrent
      ? "Current Window"
      : win.incognito
        ? `Window ${number} (Private)`
        : `Window ${number}`;
    return {
      id: win.id,
      label,
      shortLabel,
      isCurrent: win.isCurrent,
      incognito: win.incognito,
      tabCount: tabCounts.get(win.id) || 0,
    };
  });
}

type MapTabsOptions = {
  includeScreenshots?: boolean;
  recordCacheMetrics?: boolean;
  currentWindowId?: number;
  windowLabelMap?: Map<number, string>;
};

function mapTabsWithPreviews(
  sortedTabs: TabWithId[],
  screenshotCache: LRUCache,
  options: MapTabsOptions = {},
): Tab[] {
  const {
    includeScreenshots = false,
    recordCacheMetrics = false,
    currentWindowId,
    windowLabelMap,
  } = options;
  const urlMetadataMap = buildUrlMetadataMap(sortedTabs);

  let currentPreviewCount = 0;
  let crossWindowPreviewCount = 0;

  return sortedTabs.map((tab) => {
    const isCurrentWindow =
      currentWindowId === undefined || tab.windowId === currentWindowId;
    let screenshotData: string | null = null;
    const withinLimit = isCurrentWindow
      ? currentPreviewCount < RECENT_PREVIEW_LIMIT
      : crossWindowPreviewCount < CROSS_WINDOW_PREVIEW_LIMIT;

    if (includeScreenshots && withinLimit && screenshot.isTabCapturable(tab)) {
      if (isCurrentWindow) {
        currentPreviewCount++;
      } else {
        crossWindowPreviewCount++;
      }

      // Show any preview we hold, however old. Age only governs whether a
      // re-capture is worth taking (see captureTabScreenshot) — a stale
      // thumbnail still identifies the tab, a blank card does not.
      const cached = screenshotCache.get(tab.id);
      if (cached) {
        screenshotData = cached.data;
        if (recordCacheMetrics && isCurrentWindow) perfMetrics.cacheHits++;
      } else if (recordCacheMetrics && isCurrentWindow) {
        perfMetrics.cacheMisses++;
      }
    }

    const actualUrl = tab.url || tab.pendingUrl;
    const fallbackMetadata = actualUrl ? urlMetadataMap.get(actualUrl) : undefined;
    return toSharedTab(
      tab,
      screenshotData,
      fallbackMetadata,
      typeof tab.windowId === "number" ? windowLabelMap?.get(tab.windowId) : undefined,
    );
  });
}

async function getSortedWindowTabs(windowId: number): Promise<TabWithId[]> {
  const tabs = await chrome.tabs.query({ windowId });
  const tabsWithIds = tabs.filter(
    (tab): tab is TabWithId => typeof tab.id === "number",
  );

  return tabTracker.sortTabsByRecent(tabsWithIds);
}

export async function buildTabsForWindow(
  windowId: number,
  screenshotCache: LRUCache,
  options: BuildTabsOptions = {},
): Promise<Tab[]> {
  const sortedTabs = await getSortedWindowTabs(windowId);
  return mapTabsWithPreviews(sortedTabs, screenshotCache, options);
}

export async function buildGroupsForWindow(windowId?: number): Promise<Group[]> {
  if (!chrome.tabGroups) {
    return [];
  }

  try {
    const query = typeof windowId === "number" ? { windowId } : {};
    const groups = await chrome.tabGroups.query(query);
    return groups.map((group) => ({
      id: group.id,
      title: group.title,
      color: group.color,
      windowId: group.windowId,
    }));
  } catch (error) {
    console.debug("[GROUPS] Failed to fetch groups:", error);
    return [];
  }
}

export async function buildFlowPayload(
  windowId: number,
  screenshotCache: LRUCache,
  options: Pick<BuildTabsOptions, "recordCacheMetrics"> = {},
): Promise<{
  tabs: Tab[];
  groups: Group[];
  currentWindowId: number;
  windows: WindowInfo[];
}> {
  const [normalWindows, queriedTabs, groups] = await Promise.all([
    chrome.windows
      .getAll({ populate: false, windowTypes: ["normal"] })
      .catch(() => [] as chrome.windows.Window[]),
    chrome.tabs.query({ windowType: "normal" }),
    buildGroupsForWindow(),
  ]);

  const normalWindowIds = new Set<number>(
    normalWindows
      .map((win) => win.id)
      .filter((id): id is number => typeof id === "number"),
  );
  normalWindowIds.add(windowId);

  const tabsWithIds = queriedTabs.filter(
    (tab): tab is TabWithId =>
      typeof tab.id === "number" &&
      typeof tab.windowId === "number" &&
      normalWindowIds.has(tab.windowId),
  );

  const sortedTabs = tabTracker.sortTabsByRecent(tabsWithIds);
  const windows = buildWindowInfos(normalWindows, windowId, sortedTabs);
  const windowLabelMap = new Map<number, string>(
    windows.map((win) => [win.id, win.shortLabel]),
  );

  const tabs = mapTabsWithPreviews(sortedTabs, screenshotCache, {
    includeScreenshots: true,
    recordCacheMetrics: options.recordCacheMetrics,
    currentWindowId: windowId,
    windowLabelMap,
  });

  return { tabs, groups, currentWindowId: windowId, windows };
}

export async function buildQuickSwitchPayload(
  windowId: number,
  screenshotCache: LRUCache,
): Promise<{ tabs: Tab[]; groups: Group[] }> {
  const [tabs, groups] = await Promise.all([
    buildTabsForWindow(windowId, screenshotCache, {
      includeScreenshots: true,
    }),
    buildGroupsForWindow(windowId),
  ]);
  return { tabs, groups };
}
