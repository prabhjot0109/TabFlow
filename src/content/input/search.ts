import { state } from "../state";
import {
  closeShortcutsPopover,
  getActiveSectionTitle,
  getCommandTargetTab,
  openOptionsPageAndClose,
  refreshCommandPalette,
  switchToActive,
  switchToRecent,
  syncCommandModeChrome,
  syncDuplicatesToolbar,
  syncGroupsToolbar,
  syncMediaToolbar,
  syncWindowToolbar,
} from "../actions";
import { filterActiveTabs, fuzzyMatch, matchTabFields } from "./tab-filter";
import {
  renderLauncherEmptyState,
  renderTabsStandard,
  renderTabsVirtual,
  renderHistoryView,
  shouldUseVirtualRendering,
} from "../ui/rendering";

export { fuzzyMatch };

const DEBUG_LOGGING = false;
const log = (...args: unknown[]) => {
  if (DEBUG_LOGGING) {
    console.log(...args);
  }
};

type NavigationEntryLike = {
  url: string | null;
  index: number;
};

type NavigationApiLike = {
  entries: () => NavigationEntryLike[];
  currentEntry?: NavigationEntryLike | null;
};

function getNavigationApi(): NavigationApiLike | null {
  const navigationApi = (window as unknown as { navigation?: unknown })
    .navigation;
  if (!navigationApi) {
    return null;
  }

  const typedNavigation = navigationApi as Partial<NavigationApiLike>;
  if (typeof typedNavigation.entries !== "function") {
    return null;
  }

  return typedNavigation as NavigationApiLike;
}

// Get browser's actual navigation history using the Navigation API
// This provides accurate back/forward entries that match browser's native UI
export function getNavigationHistory(): {
  back: Array<{ url: string; title: string }>;
  forward: Array<{ url: string; title: string }>;
  unavailableReason?: "protected-popup" | "unsupported";
} {
  try {
    if (
      typeof window !== "undefined" &&
      window.location?.protocol === "chrome-extension:"
    ) {
      return { back: [], forward: [], unavailableReason: "protected-popup" };
    }

    const navigationApi = getNavigationApi();

    // Check if Navigation API is available
    if (!navigationApi) {
      log("[Tab Flow] Navigation API not available");
      return { back: [], forward: [], unavailableReason: "unsupported" };
    }

    const entries = navigationApi.entries();
    const currentEntry = navigationApi.currentEntry;

    if (!entries || entries.length === 0 || !currentEntry) {
      log("[Tab Flow] No navigation entries available");
      return { back: [], forward: [] };
    }

    const currentIndex = currentEntry.index;
    log(
      "[Tab Flow] Navigation entries:",
      entries.length,
      "Current index:",
      currentIndex
    );

    // Build back history (entries before current, reversed so most recent is first)
    const backEntries: Array<{ url: string; title: string }> = [];
    for (let i = currentIndex - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry && entry.url) {
        backEntries.push({
          url: entry.url,
          title: getTitleFromUrl(entry.url),
        });
      }
    }

    // Build forward history (entries after current)
    const forwardEntries: Array<{ url: string; title: string }> = [];
    for (let i = currentIndex + 1; i < entries.length; i++) {
      const entry = entries[i];
      if (entry && entry.url) {
        forwardEntries.push({
          url: entry.url,
          title: getTitleFromUrl(entry.url),
        });
      }
    }

    log(
      "[Tab Flow] Back entries:",
      backEntries.length,
      "Forward entries:",
      forwardEntries.length
    );
    return { back: backEntries, forward: forwardEntries };
  } catch (error) {
    console.error("[Tab Flow] Error getting navigation history:", error);
    return { back: [], forward: [] };
  }
}

// Extract a readable title from URL
function getTitleFromUrl(url: string): string {
  try {
    const urlObj = new URL(url);
    // Try to create a readable title from the URL
    let title = urlObj.hostname;

    // Remove www. prefix
    if (title.startsWith("www.")) {
      title = title.substring(4);
    }

    // Add path if it's meaningful
    if (urlObj.pathname && urlObj.pathname !== "/") {
      const path = urlObj.pathname
        .split("/")
        .filter((p) => p)
        .pop();
      if (path && path.length < 50) {
        title += " - " + decodeURIComponent(path).replace(/[-_]/g, " ");
      }
    }

    return title;
  } catch {
    return url;
  }
}

