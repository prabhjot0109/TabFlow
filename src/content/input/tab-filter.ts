import type { Group, Tab, WindowInfo } from "../../shared/types.ts";

export type WindowScope = "all" | number;

export function isTabMediaCandidate(tab: Tab): boolean {
  return Boolean(
    tab.hasMedia ||
      tab.isPlaying ||
      tab.audible ||
      tab.mutedInfo?.muted ||
      tab.canPrev ||
      tab.canNext,
  );
}

export function isCrossWindowTab(
  tab: Pick<Tab, "windowId">,
  currentWindowId: number | null | undefined,
): boolean {
  return (
    typeof tab.windowId === "number" &&
    typeof currentWindowId === "number" &&
    tab.windowId !== currentWindowId
  );
}

export function isCurrentActiveTab(
  tab: Pick<Tab, "id" | "active">,
  activeTabId: number | null | undefined,
): boolean {
  if (typeof activeTabId === "number") {
    return tab.id === activeTabId;
  }
  return Boolean(tab.active);
}

export function getScopedTabs(allTabs: Tab[], windowScope: WindowScope): Tab[] {
  if (windowScope === "all") {
    return allTabs;
  }
  return allTabs.filter((tab) => tab.windowId === windowScope);
}

export function sortTabsPinnedFirst<
  T extends { pinned?: boolean; lastAccessed?: number; index?: number },
>(tabs: T[]): T[] {
  return [...tabs].sort((a, b) => {
    const aPinned = a.pinned ? 1 : 0;
    const bPinned = b.pinned ? 1 : 0;
    if (aPinned !== bPinned) {
      return bPinned - aPinned;
    }

    if (aPinned === 1) {
      // Pinned tabs stay anchored at the front in stable tab-strip order.
      const aIndex =
        typeof a.index === "number" ? a.index : Number.MAX_SAFE_INTEGER;
      const bIndex =
        typeof b.index === "number" ? b.index : Number.MAX_SAFE_INTEGER;
      if (aIndex !== bIndex) {
        return aIndex - bIndex;
      }
    }

    const aLast = a.lastAccessed ?? 0;
    const bLast = b.lastAccessed ?? 0;
    if (aLast !== bLast) {
      return bLast - aLast;
    }

    return (b.index ?? 0) - (a.index ?? 0);
  });
}

export function getInitialSelectedIndex(
  tabs: ReadonlyArray<{ id?: number }>,
  activeTabId: number | null | undefined,
): number {
  if (tabs.length <= 1 || typeof activeTabId !== "number") {
    return 0;
  }
  const activeIndex = tabs.findIndex((tab) => tab.id === activeTabId);
  return activeIndex === 0 ? 1 : 0;
}

export function cycleWindowScope(
  windows: WindowInfo[],
  currentScope: WindowScope,
): WindowScope {
  if (windows.length <= 1) return "all";
  const order: WindowScope[] = ["all", ...windows.map((win) => win.id)];
  const currentIndex = order.indexOf(currentScope);
  if (currentIndex === -1) return "all";
  return order[(currentIndex + 1) % order.length];
}

export function shouldShowWindowToggle(options: {
  windows: WindowInfo[];
  viewMode: "active" | "recent";
  historyActive: boolean;
  webSearchActive: boolean;
}): boolean {
  return (
    options.windows.length > 1 &&
    options.viewMode === "active" &&
    !options.historyActive &&
    !options.webSearchActive
  );
}

export function fuzzyMatch(text: string | null | undefined, query: string) {
  if (!text) return { match: false, score: 0 };

  const t = String(text).toLowerCase();
  const q = String(query ?? "").toLowerCase();

  if (q.length === 0) return { match: true, score: 1 };
  if (t === q) return { match: true, score: 100 };

  if (t.startsWith(q)) {
    return { match: true, score: 80 + (q.length / t.length) * 10 };
  }
  if (t.includes(q)) {
    return { match: true, score: 50 + (q.length / t.length) * 10 };
  }

  let tIdx = 0;
  let qIdx = 0;
  let score = 0;
  let consecutive = 0;
  let firstMatchIdx = -1;

  while (tIdx < t.length && qIdx < q.length) {
    if (t[tIdx] === q[qIdx]) {
      if (firstMatchIdx === -1) firstMatchIdx = tIdx;

      let charScore = 1;
      if (consecutive > 0) {
        charScore += 2 + consecutive;
      }

      if (
        tIdx === 0 ||
        t[tIdx - 1] === " " ||
        t[tIdx - 1] === "." ||
        t[tIdx - 1] === "/" ||
        t[tIdx - 1] === "-"
      ) {
        charScore += 3;
      }

      score += charScore;
      consecutive++;
      qIdx++;
    } else {
      consecutive = 0;
    }
    tIdx++;
  }

  if (qIdx < q.length) return { match: false, score: 0 };

  score -= (t.length - q.length) * 0.1;
  if (firstMatchIdx > 0) score -= firstMatchIdx * 0.5;

  return { match: true, score: Math.max(1, score) };
}

