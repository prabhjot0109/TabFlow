import type { Tab, WindowInfo } from "../../shared/types.ts";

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

export function getScopedTabs(allTabs: Tab[], windowScope: WindowScope): Tab[] {
  if (windowScope === "all") {
    return allTabs;
  }
  return allTabs.filter((tab) => tab.windowId === windowScope);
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

export function filterActiveTabs(options: {
  allTabs: Tab[];
  windowScope: WindowScope;
  selectedGroupId: number | null;
  mediaFilterActive: boolean;
  query: string;
}): Tab[] {
  const { allTabs, windowScope, selectedGroupId, mediaFilterActive, query } =
    options;

  let baseTabs = getScopedTabs(allTabs, windowScope);
  if (selectedGroupId !== null) {
    baseTabs = baseTabs.filter((tab) => tab.groupId === selectedGroupId);
  }
  if (mediaFilterActive) {
    baseTabs = baseTabs.filter(isTabMediaCandidate);
  }

  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return baseTabs;
  }

  return baseTabs
    .map((tab) => {
      const titleMatch = fuzzyMatch(tab.title, trimmedQuery);
      const urlMatch = fuzzyMatch(tab.url, trimmedQuery);
      const bestMatch =
        titleMatch.score > urlMatch.score ? titleMatch : urlMatch;
      return { tab, match: bestMatch.match, score: bestMatch.score };
    })
    .filter((item) => item.match)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.tab);
}