function resetGridScroll(): void {
  if (state.domCache.grid) {
    state.domCache.grid.scrollTop = 0;
  }
}

// Polyfill for requestIdleCallback
const requestIdle =
  typeof requestIdleCallback !== "undefined"
    ? requestIdleCallback
    : (cb: () => void) => setTimeout(cb, 1);

const cancelIdle =
  typeof cancelIdleCallback !== "undefined" ? cancelIdleCallback : clearTimeout;

let launcherDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function resetLauncherSearchState(): void {
  if (launcherDebounceTimer) {
    clearTimeout(launcherDebounceTimer);
    launcherDebounceTimer = null;
  }
  state.launcherSearch.active = false;
  state.launcherSearch.mode = "fallback";
  state.launcherSearch.query = "";
  state.launcherSearch.loading = false;
  state.launcherSearch.requestSeq += 1;
  state.launcherSearch.results = [];
}

function applyLauncherDisabledEmptyState(): void {
  renderLauncherEmptyState({
    title: "Bookmarks search is off",
    hint: "Enable optional Bookmarks access in Settings to search your saved bookmarks here.",
    actionLabel: "Open Settings",
    onAction: openOptionsPageAndClose,
  });
}

function executeLauncherSearch(
  query: string,
  mode: "fallback" | "prefix",
  seq: number,
): void {
  state.launcherSearch.loading = true;
  try {
    chrome.runtime.sendMessage(
      { action: "searchBookmarks", query, limit: 30 },
      (response) => {
        if (!state.isOverlayVisible || seq !== state.launcherSearch.requestSeq) {
          return;
        }
        state.launcherSearch.loading = false;
        if (
          chrome.runtime.lastError ||
          state.commandMode.active ||
          state.history.active ||
          state.webSearch.active ||
          state.viewMode !== "active"
        ) {
          return;
        }

        const enabled = Boolean(response?.success && response?.enabled);
        state.launcherSearch.enabled = enabled;

        if (!enabled) {
          if (mode === "prefix") {
            applyLauncherDisabledEmptyState();
          }
          return;
        }

        const results = Array.isArray(response.results) ? response.results : [];
        if (results.length > 0) {
          state.launcherSearch.active = true;
          state.launcherSearch.mode = mode;
          state.launcherSearch.query = query;
          state.launcherSearch.results = results;
          state.filteredTabs = results;
          state.selectedIndex = 0;

          if (state.domCache.grid) {
            state.domCache.grid.classList.add("search-mode");
            state.domCache.grid.classList.remove("recent-mode");
          }
          if (state.domCache.sectionTitle) {
            state.domCache.sectionTitle.textContent = getActiveSectionTitle();
          }
          syncWindowToolbar();
          syncGroupsToolbar();
          syncMediaToolbar();
          syncDuplicatesToolbar();
          resetGridScroll();
          renderTabsStandard(state.filteredTabs);
          return;
        }

        if (mode === "prefix") {
          renderLauncherEmptyState({
            title: query
              ? "No matching bookmarks"
              : "No saved bookmarks found",
            hint: query
              ? "Try another keyword or clear @ to return to open tabs."
              : "Type after @ to search saved bookmarks across all folders.",
          });
        } else {
          renderLauncherEmptyState({
            title: "No matching tabs or bookmarks",
          });
        }
      },
    );
  } catch {
    if (seq === state.launcherSearch.requestSeq) {
      state.launcherSearch.loading = false;
    }
  }
}

function scheduleLauncherSearch(
  query: string,
  mode: "fallback" | "prefix",
): void {
  if (launcherDebounceTimer) {
    clearTimeout(launcherDebounceTimer);
    launcherDebounceTimer = null;
  }

  state.launcherSearch.requestSeq += 1;
  const seq = state.launcherSearch.requestSeq;
  const delayMs = mode === "prefix" && query.length === 0 ? 0 : mode === "prefix" ? 60 : 150;

  if (delayMs === 0) {
    executeLauncherSearch(query, mode, seq);
    return;
  }

  launcherDebounceTimer = setTimeout(() => {
    launcherDebounceTimer = null;
    executeLauncherSearch(query, mode, seq);
  }, delayMs);
}