export function matchTabFields(
  fields: Array<{ text: string | null | undefined; weight?: number }>,
  query: string,
): { match: boolean; score: number } {
  const trimmed = String(query ?? "").trim();
  if (!trimmed) return { match: true, score: 1 };

  const terms = trimmed.split(/\s+/).filter(Boolean);
  if (terms.length <= 1) {
    let bestScore = 0;
    let matched = false;
    for (const field of fields) {
      const res = fuzzyMatch(field.text, trimmed);
      if (!res.match) continue;
      const weighted = res.score + (field.weight ?? 0);
      if (!matched || weighted > bestScore) {
        bestScore = weighted;
        matched = true;
      }
    }
    return matched ? { match: true, score: Math.max(1, bestScore) } : { match: false, score: 0 };
  }

  let totalScore = 0;
  for (const term of terms) {
    let termBest = 0;
    let termMatched = false;
    for (const field of fields) {
      const res = fuzzyMatch(field.text, term);
      if (!res.match) continue;
      const weighted = res.score + (field.weight ?? 0);
      if (!termMatched || weighted > termBest) {
        termBest = weighted;
        termMatched = true;
      }
    }
    if (!termMatched) {
      return { match: false, score: 0 };
    }
    totalScore += termBest;
  }

  let fullPhraseBonus = 0;
  for (const field of fields) {
    if (fuzzyMatch(field.text, trimmed).match) {
      fullPhraseBonus = 15;
      break;
    }
  }

  return {
    match: true,
    score: Math.max(1, totalScore / terms.length + fullPhraseBonus),
  };
}

export interface DuplicateSummary {
  duplicateCount: number;
  duplicateGroupCount: number;
  duplicateTabIds: number[];
  duplicateGroupTabIds: Set<number>;
  duplicateUrlSet: Set<string>;
}

function getTabRecencyRank(
  tab: Tab,
  originalIndex: number,
  activeTabId?: number | null,
): {
  isActiveTab: number;
  isWindowActive: number;
  isPinned: number;
  lastAccessed: number;
  indexOrder: number;
} {
  return {
    isActiveTab: typeof activeTabId === "number" && tab.id === activeTabId ? 1 : 0,
    isWindowActive: tab.active ? 1 : 0,
    isPinned: tab.pinned ? 1 : 0,
    lastAccessed: typeof tab.lastAccessed === "number" ? tab.lastAccessed : -1,
    // Lower index in a sortTabsByRecent array means more recent.
    indexOrder: -originalIndex,
  };
}

function compareTabsByKeepPriority(
  a: { tab: Tab; originalIndex: number },
  b: { tab: Tab; originalIndex: number },
  activeTabId?: number | null,
): number {
  const rankA = getTabRecencyRank(a.tab, a.originalIndex, activeTabId);
  const rankB = getTabRecencyRank(b.tab, b.originalIndex, activeTabId);

  // Never close the tab the user is currently using if another copy can be closed.
  if (rankA.isActiveTab !== rankB.isActiveTab) {
    return rankB.isActiveTab - rankA.isActiveTab;
  }
  if (rankA.isWindowActive !== rankB.isWindowActive) {
    return rankB.isWindowActive - rankA.isWindowActive;
  }
  if (rankA.isPinned !== rankB.isPinned) {
    return rankB.isPinned - rankA.isPinned;
  }
  if (rankA.lastAccessed !== rankB.lastAccessed) {
    return rankB.lastAccessed - rankA.lastAccessed;
  }
  return rankB.indexOrder - rankA.indexOrder;
}

export function findDuplicateTabs(
  tabs: Tab[],
  activeTabId?: number | null,
): DuplicateSummary {
  const byUrl = new Map<string, Array<{ tab: Tab; originalIndex: number }>>();

  tabs.forEach((tab, originalIndex) => {
    if (
      !tab ||
      typeof tab.id !== "number" ||
      tab.sessionId ||
      tab.isWebSearch ||
      typeof tab.url !== "string"
    ) {
      return;
    }
    const url = tab.url;
    if (!url) return;

    const existing = byUrl.get(url);
    if (existing) {
      existing.push({ tab, originalIndex });
    } else {
      byUrl.set(url, [{ tab, originalIndex }]);
    }
  });

  const duplicateTabIds: number[] = [];
  const duplicateGroupTabIds = new Set<number>();
  const duplicateUrlSet = new Set<string>();
  let duplicateGroupCount = 0;

  for (const [url, entries] of byUrl.entries()) {
    if (entries.length <= 1) continue;

    duplicateGroupCount++;
    duplicateUrlSet.add(url);

    const sorted = [...entries].sort((a, b) =>
      compareTabsByKeepPriority(a, b, activeTabId),
    );
    // Keep sorted[0] (the most recently accessed tab); mark all other copies for cleanup.
    for (let i = 0; i < sorted.length; i++) {
      const id = sorted[i].tab.id as number;
      duplicateGroupTabIds.add(id);
      if (i > 0) {
        duplicateTabIds.push(id);
      }
    }
  }

  return {
    duplicateCount: duplicateTabIds.length,
    duplicateGroupCount,
    duplicateTabIds,
    duplicateGroupTabIds,
    duplicateUrlSet,
  };
}