// Create smart search handler with combined throttle + debounce + requestIdleCallback
export function createSmartSearchHandler() {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let idleHandle: number | ReturnType<typeof setTimeout> | null = null;
  let lastSearchTime = 0;
  const THROTTLE_MS = 100; // Immediate feedback for small tab sets
  const DEBOUNCE_MS = 250; // Wait for user to finish typing on large sets
  const LARGE_TAB_THRESHOLD = 50;

  return (e: Event) => {
    const now = performance.now();
    const timeSinceLastSearch = now - lastSearchTime;
    const isLargeTabSet =
      (state.viewMode === "active"
        ? state.allTabs.length
        : state.currentTabs.length) >= LARGE_TAB_THRESHOLD;

    // Clear any pending operations
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (idleHandle) {
      cancelIdle(idleHandle as number);
      idleHandle = null;
    }

    // For small tab sets: throttle only (immediate feedback)
    if (!isLargeTabSet && timeSinceLastSearch >= THROTTLE_MS) {
      lastSearchTime = now;
      handleSearch(e);
    }
    // For large tab sets: debounce + requestIdleCallback for better responsiveness
    else {
      debounceTimer = setTimeout(
        () => {
          // Use requestIdleCallback for large sets to avoid blocking UI
          if (isLargeTabSet) {
            idleHandle = requestIdle(() => {
              lastSearchTime = performance.now();
              handleSearch(e);
            });
          } else {
            lastSearchTime = performance.now();
            handleSearch(e);
          }
        },
        isLargeTabSet ? DEBOUNCE_MS : THROTTLE_MS
      );
    }
  };
}

export function handleSearch(e: Event) {
  try {
    const target = e.target;
    const rawVal =
      target instanceof HTMLInputElement
        ? target.value
        : state.domCache?.searchBox?.value ?? "";
    const query = String(rawVal).trim();

    // Command Mode: starts with >
    if (query.startsWith(">")) {
      if (state.shortcutsOpen) {
        closeShortcutsPopover({ restoreFocus: false });
      }
      if (!state.commandMode.active) {
        const target = getCommandTargetTab();
        state.commandMode.active = true;
        state.commandMode.targetTabId =
          typeof target?.id === "number" ? target.id : null;
        state.commandMode.selectedIndex = 0;
      }
      state.webSearch.active = false;
      state.history.active = false;
      resetLauncherSearchState();
      refreshCommandPalette(rawVal);
      return;
    }

    if (state.commandMode.active) {
      state.commandMode.active = false;
      state.commandMode.targetTabId = null;
      state.commandMode.commands = [];
      state.commandMode.selectedIndex = 0;
      syncCommandModeChrome(false, null);
    }

    // Update tab hint visibility - show only when search is empty in active mode
    if (state.domCache?.tabHint) {
      const shouldHideHint =
        query.length > 0 ||
        state.viewMode === "recent" ||
        state.webSearch.active ||
        query.startsWith("@");
      state.domCache.tabHint.classList.toggle("hidden", shouldHideHint);
    }

    // History Mode: starts with ;
    if (query.startsWith(";")) {
      state.webSearch.active = false;
      resetLauncherSearchState();
      state.history.active = true;
      if (state.domCache.grid) {
        state.domCache.grid.classList.add("search-mode");
        state.domCache.grid.classList.remove("recent-mode");
      }

      // Update section title for history mode
      if (state.domCache.sectionTitle) {
        state.domCache.sectionTitle.textContent = "Tab History";
      }

      // Use the Navigation API to get actual browser history entries
      // This is more reliable than tracking history ourselves
      const historyData = getNavigationHistory();
      log("[Tab Flow] Navigation API history:", historyData);
      syncWindowToolbar();
      syncGroupsToolbar();
      syncMediaToolbar();
      syncDuplicatesToolbar();
      renderHistoryView(historyData);
      return;
    }

    // Leaving history mode
    state.history.active = false;
    state.history.backEls = [];
    state.history.forwardEls = [];

    // Web Search Mode: entered via Tab (no '?' prefix)
    if (state.viewMode !== "recent" && state.webSearch.active) {
      resetLauncherSearchState();
      const searchQuery = query;
      const webSearchTab = {
        title: searchQuery
          ? `Search Web for "${searchQuery}"`
          : "Type to search web...",
        url: searchQuery
          ? `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`
          : "",
        favIconUrl: "https://www.google.com/favicon.ico",
        isWebSearch: true,
        searchQuery: searchQuery,
      };
      state.filteredTabs = [webSearchTab];
      state.selectedIndex = 0;
      // Add search-mode class for column layout
      if (state.domCache.grid) {
        state.domCache.grid.classList.add("search-mode");
        state.domCache.grid.classList.remove("recent-mode");
      }
      // Update section title for web search mode
      if (state.domCache.sectionTitle) {
        state.domCache.sectionTitle.textContent = "Web Search";
      }
      syncWindowToolbar();
      syncGroupsToolbar();
      syncMediaToolbar();
      syncDuplicatesToolbar();
      resetGridScroll();
      renderTabsStandard(state.filteredTabs);
      return;
    }

    // Direct Bookmarks & History prefix mode: '@'
    if (state.viewMode === "active" && query.startsWith("@")) {
      const launcherQuery = query.slice(1).trim();
      state.launcherSearch.active = true;
      state.launcherSearch.mode = "prefix";
      state.launcherSearch.query = launcherQuery;
      state.filteredTabs = [];
      state.selectedIndex = 0;

      if (state.domCache.grid) {
        state.domCache.grid.classList.add("search-mode");
        state.domCache.grid.classList.remove("recent-mode");
      }
      if (state.domCache.sectionTitle) {
        state.domCache.sectionTitle.textContent = getActiveSectionTitle();
      }
      syncWindowToolbar();
      syncGroupsToolbar();
      syncMediaToolbar();
      syncDuplicatesToolbar();
      resetGridScroll();

      if (state.launcherSearch.enabled === false) {
        applyLauncherDisabledEmptyState();
      } else {
        scheduleLauncherSearch(launcherQuery, "prefix");
      }
      return;
    }

    resetLauncherSearchState();

    // Remove search-mode class when not in web search/history/launcher
    if (state.domCache.grid) {
      state.domCache.grid.classList.remove("search-mode");
    }

    // '.' quick toggle
    const isDeleteBackward =
      e instanceof InputEvent && e.inputType === "deleteContentBackward";
    if (query === "." && !isDeleteBackward) {
      // clear and toggle view
      const searchBox = state.domCache?.searchBox;
      if (searchBox) searchBox.value = "";
      if (state.viewMode === "recent") {
        switchToActive();
      } else {
        switchToRecent();
      }
      return;
    }

    if (state.viewMode === "active") {
      state.filteredTabs = filterActiveTabs({
        allTabs: state.allTabs,
        windowScope: state.windowScope,
        selectedGroupId: state.selectedGroupId,
        mediaFilterActive: state.mediaFilterActive,
        duplicatesFilterActive: state.duplicatesFilterActive,
        activeTabId: state.activeTabId,
        query,
      });
    } else {
      if (!query) {
        state.filteredTabs = state.currentTabs;
      } else {
        const scoredTabs = state.currentTabs.map((tab) => {
          const bestMatch = matchTabFields(
            [
              { text: tab.title, weight: 5 },
              { text: tab.url, weight: 0 },
            ],
            query,
          );
          return {
            tab,
            match: bestMatch.match,
            score: bestMatch.score,
          };
        });
        state.filteredTabs = scoredTabs
          .filter((item) => item.match)
          .sort((a, b) => b.score - a.score)
          .map((item) => item.tab);
      }
    }

    if (state.domCache.sectionTitle) {
      state.domCache.sectionTitle.textContent = getActiveSectionTitle();
    }
    syncWindowToolbar();
    syncGroupsToolbar();
    syncMediaToolbar();
    syncDuplicatesToolbar();

    if (
      !query &&
      state.viewMode === "active" &&
      state.duplicatesFilterActive &&
      state.filteredTabs.length > 1 &&
      state.filteredTabs[0]?.id === state.activeTabId
    ) {
      state.selectedIndex = 1;
    } else {
      state.selectedIndex = 0;
    }
    resetGridScroll();

    if (shouldUseVirtualRendering(state.filteredTabs.length)) {
      renderTabsVirtual(state.filteredTabs);
    } else {
      renderTabsStandard(state.filteredTabs);
    }

    if (
      state.viewMode === "active" &&
      state.filteredTabs.length === 0 &&
      query.length >= 2 &&
      state.launcherSearch.enabled !== false
    ) {
      scheduleLauncherSearch(query, "fallback");
    }
  } catch (error) {
    console.error("[Tab Flow] Error in handleSearch:", error);
    // Fallback to showing all tabs
    state.filteredTabs = state.currentTabs;
    state.selectedIndex = 0;
    resetGridScroll();
    renderTabsStandard(state.currentTabs);
  }
}