export function isTabDiscardable(
  tab: Tab | null | undefined,
  activeTabId?: number | null,
): boolean {
  if (
    !tab ||
    typeof tab.id !== "number" ||
    tab.id <= 0 ||
    tab.sessionId ||
    tab.isWebSearch ||
    tab.source
  ) {
    return false;
  }
  if (tab.discarded || tab.audible || tab.active) return false;
  if (typeof activeTabId === "number" && tab.id === activeTabId) return false;
  return true;
}

export function getSleepableInactiveTabIds(
  tabs: ReadonlyArray<Tab>,
  activeTabId?: number | null,
): number[] {
  return tabs
    .filter((tab) => isTabDiscardable(tab, activeTabId) && !tab.pinned)
    .map((tab) => tab.id as number);
}

export function getRangeTabIds(
  tabs: ReadonlyArray<Tab>,
  anchorTabId: number | null | undefined,
  targetTabId: number | null | undefined,
): number[] {
  if (typeof targetTabId !== "number" || targetTabId <= 0) return [];
  const targetIdx = tabs.findIndex((tab) => tab.id === targetTabId);
  if (targetIdx === -1) return [];

  const anchorIdx =
    typeof anchorTabId === "number"
      ? tabs.findIndex((tab) => tab.id === anchorTabId)
      : -1;
  if (anchorIdx === -1) return [targetTabId];

  const start = Math.min(anchorIdx, targetIdx);
  const end = Math.max(anchorIdx, targetIdx);
  const ids: number[] = [];
  for (let i = start; i <= end; i++) {
    const id = tabs[i]?.id;
    if (typeof id === "number" && id > 0) {
      ids.push(id);
    }
  }
  return ids;
}

export function filterActiveTabs(options: {
  allTabs: Tab[];
  groups?: ReadonlyArray<Pick<Group, "id" | "title">>;
  windowScope: WindowScope;
  selectedGroupId: number | null;
  mediaFilterActive: boolean;
  duplicatesFilterActive?: boolean;
  activeTabId?: number | null;
  query: string;
}): Tab[] {
  const {
    allTabs,
    groups = [],
    windowScope,
    selectedGroupId,
    mediaFilterActive,
    duplicatesFilterActive = false,
    activeTabId = null,
    query,
  } = options;

  const scopedTabs = getScopedTabs(allTabs, windowScope);
  let baseTabs = scopedTabs;
  if (duplicatesFilterActive) {
    const duplicates = findDuplicateTabs(scopedTabs, activeTabId);
    baseTabs = baseTabs.filter(
      (tab) =>
        typeof tab.id === "number" &&
        duplicates.duplicateGroupTabIds.has(tab.id),
    );
  }
  if (selectedGroupId !== null) {
    baseTabs = baseTabs.filter((tab) => tab.groupId === selectedGroupId);
  }
  if (mediaFilterActive) {
    baseTabs = baseTabs.filter(isTabMediaCandidate);
  }

  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    if (!duplicatesFilterActive || baseTabs.length <= 1) {
      return baseTabs;
    }

    // Group matching URLs together while preserving most-recent-first order.
    const urlOrder = new Map<string, number>();
    const indexByTab = new Map<Tab, number>();
    baseTabs.forEach((tab, idx) => {
      indexByTab.set(tab, idx);
      const key = tab.url || "";
      if (!urlOrder.has(key)) {
        urlOrder.set(key, idx);
      }
    });

    return [...baseTabs].sort((a, b) => {
      const orderA = urlOrder.get(a.url || "") ?? 0;
      const orderB = urlOrder.get(b.url || "") ?? 0;
      if (orderA !== orderB) {
        return orderA - orderB;
      }
      return compareTabsByKeepPriority(
        { tab: a, originalIndex: indexByTab.get(a) ?? 0 },
        { tab: b, originalIndex: indexByTab.get(b) ?? 0 },
        activeTabId,
      );
    });
  }

  const groupTitleMap = new Map<number, string>();
  for (const group of groups) {
    const title = group?.title?.trim();
    if (title) {
      groupTitleMap.set(group.id, title);
    }
  }

  return baseTabs
    .map((tab) => {
      const groupTitle =
        typeof tab.groupId === "number" && tab.groupId !== -1
          ? groupTitleMap.get(tab.groupId)
          : undefined;
      const bestMatch = matchTabFields(
        [
          { text: tab.title, weight: 5 },
          { text: groupTitle, weight: 2 },
          { text: tab.url, weight: 0 },
        ],
        trimmedQuery,
      );
      return { tab, match: bestMatch.match, score: bestMatch.score };
    })
    .filter((item) => item.match)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.tab);
}
