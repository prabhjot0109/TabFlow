import { state, Tab } from "../state";
import { type ResolvedCommand } from "../input/commands";
import {
  findDuplicateTabs,
  isCrossWindowTab,
  isCurrentActiveTab,
  isTabMediaCandidate,
} from "../input/tab-filter";
import { syncPanelDensity } from "./panel-layout";
import { formatRelativeTime } from "../../shared/time";
import { getGroupColor } from "../../shared/colors";
import {
  cloneSVG,
  createCloseIcon,
  createCommandIcon,
  createGoogleLogoIcon,
  createMediaButton,
  SVG_CHECK_TEMPLATE,
  SVG_MOON_TEMPLATE,
  SVG_MUTE_TEMPLATE,
  SVG_NEXT_TEMPLATE,
  SVG_PAUSE_TEMPLATE,
  SVG_PIN_TEMPLATE,
  SVG_PLAY_TEMPLATE,
  SVG_PREV_TEMPLATE,
  SVG_UNMUTE_TEMPLATE,
} from "./icons";

let historyCloseHandler: (() => void) | null = null;

export function setHistoryCloseHandler(handler: (() => void) | null): void {
  historyCloseHandler = handler;
}

function navigateHistory(delta: number): void {
  window.history.go(delta);
  historyCloseHandler?.();
}

const DEBUG_LOGGING = false;
const log = (...args: unknown[]) => {
  if (DEBUG_LOGGING) {
    console.log(...args);
  }
};

const VIRTUAL_RENDER_THRESHOLD = 50;
const VIRTUAL_ROW_HEIGHT = 48;
const VIRTUAL_ROW_GAP = 6;
const VIRTUAL_LIST_PADDING_TOP = 8;
const VIRTUAL_LIST_PADDING_BOTTOM = 12;
const VIRTUAL_SPACER_CLASS = "virtual-list-spacer";
let virtualScrollGrid: HTMLElement | null = null;
let virtualScrollFrame = 0;
let lastVirtualTabsRef: Tab[] | null = null;
let lastSelectedCardEl: HTMLElement | null = null;
let lastRenderedLayoutSignature: string | null = null;

// Cached base URL for Chrome's /_favicon/ endpoint (avoids per-card URL parsing).
let cachedFaviconBaseUrl: string | null | undefined;
function getFaviconBaseUrl(): string | null {
  if (cachedFaviconBaseUrl !== undefined) return cachedFaviconBaseUrl;
  try {
    cachedFaviconBaseUrl = chrome.runtime.getURL("/_favicon/");
  } catch {
    cachedFaviconBaseUrl = null;
  }
  return cachedFaviconBaseUrl;
}

// Cached grid column counts maintained via ResizeObserver to avoid
// calling getComputedStyle() on every ArrowUp/ArrowDown keypress.
const gridColumnCache = new WeakMap<HTMLElement, number>();
const gridColumnObservers = new WeakMap<HTMLElement, ResizeObserver>();

export function invalidateGridColumnCache(grid: HTMLElement | null): void {
  if (grid) {
    gridColumnCache.delete(grid);
  }
}

function observeGridColumns(grid: HTMLElement): void {
  if (gridColumnObservers.has(grid) || typeof ResizeObserver === "undefined") {
    return;
  }
  const observer = new ResizeObserver(() => {
    gridColumnCache.delete(grid);
  });
  observer.observe(grid);
  gridColumnObservers.set(grid, observer);
}

function getLayoutSignature(grid: HTMLElement): string {
  if (grid.classList.contains("command-mode")) return "command";
  if (grid.classList.contains("recent-mode")) return "recent";
  if (grid.classList.contains("search-mode")) return "search";
  if (grid.classList.contains("list-view")) return "list";
  return "grid";
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
}

function isListLayout(): boolean {
  const grid = state.domCache.grid;
  if (!grid) return false;
  return (
    grid.classList.contains("list-view") ||
    grid.classList.contains("search-mode") ||
    grid.classList.contains("recent-mode")
  );
}

// ============================================================================
// FAVICON API HELPER
// ============================================================================
export function getFaviconUrl(url?: string, fallbackUrl?: string, size: number = 32): string | null {
  if (url) {
    const base = getFaviconBaseUrl();
    if (base) {
      return `${base}?pageUrl=${encodeURIComponent(url)}&size=${size}`;
    }
  }
  return fallbackUrl || null;
}

export function shouldUseVirtualRendering(tabCount: number): boolean {
  return tabCount > VIRTUAL_RENDER_THRESHOLD && isListLayout();
}

export function renderTabs(tabs: Tab[] = state.filteredTabs): void {
  if (shouldUseVirtualRendering(tabs.length)) {
    renderTabsVirtual(tabs);
  } else {
    renderTabsStandard(tabs);
  }
}

// How many cards sit on one row, for grid arrow-key navigation. Shared by the
// main overlay and Quick Switch, which each own a different grid element.
export function countGridColumns(
  grid: HTMLElement | null,
  isSingleColumn: boolean,
): number {
  if (!grid || isSingleColumn) return 1;

  observeGridColumns(grid);
  const cached = gridColumnCache.get(grid);
  if (typeof cached === "number") {
    return cached;
  }

  let columns = 1;
  // The computed value resolves the auto-fill track list to real columns.
  try {
    const template = window
      .getComputedStyle(grid)
      .getPropertyValue("grid-template-columns")
      .trim();
    if (template && template !== "none") {
      columns = Math.max(1, template.split(/\s+/).length);
      gridColumnCache.set(grid, columns);
      return columns;
    }
  } catch {
    // Fall through to measuring.
  }

  // Fallback: the first card whose top edge differs starts row two.
  try {
    const children = Array.from(grid.children) as HTMLElement[];
    if (children.length > 1) {
      const firstTop = children[0].offsetTop;
      for (let i = 1; i < children.length; i++) {
        if (children[i].offsetTop > firstTop) {
          columns = i;
          gridColumnCache.set(grid, columns);
          return columns;
        }
      }
      columns = children.length; // Everything is on one row.
    }
  } catch {
    // Fall through to the single-column default.
  }

  gridColumnCache.set(grid, columns);
  return columns;
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

// ============================================================================
// TAB CARD TEMPLATE (Performance Optimization)
// Template cloning is ~3x faster than creating elements individually
// ============================================================================
const TAB_CARD_TEMPLATE = document.createElement("template");
TAB_CARD_TEMPLATE.innerHTML = `
  <div class="tab-card" role="option" tabindex="-1">
    <div class="tab-thumbnail"></div>
    <div class="tab-info">
      <div class="tab-header">
        <img class="tab-favicon" loading="lazy" decoding="async" style="display: none;">
        <div class="tab-title"></div>
      </div>
      <div class="tab-url" style="display: none;"></div>
    </div>
    <div class="tab-media-controls"></div>
    <button class="tab-copy-btn" type="button" data-action="copy-url" title="Copy URL (Alt+C)" aria-label="Copy URL">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
      </svg>
    </button>
    <button class="tab-close-btn" type="button" data-action="close" title="Close tab" aria-label="Close tab">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    </button>
  </div>
`;

export function buildPlayButtonTitle(isPlaying: boolean, mediaTitle?: string): string {
  const verb = isPlaying ? "Pause" : "Play";
  if (mediaTitle && mediaTitle.trim()) {
    return `${verb}: ${mediaTitle.trim()} (Alt+P)`;
  }
  return `${verb} tab (Alt+P)`;
}

function syncOverlayDensity(
  container: HTMLElement | null | undefined,
  grid: HTMLElement | null,
  itemCount: number,
): void {
  if (!container) return;
  if (state.shortcutsOpen) {
    container.dataset.panelDensity = "standard";
    return;
  }
  syncPanelDensity(container, grid, itemCount);
}

function getDuplicateRoleResolver():
  | ((tab: Tab) => "current" | "keep" | "extra" | undefined)
  | null {
  if (!state.duplicatesFilterActive) return null;
  const summary = findDuplicateTabs(state.activeTabs, state.activeTabId);
  if (summary.duplicateGroupTabIds.size === 0) return null;
  const extraSet = new Set(summary.duplicateTabIds);
  return (tab: Tab) => {
    if (typeof tab.id !== "number" || !summary.duplicateGroupTabIds.has(tab.id)) {
      return undefined;
    }
    if (extraSet.has(tab.id)) return "extra";
    return tab.id === state.activeTabId || tab.active ? "current" : "keep";
  };
}

// ============================================================================
// RENDERING - STANDARD (< 50 tabs)
// ============================================================================
export function renderTabsStandard(tabs: Tab[]) {
  const startTime = performance.now();
  const grid = state.domCache.grid;
  const container = state.domCache.container;
  if (!grid) return;

  const nextLayoutSignature = getLayoutSignature(grid);
  const canAnimateFlip =
    lastRenderedLayoutSignature === nextLayoutSignature &&
    !prefersReducedMotion();

  // Capture grid state before modification (only when layout stays consistent)
  const captured = canAnimateFlip ? captureGridState(grid) : null;

  // Clear grid and reset virtual list mode
  detachVirtualScroll(grid);
  lastVirtualTabsRef = null;
  lastSelectedCardEl = null;
  grid.textContent = "";
  grid.classList.remove("virtual-list", "command-mode");
  grid.classList.toggle("has-multi-select", state.selectedTabIds.size > 0);
  grid.style.minHeight = "";
  invalidateGridColumnCache(grid);

  // ARIA accessibility: set listbox role for screen readers
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Open tabs");

  if (tabs.length === 0) {
    const emptyMsg = document.createElement("div");
    emptyMsg.className = "tab-flow-empty";
    if (state.viewMode === "recent") {
      const hasQuery = (state.domCache.searchBox?.value?.trim().length || 0) > 0;
      emptyMsg.textContent = hasQuery
        ? "No recently closed tabs found"
        : "No recently closed tabs yet";
    } else {
      emptyMsg.textContent = "No tabs found";
    }
    grid.appendChild(emptyMsg);
    syncOverlayDensity(container, grid, 0);
    lastRenderedLayoutSignature = nextLayoutSignature;
    if (captured) applyGridFLIP(grid, captured);
    return;
  }

  // Use DocumentFragment for batched DOM updates
  const fragment = document.createDocumentFragment();
  const resolveDuplicateRole = getDuplicateRoleResolver();
  const maps = buildCardContextMaps();

  tabs.forEach((tab: Tab, index: number) => {
    const tabCard = createTabCard(tab, index, {
      duplicateRole: resolveDuplicateRole?.(tab),
      ...maps,
    });
    tabCard.dataset.tabIndex = String(index);
    fragment.appendChild(tabCard);
  });

  // Single DOM update
  grid.appendChild(fragment);
  syncOverlayDensity(container, grid, tabs.length);
  // After rendering, ensure only one card is selected in DOM
  enforceSingleSelection(false);

  // Apply FLIP transitions
  lastRenderedLayoutSignature = nextLayoutSignature;
  if (captured) applyGridFLIP(grid, captured);

  // Load screenshots deferred beyond the initial ±10 window
  setupIntersectionObserver();

  const duration = performance.now() - startTime;
  log(`[PERF] Rendered ${tabs.length} tabs in ${duration.toFixed(2)}ms`);
}

// ============================================================================
// RENDERING - VIRTUAL SCROLLING (50+ tabs)
// ============================================================================
export function renderTabsVirtual(tabs: Tab[]) {
  const startTime = performance.now();
  const grid = state.domCache.grid;
  const container = state.domCache.container;
  if (!grid) return;

  grid.classList.remove("command-mode");
  grid.classList.add("virtual-list");
  grid.classList.toggle("has-multi-select", state.selectedTabIds.size > 0);
  attachVirtualScroll(grid);
  lastRenderedLayoutSignature = "virtual";

  // ARIA accessibility: set listbox role for screen readers
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Open tabs");

  if (tabs.length === 0) {
    lastVirtualTabsRef = null;
    lastSelectedCardEl = null;
    grid.textContent = "";
    grid.style.minHeight = "";
    const emptyMsg = document.createElement("div");
    emptyMsg.className = "tab-flow-empty";
    emptyMsg.textContent = "No tabs found";
    grid.appendChild(emptyMsg);
    syncOverlayDensity(container, grid, 0);
    return;
  }

  const itemStride = getVirtualItemStride();
  const scrollTop = Math.max(0, grid.scrollTop - VIRTUAL_LIST_PADDING_TOP);
  const viewportHeight = Math.max(
    grid.clientHeight,
    itemStride * state.virtualScroll.visibleCount,
  );
  const bufferCount = state.virtualScroll.bufferCount;
  const startIndex = Math.max(
    0,
    Math.floor(scrollTop / itemStride) - bufferCount,
  );
  const endIndex = Math.min(
    tabs.length,
    Math.ceil((scrollTop + viewportHeight) / itemStride) + bufferCount,
  );

  const didRangeChange =
    startIndex !== state.virtualScroll.startIndex ||
    endIndex !== state.virtualScroll.endIndex ||
    lastVirtualTabsRef !== tabs;

  state.virtualScroll.startIndex = startIndex;
  state.virtualScroll.endIndex = endIndex;
  lastVirtualTabsRef = tabs;

  // Create placeholder for scrolling
  const totalHeight = getVirtualListHeight(tabs.length);
  grid.style.minHeight = "";

  if (!didRangeChange) {
    syncVirtualSpacer(grid, totalHeight);
    setupIntersectionObserver();
    enforceSingleSelection(false);
    return;
  }

  // Clear grid only after we know the render window changed.
  lastSelectedCardEl = null;
  grid.textContent = "";
  syncVirtualSpacer(grid, totalHeight);

  // Render only visible tabs
  const fragment = document.createDocumentFragment();
  const resolveDuplicateRole = getDuplicateRoleResolver();
  const maps = buildCardContextMaps();

  for (let i = startIndex; i < endIndex; i++) {
    const tab = tabs[i];
    const tabCard = createTabCard(tab, i, {
      duplicateRole: resolveDuplicateRole?.(tab),
      ...maps,
    });

    // Position absolutely for virtual scrolling
    tabCard.style.position = "absolute";
    tabCard.style.top = `${VIRTUAL_LIST_PADDING_TOP + i * itemStride}px`;

    fragment.appendChild(tabCard);
  }

  grid.appendChild(fragment);
  syncOverlayDensity(container, grid, tabs.length);

  // Setup intersection observer for lazy loading
  setupIntersectionObserver();
  enforceSingleSelection(false);

  const duration = performance.now() - startTime;
  log(
    `[PERF] Virtual rendered ${endIndex - startIndex} of ${tabs.length
    } tabs in ${duration.toFixed(2)}ms`
  );
}

// ============================================================================
// CREATE TAB CARD (Template-based for ~3x faster rendering)
// ============================================================================
export interface TabCardOptions {
  // Quick Switch renders into its own grid, so it cannot infer list mode from
  // the main overlay's grid element. Omit to infer.
  listView?: boolean;
  // Quick Switch is a commit-on-release gesture with no per-card actions.
  showControls?: boolean;
  // Quick Switch marks the tab you're currently on; the main overlay does not.
  markCurrent?: boolean;
  // Quick Switch shows just the hostname, the main overlay the full URL.
  urlDisplay?: "full" | "hostname";
  // Shown in Duplicates filter to distinguish the preserved copy from extra copies.
  duplicateRole?: "current" | "keep" | "extra";
  // Optional pre-indexed maps for O(1) group/window lookup across a render pass.
  groupMap?: Map<number, (typeof state.groups)[number]>;
  windowMap?: Map<number, (typeof state.windows)[number]>;
}

export function buildCardContextMaps(): {
  groupMap: Map<number, (typeof state.groups)[number]>;
  windowMap: Map<number, (typeof state.windows)[number]>;
} {
  const groupMap = new Map<number, (typeof state.groups)[number]>();
  for (const g of state.groups) {
    groupMap.set(g.id, g);
  }
  const windowMap = new Map<number, (typeof state.windows)[number]>();
  for (const w of state.windows) {
    windowMap.set(w.id, w);
  }
  return { groupMap, windowMap };
}

export function createTabCard(
  tab: Tab,
  index: number,
  options: TabCardOptions = {},
): HTMLElement {
  const {
    showControls = true,
    markCurrent = false,
    urlDisplay = "full",
    groupMap,
    windowMap,
  } = options;
  // Clone template (much faster than creating elements individually)
  const fragment = TAB_CARD_TEMPLATE.content.cloneNode(
    true
  ) as DocumentFragment;
  const tabCard = fragment.firstElementChild as HTMLElement;

  // Set data attributes
  if (tab && typeof tab.id === "number") {
    tabCard.dataset.tabId = String(tab.id);
  }
  const isRecentItem = Boolean(tab?.sessionId || tab?.isRecent);
  if (tab?.sessionId) {
    tabCard.dataset.sessionId = tab.sessionId;
  }
  if (isRecentItem) {
    tabCard.dataset.recent = "1";
  }
  if (tab?.isWebSearch) {
    tabCard.dataset.webSearch = "1";
    tabCard.dataset.searchQuery = tab.searchQuery;
  }
  if (tab?.source && tab.url) {
    tabCard.dataset.launcherSource = tab.source;
    tabCard.dataset.externalUrl = tab.url;
  }
  tabCard.dataset.tabIndex = String(index);

  const isOtherWindow =
    !isRecentItem &&
    !tab.isWebSearch &&
    !tab.source &&
    isCrossWindowTab(tab, state.currentWindowId);
  const showWindowBadge =
    !isRecentItem &&
    !tab.isWebSearch &&
    !tab.source &&
    state.windows.length > 1 &&
    typeof tab.windowId === "number";
  const windowBadgeText = showWindowBadge
    ? tab.windowLabel || (isOtherWindow ? "Other" : null)
    : null;

  const tabTitle = tab.title ?? "Untitled";
  const tabUrl = tab.url ?? "";
  tabCard.setAttribute(
    "aria-selected",
    index === state.selectedIndex ? "true" : "false"
  );
  const labelParts = [tabTitle];
  if (windowBadgeText) labelParts.push(windowBadgeText);
  if (tabUrl) labelParts.push(tabUrl);
  tabCard.setAttribute("aria-label", labelParts.join(" - "));

  // Determine if we should show screenshot or favicon
  const screenshot =
    typeof tab.screenshot === "string" && tab.screenshot.length > 0
      ? tab.screenshot
      : null;
  const isListView =
    options.listView ??
    Boolean(state.domCache.grid?.classList.contains("list-view"));
  const hasValidScreenshot = Boolean(screenshot) && !isListView;

  // Add classes efficiently
  const classList = tabCard.classList;
  classList.add(hasValidScreenshot ? "has-screenshot" : "has-favicon");
  if (index === state.selectedIndex) classList.add("selected");
  if (tab.pinned) classList.add("pinned");
  if (tab.discarded && !isRecentItem && !tab.isWebSearch && !tab.source) {
    classList.add("is-discarded");
  }
  const isMultiSelectable =
    showControls &&
    !isRecentItem &&
    !tab.isWebSearch &&
    !tab.source &&
    typeof tab.id === "number" &&
    tab.id > 0;
  const isMultiSelected =
    isMultiSelectable && state.selectedTabIds.has(tab.id as number);
  if (isMultiSelected) {
    classList.add("is-multi-selected");
  }
  if (isMultiSelectable && state.selectedTabIds.size > 0) {
    tabCard.setAttribute("aria-checked", String(isMultiSelected));
  }
  if (isRecentItem) classList.add("recent-item");
  if (tab.source) classList.add("launcher-item");
  if (markCurrent && isCurrentActiveTab(tab, state.activeTabId)) {
    classList.add("current-tab");
  }
  if (isOtherWindow) {
    classList.add("other-window");
    if (typeof tab.windowId === "number") {
      tabCard.dataset.windowId = String(tab.windowId);
    }
  }

  // Tab Groups Support
  let groupColor: string | null = null;
  let groupTitle: string | null = null;
  if (tab.groupId && tab.groupId !== -1 && state.groups) {
    const group = groupMap
      ? groupMap.get(tab.groupId)
      : state.groups.find((g) => g.id === tab.groupId);
    if (group) {
      groupColor = getGroupColor(group.color);
      groupTitle = group.title || "Group";
      classList.add("has-group");
      tabCard.dataset.groupId = String(group.id);
      tabCard.style.setProperty("--group-color", groupColor);
    }
  }

  // Get cached DOM elements from template
  const thumbnail = tabCard.querySelector(".tab-thumbnail") as HTMLElement;
  const titleEl = tabCard.querySelector(".tab-title") as HTMLElement;
  const urlEl = tabCard.querySelector(".tab-url") as HTMLElement;
  const faviconEl = tabCard.querySelector(".tab-favicon") as HTMLImageElement;
  const mediaControls = tabCard.querySelector(
    ".tab-media-controls"
  ) as HTMLElement;
  const copyBtn = tabCard.querySelector(".tab-copy-btn") as HTMLButtonElement;
  const closeBtn = tabCard.querySelector(".tab-close-btn") as HTMLButtonElement;

  // Set title
  titleEl.textContent = tabTitle;
  titleEl.title = tabTitle;

  // Thumbnail content
  if (isRecentItem || !hasValidScreenshot) {
    // Show favicon tile
    const faviconTile = createFaviconTile(tab);
    thumbnail.appendChild(faviconTile);
  } else if (screenshot) {
    // Show screenshot
    const img = document.createElement("img");
    img.className = "screenshot-img";
    img.alt = tabTitle;
    img.loading = "lazy"; // Native lazy loading
    img.decoding = "async";
    // Load immediately if in viewport, otherwise lazy
    if (Math.abs(index - state.selectedIndex) < 10) {
      img.src = screenshot;
    } else {
      img.dataset.src = screenshot;
    }
    thumbnail.appendChild(img);
  }

  // Header favicon only when the thumbnail is showing a screenshot — otherwise
  // the favicon tile already is the icon, and a second copy just duplicates it.
  if (hasValidScreenshot) {
    const faviconUrl = getFaviconUrl(tab.url, tab.favIconUrl, 16);
    if (faviconUrl) {
      faviconEl.src = faviconUrl;
      faviconEl.style.display = "";
      faviconEl.onerror = () => {
        faviconEl.style.display = "none";
      };
    }
  }

  if (urlDisplay === "hostname") {
    urlEl.textContent = hostnameOf(tabUrl);
    urlEl.title = tabUrl;
    urlEl.style.display = "";
  } else if (hasValidScreenshot || isListView || isRecentItem || tab.source) {
    urlEl.textContent = tabUrl;
    urlEl.title = tabUrl;
    urlEl.style.display = "";
  } else if (tabUrl && !tab.isWebSearch) {
    // Grid cards without screenshots show the clean hostname so tabs remain
    // scannable at a glance without repeating full paths.
    const host = hostnameOf(tabUrl);
    if (host) {
      urlEl.textContent = host;
      urlEl.title = tabUrl;
      urlEl.style.display = "";
    }
  }

  // Sleeping / discarded tab indicator
  if (tab.discarded && !isRecentItem && !tab.isWebSearch && !tab.source) {
    const header = tabCard.querySelector(".tab-header") as HTMLElement;
    const sleepBadge = document.createElement("span");
    sleepBadge.className = "sleeping-badge";
    sleepBadge.title = "Sleeping tab (unloaded from memory)";
    sleepBadge.setAttribute("aria-label", "Sleeping");
    sleepBadge.appendChild(cloneSVG(SVG_MOON_TEMPLATE));
    const sleepLabel = document.createElement("span");
    sleepLabel.className = "sleeping-badge-label";
    sleepLabel.textContent = "Sleep";
    sleepBadge.appendChild(sleepLabel);
    header.appendChild(sleepBadge);
  }

  // Group pill
  if (groupColor && groupTitle) {
    const header = tabCard.querySelector(".tab-header") as HTMLElement;
    const pill = document.createElement("span");
    pill.className = "group-pill";
    pill.title = groupTitle;
    const dot = document.createElement("span");
    dot.className = "group-pill-dot";
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "group-pill-label";
    label.textContent = groupTitle;
    pill.appendChild(dot);
    pill.appendChild(label);
    header.appendChild(pill);
  }

  // Duplicate role pill (Current / Keep vs Duplicate)
  if (options.duplicateRole) {
    const header = tabCard.querySelector(".tab-header") as HTMLElement;
    const roleBadge = document.createElement("span");
    const isPreserved =
      options.duplicateRole === "current" || options.duplicateRole === "keep";
    roleBadge.className = `duplicate-role-badge ${isPreserved ? "keep" : "extra"}`;
    roleBadge.textContent =
      options.duplicateRole === "current"
        ? "Current"
        : options.duplicateRole === "keep"
          ? "Keep"
          : "Duplicate";
    roleBadge.title =
      options.duplicateRole === "current"
        ? "Your current tab (preserved when closing duplicates)"
        : options.duplicateRole === "keep"
          ? "Most recent copy (preserved when closing duplicates)"
          : "Extra duplicate copy (will be closed)";
    header.appendChild(roleBadge);
  }

  // Subtle cross-window badge
  if (windowBadgeText) {
    const header = tabCard.querySelector(".tab-header") as HTMLElement;
    const badge = document.createElement("span");
    badge.className = "window-badge";
    badge.textContent = windowBadgeText;
    const winInfo =
      typeof tab.windowId === "number" && windowMap
        ? windowMap.get(tab.windowId)
        : state.windows.find((w) => w.id === tab.windowId);
    badge.title = winInfo
      ? `Open in ${winInfo.label}`
      : `Open in ${windowBadgeText}`;
    header.appendChild(badge);
  }

  // Recently closed time / window badge
  if (isRecentItem) {
    const header = tabCard.querySelector(".tab-header") as HTMLElement;
    if (tab.sessionKind === "window") {
      const winBadge = document.createElement("span");
      winBadge.className = "recent-window-badge";
      winBadge.textContent = "Window";
      header.appendChild(winBadge);
    }
    const relTime = formatRelativeTime(tab.closedAt);
    if (relTime) {
      const timeBadge = document.createElement("span");
      timeBadge.className = "recent-time-badge";
      timeBadge.textContent = relTime;
      header.appendChild(timeBadge);
    }
  }

  // Bookmark source & folder badges
  if (tab.source) {
    const header = tabCard.querySelector(".tab-header") as HTMLElement;
    if (tab.folderPath) {
      const folderBadge = document.createElement("span");
      folderBadge.className = "launcher-folder-badge";
      folderBadge.textContent = tab.folderPath;
      folderBadge.title = tab.folderPath;
      header.appendChild(folderBadge);
    }
    const sourceBadge = document.createElement("span");
    sourceBadge.className = `launcher-source-badge ${tab.source}`;
    sourceBadge.textContent = "Bookmark";
    header.appendChild(sourceBadge);
  }

  // Copy button - available for any card with a real URL when card controls are enabled
  if (showControls && !tab.isWebSearch && tabUrl) {
    copyBtn.dataset.url = tabUrl;
    copyBtn.dataset.tabIndex = String(index);
    if (typeof tab.id === "number") {
      copyBtn.dataset.tabId = String(tab.id);
    }
  } else {
    copyBtn.style.display = "none";
  }

  // Media controls - only shown for tabs containing media/audio
  if (showControls && !isRecentItem && !tab.isWebSearch && !tab.source) {
    const isPlaying = getEffectivePlaybackState(tab);
    const isAudible = Boolean(tab.audible);
    const isMuted = Boolean(tab.mutedInfo?.muted);
    const hasMediaElements = isTabMediaCandidate(tab);

    if (hasMediaElements) classList.add("has-media");
    if (isPlaying) classList.add("is-playing");
    if (isAudible) classList.add("is-audible");
    if (isMuted) classList.add("is-muted");

    closeBtn.dataset.tabId = String(tab.id);

    if (isMultiSelectable) {
      const selectBadge = document.createElement("button");
      selectBadge.type = "button";
      selectBadge.className = "tab-select-badge";
      selectBadge.dataset.action = "toggle-select";
      selectBadge.dataset.tabId = String(tab.id);
      selectBadge.tabIndex = -1;
      selectBadge.setAttribute("aria-pressed", String(isMultiSelected));
      selectBadge.setAttribute(
        "aria-label",
        isMultiSelected ? `Deselect ${tabTitle}` : `Select ${tabTitle}`,
      );
      selectBadge.title = isMultiSelected
        ? "Deselect tab"
        : "Select tab (Space / Ctrl+Click)";
      selectBadge.appendChild(cloneSVG(SVG_CHECK_TEMPLATE));
      tabCard.insertBefore(selectBadge, thumbnail);
    }

    if (tab.pinned) {
      const pinBadge = document.createElement("span");
      pinBadge.className = "tab-pin-badge";
      pinBadge.title = "Pinned tab (Alt+Shift+P to unpin)";
      pinBadge.setAttribute("aria-label", "Pinned");
      pinBadge.appendChild(cloneSVG(SVG_PIN_TEMPLATE));
      const pinText = document.createElement("span");
      pinText.className = "tab-pin-label";
      pinText.textContent = "Pinned";
      pinBadge.appendChild(pinText);
      tabCard.insertBefore(pinBadge, mediaControls);
    }

    if (hasMediaElements) {
      if (tab.canPrev) {
        const prevBtn = createMediaButton(
          "tab-prev-btn visible",
          "prev-track",
          SVG_PREV_TEMPLATE,
          "Previous track (Alt+[)"
        );
        prevBtn.dataset.tabId = String(tab.id);
        mediaControls.appendChild(prevBtn);
      }

      // Create play/pause button with cloned SVG (no innerHTML)
      const playTitle = buildPlayButtonTitle(isPlaying, tab.mediaTitle);
      const playBtn = createMediaButton(
        "tab-play-btn visible",
        "play-pause",
        isPlaying ? SVG_PAUSE_TEMPLATE : SVG_PLAY_TEMPLATE,
        playTitle,
        isPlaying
      );
      playBtn.dataset.tabId = String(tab.id);
      if (isPlaying) playBtn.classList.add("playing");
      mediaControls.appendChild(playBtn);

      if (tab.canNext) {
        const nextBtn = createMediaButton(
          "tab-next-btn visible",
          "next-track",
          SVG_NEXT_TEMPLATE,
          "Next track (Alt+])"
        );
        nextBtn.dataset.tabId = String(tab.id);
        mediaControls.appendChild(nextBtn);
      }

      const muteBtn = createMediaButton(
        "tab-mute-btn visible",
        "mute",
        isMuted ? SVG_MUTE_TEMPLATE : SVG_UNMUTE_TEMPLATE,
        isMuted ? "Unmute tab (Alt+M)" : "Mute tab (Alt+M)",
        Boolean(isMuted)
      );
      muteBtn.dataset.tabId = String(tab.id);
      if (isMuted) muteBtn.classList.add("muted");
      mediaControls.appendChild(muteBtn);
    }
  } else {
    // Hide media controls and close button for session/web search items
    mediaControls.style.display = "none";
    closeBtn.style.display = "none";
  }

  return tabCard;
}

// ============================================================================
// CREATE FAVICON TILE (Template-based)
// ============================================================================
const FAVICON_TILE_TEMPLATE = document.createElement("template");
FAVICON_TILE_TEMPLATE.innerHTML = `<div class="favicon-tile"><img class="favicon-large" loading="lazy" decoding="async"><div class="favicon-letter" style="display:none;"></div></div>`;

export function createFaviconTile(tab: Tab): HTMLElement {
  const fragment = FAVICON_TILE_TEMPLATE.content.cloneNode(
    true
  ) as DocumentFragment;
  const faviconTile = fragment.firstElementChild as HTMLElement;
  const favicon = faviconTile.querySelector(
    ".favicon-large"
  ) as HTMLImageElement;
  const letter = faviconTile.querySelector(".favicon-letter") as HTMLElement;

  if (tab.isWebSearch) {
    favicon.style.display = "none";
    faviconTile.appendChild(createGoogleLogoIcon());
    return faviconTile;
  }

  const faviconUrl = getFaviconUrl(tab.url, tab.favIconUrl, 32);

  if (faviconUrl) {
    favicon.src = faviconUrl;
    favicon.onerror = () => {
      favicon.style.display = "none";
      letter.textContent = (tab.title || "T")[0].toUpperCase();
      letter.style.display = "";
    };
  } else {
    favicon.style.display = "none";
    letter.textContent = (tab.title || "T")[0].toUpperCase();
    letter.style.display = "";
  }

  return faviconTile;
}

export function enforceSingleSelection(scrollIntoView: boolean) {
  try {
    const grid = state.domCache.grid;
    if (!grid) return;

    const target = grid.querySelector(
      `.tab-card[data-tab-index="${state.selectedIndex}"]`
    ) as HTMLElement | null;

    if (lastSelectedCardEl && lastSelectedCardEl !== target) {
      lastSelectedCardEl.classList.remove("selected");
      lastSelectedCardEl.setAttribute("aria-selected", "false");
    } else if (!lastSelectedCardEl) {
      const stale = grid.querySelectorAll(".tab-card.selected");
      stale.forEach((el) => {
        if (el !== target) {
          el.classList.remove("selected");
          el.setAttribute("aria-selected", "false");
        }
      });
    }

    if (!target) {
      lastSelectedCardEl = null;
      return;
    }

    target.classList.add("selected");
    target.setAttribute("aria-selected", "true");
    lastSelectedCardEl = target;

    // aria-activedescendant has to sit on the element that actually holds DOM
    // focus, which is the search box — the grid never receives focus in this
    // overlay, so announcing from there reached no screen reader.
    if (!target.id) target.id = `tab-card-${state.selectedIndex}`;
    (state.domCache.searchBox ?? grid).setAttribute(
      "aria-activedescendant",
      target.id,
    );

    if (scrollIntoView) {
      target.scrollIntoView({
        behavior: "auto",
        block: "nearest",
        inline: "nearest",
      });
    }
  } catch (error) {
    console.error("[Tab Flow] Error enforcing selection:", error);
  }
}

export function updateSelection() {
  try {
    const grid = state.domCache.grid;
    if (!grid) return;

    const isVirtual = shouldUseVirtualRendering(state.filteredTabs.length);
    if (isVirtual) {
      scrollVirtualSelectionIntoView(grid);
      renderTabsVirtual(state.filteredTabs);
      enforceSingleSelection(false);
      return;
    }

    enforceSingleSelection(true);
  } catch (error) {
    console.error("[Tab Flow] Error in updateSelection:", error);
  }
}

// `grid` defaults to the main overlay's grid. Quick Switch passes its own,
// since it renders into a separate element — without this its cards past the
// eager window would keep data-src forever and never show their screenshot.
export function setupIntersectionObserver(gridOverride?: HTMLElement) {
  if (state.intersectionObserver) {
    state.intersectionObserver.disconnect();
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;

        const img = entry.target;
        if (!(img instanceof HTMLImageElement)) return;

        if (img.dataset.src && !img.src) {
          img.src = img.dataset.src;
          observer.unobserve(img);
        }
      });
    },
    {
      rootMargin: "100px", // Load images 100px before they enter viewport
    }
  );

  state.intersectionObserver = observer;

  // Observe all lazy-load images
  const grid = gridOverride ?? state.domCache.grid;
  if (!grid) return;

  const images = grid.querySelectorAll("img[data-src]");
  images.forEach((img) => {
    observer.observe(img);
  });
}

export function cleanupTabRendering() {
  const grid = state.domCache.grid;
  detachVirtualScroll(grid ?? undefined);
  lastVirtualTabsRef = null;
  lastSelectedCardEl = null;
  lastRenderedLayoutSignature = null;

  if (!grid) return;

  grid.textContent = "";
  grid.classList.remove("virtual-list", "search-mode", "recent-mode", "command-mode", "has-multi-select");
  grid.style.minHeight = "";
  grid.removeAttribute("aria-activedescendant");
  state.domCache.searchBox?.removeAttribute("aria-activedescendant");
}

// History Views
export function renderHistoryView(historyData: {
  back: Array<{ url: string; title: string }>;
  forward: Array<{ url: string; title: string }>;
  unavailableReason?: "protected-popup" | "unsupported";
}) {
  const grid = state.domCache.grid;
  const panelContainer = state.domCache.container;
  if (!grid) return;

  detachVirtualScroll(grid);
  lastVirtualTabsRef = null;
  lastSelectedCardEl = null;
  lastRenderedLayoutSignature = "history";
  grid.textContent = "";
  grid.style.minHeight = "";
  grid.className = "tab-flow-grid search-mode"; // Reuse search-mode for column layout

  // Reset history selection caches
  state.history.active = true;
  state.history.backEls = [];
  state.history.forwardEls = [];

  if (historyData.unavailableReason) {
    const empty = document.createElement("div");
    empty.className = "tab-flow-empty command-empty";

    const title = document.createElement("div");
    title.className = "command-empty-title";
    title.textContent =
      historyData.unavailableReason === "protected-popup"
        ? "Tab history isn't available on browser system pages"
        : "Tab history isn't supported on this page";

    const hint = document.createElement("div");
    hint.className = "command-empty-hint";
    hint.textContent =
      historyData.unavailableReason === "protected-popup"
        ? "Chrome isolates extension popups from chrome:// page navigation history"
        : "Try opening Tab History on a standard webpage";

    empty.appendChild(title);
    empty.appendChild(hint);
    grid.appendChild(empty);
    syncOverlayDensity(panelContainer, grid, 0);
    return;
  }

  const container = document.createElement("div");
  container.className = "history-view";

  // Back Column
  const backCol = document.createElement("div");
  backCol.className = "history-column";

  const backHeader = document.createElement("button");
  backHeader.type = "button";
  backHeader.className = "history-column-header";
  backHeader.textContent = "← BACK";
  
  if (historyData.back && historyData.back.length > 0) {
    backHeader.classList.add("clickable");
    backHeader.title = "Go back 1 page";
    backHeader.onclick = () => {
      navigateHistory(-1);
    };
  } else {
    backHeader.classList.add("disabled");
    backHeader.disabled = true;
    backHeader.title = "No back history";
  }
  backCol.appendChild(backHeader);

  const backColBody = document.createElement("div");
  backColBody.className = "history-column-body";

  if (historyData.back && historyData.back.length > 0) {
    // Create container for history items
    const backItemsContainer = document.createElement("div");
    backItemsContainer.className = "history-items-container";

    historyData.back.forEach((entry, index) => {
      // Back history is reversed (most recent first), so index 0 is -1
      const item = createHistoryItem(entry, -(index + 1));
      item.dataset.column = "back";
      item.dataset.index = String(index);
      backItemsContainer.appendChild(item);
      state.history.backEls.push(item);
    });

    backColBody.appendChild(backItemsContainer);
  } else {
    const empty = document.createElement("div");
    empty.className = "tab-flow-empty";
    empty.textContent = "No back history";
    empty.style.padding = "20px";
    empty.style.textAlign = "center";
    empty.style.color = "var(--text-muted)";
    backColBody.appendChild(empty);
  }
  backCol.appendChild(backColBody);

  // Forward Column
  const fwdCol = document.createElement("div");
  fwdCol.className = "history-column";

  const fwdHeader = document.createElement("button");
  fwdHeader.type = "button";
  fwdHeader.className = "history-column-header";
  fwdHeader.textContent = "FORWARD →";
  
  if (historyData.forward && historyData.forward.length > 0) {
    fwdHeader.classList.add("clickable");
    fwdHeader.title = "Go forward 1 page";
    fwdHeader.onclick = () => {
      navigateHistory(1);
    };
  } else {
    fwdHeader.classList.add("disabled");
    fwdHeader.disabled = true;
    fwdHeader.title = "No forward history";
  }
  fwdCol.appendChild(fwdHeader);

  const fwdColBody = document.createElement("div");
  fwdColBody.className = "history-column-body";

  if (historyData.forward && historyData.forward.length > 0) {
    // Create container for history items
    const fwdItemsContainer = document.createElement("div");
    fwdItemsContainer.className = "history-items-container";

    historyData.forward.forEach((entry, index) => {
      const item = createHistoryItem(entry, index + 1); // +1, +2, ...
      item.dataset.column = "forward";
      item.dataset.index = String(index);
      fwdItemsContainer.appendChild(item);
      state.history.forwardEls.push(item);
    });

    fwdColBody.appendChild(fwdItemsContainer);
  } else {
    const empty = document.createElement("div");
    empty.className = "tab-flow-empty";
    empty.textContent = "No forward history";
    empty.style.padding = "20px";
    empty.style.textAlign = "center";
    empty.style.color = "var(--text-muted)";
    fwdColBody.appendChild(empty);
  }
  fwdCol.appendChild(fwdColBody);

  container.appendChild(backCol);
  container.appendChild(fwdCol);
  grid.appendChild(container);
  syncPanelDensity(
    panelContainer,
    grid,
    historyData.back.length + historyData.forward.length,
  );

  // Choose a default selection
  if (state.history.backEls.length > 0) {
    state.history.column = "back";
    state.history.index = 0;
  } else if (state.history.forwardEls.length > 0) {
    state.history.column = "forward";
    state.history.index = 0;
  }
  updateHistorySelection();
}

export function createHistoryItem(
  entry: string | { url: string; title?: string },
  delta: number
) {
  // Handle both string (legacy) and object (new) formats
  const url = typeof entry === "string" ? entry : entry.url;
  const title = typeof entry === "string" ? entry : entry.title || entry.url;

  const item = document.createElement("div");
  item.className = "history-item";
  item.tabIndex = 0;
  item.dataset.delta = String(delta);

  item.onclick = () => {
    // Use browser's native history API directly for reliable navigation
    navigateHistory(delta);
  };

  item.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      navigateHistory(delta);
    }
  };

  // Favicon
  const faviconImg = document.createElement("img");
  faviconImg.className = "history-favicon";
  const faviconUrl = getFaviconUrl(url, undefined, 16);
  if (faviconUrl) {
    faviconImg.src = faviconUrl;
    faviconImg.onerror = () => {
      faviconImg.style.display = "none";
    };
  } else {
    faviconImg.style.display = "none";
  }

  const content = document.createElement("div");
  content.className = "history-item-content";

  const titleDiv = document.createElement("div");
  titleDiv.className = "history-item-title";
  titleDiv.textContent = title;
  titleDiv.title = title;

  const urlDiv = document.createElement("div");
  urlDiv.className = "history-item-url";
  try {
    const urlObj = new URL(url);
    urlDiv.textContent = urlObj.hostname + urlObj.pathname;
  } catch {
    urlDiv.textContent = url;
  }
  urlDiv.title = url;

  content.appendChild(titleDiv);
  content.appendChild(urlDiv);
  item.appendChild(faviconImg);
  item.appendChild(content);

  return item;
}

export function updateHistorySelection() {
  const backEls = state.history.backEls || [];
  const forwardEls = state.history.forwardEls || [];
  for (const el of backEls) el.classList.remove("selected");
  for (const el of forwardEls) el.classList.remove("selected");

  const list = state.history.column === "forward" ? forwardEls : backEls;
  if (!list.length) return;

  const idx = Math.min(Math.max(0, state.history.index), list.length - 1);
  state.history.index = idx;
  const selected = list[idx];
  if (selected) {
    selected.classList.add("selected");
    selected.scrollIntoView({ block: "nearest" });
  }
}

export function activateSelectedHistoryItem() {
  const backEls = state.history.backEls || [];
  const forwardEls = state.history.forwardEls || [];
  const list = state.history.column === "forward" ? forwardEls : backEls;
  const el = list[state.history.index];
  if (!el) return;
  const delta = Number(el.dataset.delta);
  if (!Number.isFinite(delta)) return;
  // Use browser's native history API directly
  navigateHistory(delta);
}

export function getEffectivePlaybackState(
  tab: Pick<Tab, "isPlaying" | "audible">
): boolean {
  return Boolean(tab.isPlaying ?? tab.audible);
}

function getVirtualItemHeight(): number {
  return VIRTUAL_ROW_HEIGHT;
}

function getVirtualItemStride(): number {
  return VIRTUAL_ROW_HEIGHT + VIRTUAL_ROW_GAP;
}

function getVirtualListHeight(itemCount: number): number {
  if (itemCount <= 0) return 0;

  return (
    VIRTUAL_LIST_PADDING_TOP +
    itemCount * VIRTUAL_ROW_HEIGHT +
    (itemCount - 1) * VIRTUAL_ROW_GAP +
    VIRTUAL_LIST_PADDING_BOTTOM
  );
}

function syncVirtualSpacer(grid: HTMLElement, height: number): void {
  let spacer = grid.querySelector(`:scope > .${VIRTUAL_SPACER_CLASS}`) as HTMLElement | null;

  if (!spacer) {
    spacer = document.createElement("div");
    spacer.className = VIRTUAL_SPACER_CLASS;
    grid.appendChild(spacer);
  }

  spacer.style.height = `${height}px`;
}

function handleVirtualScroll(): void {
  if (virtualScrollFrame !== 0) return;

  virtualScrollFrame = requestAnimationFrame(() => {
    virtualScrollFrame = 0;
    if (!shouldUseVirtualRendering(state.filteredTabs.length)) return;
    const grid = state.domCache.grid;
    if (!grid || state.filteredTabs.length === 0) return;

    const itemStride = getVirtualItemStride();
    const scrollTop = Math.max(0, grid.scrollTop - VIRTUAL_LIST_PADDING_TOP);
    const firstVisibleIndex = Math.max(0, Math.floor(scrollTop / itemStride));
    const lastVisibleIndex = Math.max(
      firstVisibleIndex,
      Math.min(
        state.filteredTabs.length - 1,
        Math.ceil((scrollTop + grid.clientHeight) / itemStride) - 1,
      ),
    );

    if (
      state.selectedIndex < firstVisibleIndex ||
      state.selectedIndex > lastVisibleIndex
    ) {
      state.selectedIndex = firstVisibleIndex;
    }

    renderTabsVirtual(state.filteredTabs);
  });
}

function attachVirtualScroll(grid: HTMLElement): void {
  if (virtualScrollGrid === grid) return;

  detachVirtualScroll();
  virtualScrollGrid = grid;
  grid.addEventListener("scroll", handleVirtualScroll, { passive: true });
}

function detachVirtualScroll(grid?: HTMLElement): void {
  const target = grid || virtualScrollGrid;
  if (!target) return;

  target.removeEventListener("scroll", handleVirtualScroll);
  if (!grid || virtualScrollGrid === grid) {
    virtualScrollGrid = null;
  }

  if (virtualScrollFrame !== 0) {
    cancelAnimationFrame(virtualScrollFrame);
    virtualScrollFrame = 0;
  }
}

function scrollVirtualSelectionIntoView(grid: HTMLElement): void {
  const itemHeight = getVirtualItemHeight();
  const itemStride = getVirtualItemStride();
  const itemTop = VIRTUAL_LIST_PADDING_TOP + state.selectedIndex * itemStride;
  const itemBottom = itemTop + itemHeight;
  const viewportTop = grid.scrollTop;
  const viewportBottom = viewportTop + grid.clientHeight;

  if (itemTop < viewportTop) {
    grid.scrollTop = itemTop;
  } else if (itemBottom > viewportBottom) {
    grid.scrollTop = Math.max(0, itemBottom - grid.clientHeight);
  }
}

// ============================================================================
// FLIP LAYOUT TRANSITION HELPERS
// ============================================================================
interface AnimatedHTMLElement extends HTMLElement {
  _onTransitionEnd?: (e: TransitionEvent) => void;
}

function getCardKey(card: HTMLElement): string | null {
  if (card.dataset.tabId) return `tab-${card.dataset.tabId}`;
  if (card.dataset.sessionId) return `session-${card.dataset.sessionId}`;
  if (card.dataset.recent === "1") {
    return `recent-${card.dataset.tabIndex || ""}`;
  }
  if (card.dataset.webSearch === "1") return `search-${card.dataset.searchQuery}`;
  if (card.dataset.launcherSource && card.dataset.externalUrl) {
    return `launcher-${card.dataset.launcherSource}-${card.dataset.externalUrl}`;
  }
  return null;
}

export function renderLauncherEmptyState(options: {
  title: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
}): void {
  const grid = state.domCache.grid;
  const container = state.domCache.container;
  if (!grid) return;

  detachVirtualScroll(grid);
  lastVirtualTabsRef = null;
  grid.textContent = "";
  grid.classList.remove("virtual-list", "command-mode");
  grid.classList.toggle("has-multi-select", state.selectedTabIds.size > 0);
  grid.style.minHeight = "";

  const empty = document.createElement("div");
  empty.className = "tab-flow-empty launcher-empty-state";

  const titleEl = document.createElement("div");
  titleEl.className = "launcher-empty-title";
  titleEl.textContent = options.title;
  empty.appendChild(titleEl);

  if (options.hint) {
    const hintEl = document.createElement("div");
    hintEl.className = "launcher-empty-hint";
    hintEl.textContent = options.hint;
    empty.appendChild(hintEl);
  }

  if (options.actionLabel && options.onAction) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "launcher-enable-btn";
    btn.textContent = options.actionLabel;
    btn.addEventListener("click", options.onAction);
    empty.appendChild(btn);
  }

  grid.appendChild(empty);
  syncOverlayDensity(container, grid, 0);
}

interface CapturedGridState {
  gridRect: DOMRect;
  scrollTop: number;
  stateMap: Map<string, { rect: DOMRect; element: HTMLElement }>;
}

// FLIP measures every card twice — once before the rebuild and once after —
// so it costs two forced layouts per render, and renders happen on every
// search keystroke. Past a couple of dozen cards that is more jank than the
// animation is worth, so the grid just cuts to the new layout instead.
const FLIP_MAX_CARDS = 24;

function captureGridState(grid: HTMLElement): CapturedGridState {
  const gridRect = grid.getBoundingClientRect();
  const scrollTop = grid.scrollTop;
  const stateMap = new Map<string, { rect: DOMRect; element: HTMLElement }>();

  // Only capture if grid is not virtual list
  const cards = grid.classList.contains("virtual-list")
    ? []
    : grid.querySelectorAll(".tab-card");

  if (cards.length > 0 && cards.length <= FLIP_MAX_CARDS) {
    cards.forEach((card) => {
      const htmlCard = card as HTMLElement;
      const key = getCardKey(htmlCard);
      if (key) {
        stateMap.set(key, {
          rect: htmlCard.getBoundingClientRect(),
          element: htmlCard,
        });
      }
    });
  }
  
  return { gridRect, scrollTop, stateMap };
}

function applyGridFLIP(
  grid: HTMLElement,
  captured: CapturedGridState,
): void {
  const { gridRect, scrollTop: oldScrollTop, stateMap: firstState } = captured;
  if (firstState.size === 0) return; // Nothing to animate from

  const newCards = grid.querySelectorAll(".tab-card");
  // Bail before the second measurement pass when the list grew past the point
  // where animating it is worth two forced layouts.
  if (newCards.length > FLIP_MAX_CARDS) return;
  const lastState = new Map<string, { rect: DOMRect; element: HTMLElement }>();

  // 1. Capture new positions
  newCards.forEach((card) => {
    const htmlCard = card as HTMLElement;
    const key = getCardKey(htmlCard);
    if (key) {
      lastState.set(key, {
        rect: htmlCard.getBoundingClientRect(),
        element: htmlCard,
      });
    }
  });

  const animatedCards: Array<{
    card: AnimatedHTMLElement;
    dx: number;
    dy: number;
  }> = [];
  const enteringCards: AnimatedHTMLElement[] = [];

  // 2. Invert and prepare entry/FLIP animations
  newCards.forEach((card) => {
    const htmlCard = card as AnimatedHTMLElement;
    const key = getCardKey(htmlCard);
    if (!key) return;

    // Clean up any stale event listeners or styles on the card
    if (htmlCard._onTransitionEnd) {
      htmlCard.removeEventListener("transitionend", htmlCard._onTransitionEnd);
      htmlCard._onTransitionEnd = undefined;
    }
    htmlCard.style.transition = "";
    htmlCard.style.transform = "";
    htmlCard.classList.remove("card-entering", "card-entering-active");

    const first = firstState.get(key);
    if (first) {
      const last = lastState.get(key)!;
      const dx = first.rect.left - last.rect.left;
      const dy = first.rect.top - last.rect.top;

      if (dx !== 0 || dy !== 0) {
        htmlCard.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        htmlCard.style.transition = "none";
        animatedCards.push({ card: htmlCard, dx, dy });
      }
    } else {
      htmlCard.classList.add("card-entering");
      enteringCards.push(htmlCard);
    }
  });

  // 3. Handle exiting cards (removed items)
  firstState.forEach((first, key) => {
    if (!lastState.has(key)) {
      // Clone card to play exit animation
      const clone = first.element.cloneNode(true) as HTMLElement;
      clone.classList.remove("selected"); // Remove selected border to avoid confusion
      clone.classList.add("card-exiting-start");

      const left = first.rect.left - gridRect.left + grid.scrollLeft;
      const top = first.rect.top - gridRect.top + oldScrollTop;

      clone.style.left = `${left}px`;
      clone.style.top = `${top}px`;
      clone.style.width = `${first.rect.width}px`;
      clone.style.height = `${first.rect.height}px`;
      clone.style.margin = "0";

      grid.appendChild(clone);

      // Force layout trigger for clone
      clone.offsetHeight;

      requestAnimationFrame(() => {
        clone.classList.add("card-exiting-active");
      });

      setTimeout(() => {
        clone.remove();
      }, 250); // Matches CSS transition duration
    }
  });

  // 4. Play remaining and entering card transitions
  if (animatedCards.length > 0 || enteringCards.length > 0) {
    // Force layout trigger
    grid.offsetHeight;

    requestAnimationFrame(() => {
      // Play FLIP animations
      animatedCards.forEach(({ card }) => {
        card.style.transition = "transform 0.25s cubic-bezier(0.2, 0, 0, 1)";
        card.style.transform = "";

        const onTransitionEnd = (e: TransitionEvent) => {
          if (e.propertyName === "transform") {
            card.style.transition = "";
            card.removeEventListener("transitionend", onTransitionEnd);
            card._onTransitionEnd = undefined;
          }
        };
        card._onTransitionEnd = onTransitionEnd;
        card.addEventListener("transitionend", onTransitionEnd);
      });

      // Play entering animations
      enteringCards.forEach((card) => {
        card.classList.add("card-entering-active");

        const onTransitionEnd = (e: TransitionEvent) => {
          if (e.propertyName === "opacity" || e.propertyName === "transform") {
            card.classList.remove("card-entering", "card-entering-active");
            card.removeEventListener("transitionend", onTransitionEnd);
            card._onTransitionEnd = undefined;
          }
        };
        card._onTransitionEnd = onTransitionEnd;
        card.addEventListener("transitionend", onTransitionEnd);
      });
    });
  }
}

function createShortcutKeycaps(keys: string[], className: string): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = className;
  keys.forEach((key) => {
    const kbd = document.createElement("kbd");
    kbd.textContent = key;
    wrap.appendChild(kbd);
  });
  return wrap;
}

export function updateCommandSelection(scrollIntoView = true): void {
  const grid = state.domCache.grid;
  if (!grid || !state.commandMode.active) return;

  const items = Array.from(grid.querySelectorAll(".command-item")) as HTMLElement[];
  items.forEach((el) => {
    el.classList.remove("selected");
    el.setAttribute("aria-selected", "false");
  });

  if (items.length === 0) {
    state.domCache.searchBox?.removeAttribute("aria-activedescendant");
    return;
  }

  const clampedIdx = Math.max(
    0,
    Math.min(state.commandMode.selectedIndex, items.length - 1),
  );
  state.commandMode.selectedIndex = clampedIdx;
  const target = items[clampedIdx];
  if (!target) return;

  target.classList.add("selected");
  target.setAttribute("aria-selected", "true");
  if (!target.id) {
    target.id = `tab-flow-command-${clampedIdx}`;
  }
  (state.domCache.searchBox ?? grid).setAttribute(
    "aria-activedescendant",
    target.id,
  );

  if (scrollIntoView) {
    target.scrollIntoView({
      behavior: "auto",
      block: "nearest",
      inline: "nearest",
    });
  }
}

export function renderCommandList(
  commands: ResolvedCommand[],
  hasFilterQuery: boolean,
): void {
  const grid = state.domCache.grid;
  const panelContainer = state.domCache.container;
  if (!grid) return;

  detachVirtualScroll(grid);
  lastVirtualTabsRef = null;
  lastSelectedCardEl = null;
  lastRenderedLayoutSignature = "command";
  grid.textContent = "";
  grid.style.minHeight = "";
  grid.classList.remove("virtual-list", "recent-mode", "search-mode");
  grid.classList.add("command-mode");
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Commands");

  // Keep panel at standard height while in command mode so typing filters
  // never causes the window to jump between compact and standard sizes.
  syncPanelDensity(panelContainer, grid, Math.max(commands.length, 6));

  if (commands.length === 0) {
    const empty = document.createElement("div");
    empty.className = "tab-flow-empty command-empty";

    const title = document.createElement("div");
    title.className = "command-empty-title";
    title.textContent = "No matching commands";

    const hint = document.createElement("div");
    hint.className = "command-empty-hint";
    hint.textContent = "Try searching by action or shortcut, or press Esc to return to tabs";

    empty.appendChild(title);
    empty.appendChild(hint);
    grid.appendChild(empty);
    state.commandMode.selectedIndex = 0;
    state.domCache.searchBox?.removeAttribute("aria-activedescendant");
    return;
  }

  const fragment = document.createDocumentFragment();
  let lastCategory: string | null = null;

  commands.forEach((cmd, index) => {
    if (!hasFilterQuery && cmd.category !== lastCategory) {
      lastCategory = cmd.category;
      const groupHeader = document.createElement("div");
      groupHeader.className = "command-group-label";
      groupHeader.setAttribute("role", "presentation");
      groupHeader.textContent = cmd.categoryLabel;
      fragment.appendChild(groupHeader);
    }

    const row = document.createElement("button");
    row.type = "button";
    row.id = `tab-flow-command-${index}`;
    row.className = "command-item";
    if (!cmd.enabled) row.classList.add("disabled");
    if (cmd.active) row.classList.add("is-active");
    if (cmd.danger) row.classList.add("is-danger");
    row.dataset.commandId = cmd.id;
    row.dataset.commandIndex = String(index);
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", "false");
    row.tabIndex = -1;
    if (!cmd.enabled) {
      row.setAttribute("aria-disabled", "true");
    }

    const iconWrap = document.createElement("span");
    iconWrap.className = "command-item-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    if (cmd.groupColor) {
      const dot = document.createElement("span");
      dot.className = "command-group-dot";
      dot.style.background = cmd.groupColor;
      iconWrap.appendChild(dot);
    } else {
      iconWrap.appendChild(createCommandIcon(cmd.icon));
    }

    const textWrap = document.createElement("span");
    textWrap.className = "command-item-text";

    const titleEl = document.createElement("span");
    titleEl.className = "command-item-title";
    titleEl.textContent = cmd.title;
    textWrap.appendChild(titleEl);

    const secondaryText = !cmd.enabled && cmd.disabledReason
      ? cmd.disabledReason
      : cmd.subtitle;
    if (secondaryText) {
      const subEl = document.createElement("span");
      subEl.className = "command-item-subtitle";
      subEl.textContent = secondaryText;
      textWrap.appendChild(subEl);
    }

    row.appendChild(iconWrap);
    row.appendChild(textWrap);

    const meta = document.createElement("span");
    meta.className = "command-item-meta";

    if (cmd.badge) {
      const badgeEl = document.createElement("span");
      badgeEl.className = "command-item-badge";
      badgeEl.textContent = cmd.badge;
      meta.appendChild(badgeEl);
    }

    if (cmd.shortcut && cmd.shortcut.length > 0) {
      meta.appendChild(createShortcutKeycaps(cmd.shortcut, "shortcut-keys"));
    }

    if (meta.childElementCount > 0) {
      row.appendChild(meta);
    }

    fragment.appendChild(row);
  });

  grid.appendChild(fragment);
  grid.scrollTop = 0;
  updateCommandSelection(false);
}

export function renderShortcutsPopoverShell(
  popoverEl: HTMLElement,
  targetTab: Tab | null,
): { listEl: HTMLElement; searchInput: HTMLInputElement } {
  popoverEl.textContent = "";

  const header = document.createElement("div");
  header.className = "shortcuts-header";

  const titleGroup = document.createElement("div");
  titleGroup.className = "shortcuts-title-group";

  if (targetTab && typeof targetTab.id === "number" && targetTab.id >= 0) {
    const favUrl = getFaviconUrl(targetTab.url, targetTab.favIconUrl, 16);
    if (favUrl) {
      const fav = document.createElement("img");
      fav.className = "shortcuts-target-favicon";
      fav.src = favUrl;
      fav.alt = "";
      fav.onerror = () => {
        fav.style.display = "none";
      };
      titleGroup.appendChild(fav);
    }
  }

  const title = document.createElement("h2");
  title.className = "shortcuts-title";
  title.id = "tab-flow-shortcuts-title";
  title.textContent =
    targetTab && typeof targetTab.id === "number" && targetTab.id >= 0
      ? (targetTab.title || targetTab.url || "Selected Tab").trim()
      : "Shortcuts & Actions";

  titleGroup.appendChild(title);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "shortcuts-close-btn";
  closeBtn.dataset.action = "close-shortcuts";
  closeBtn.title = "Close (Esc)";
  closeBtn.setAttribute("aria-label", "Close shortcuts");
  closeBtn.appendChild(createCloseIcon());

  header.appendChild(titleGroup);
  header.appendChild(closeBtn);
  popoverEl.appendChild(header);

  const listEl = document.createElement("div");
  listEl.id = "tab-flow-shortcuts-list";
  listEl.className = "shortcuts-list-scroll";
  listEl.setAttribute("role", "listbox");
  listEl.setAttribute("aria-label", "Shortcuts and actions");
  popoverEl.appendChild(listEl);

  const searchBar = document.createElement("div");
  searchBar.className = "shortcuts-search-bar";

  const searchInput = document.createElement("input");
  searchInput.type = "text";
  searchInput.className = "shortcuts-search";
  searchInput.placeholder = "Search for actions...";
  searchInput.autocomplete = "off";
  searchInput.setAttribute("aria-label", "Search shortcuts and actions");
  searchInput.setAttribute("aria-controls", listEl.id);

  searchBar.appendChild(searchInput);
  popoverEl.appendChild(searchBar);

  return { listEl, searchInput };
}

export function updateShortcutsSelection(scrollIntoView = true): void {
  const listEl = state.domCache.shortcutsList;
  const searchInput = state.domCache.shortcutsSearch;
  if (!listEl || !state.shortcutsOpen) return;

  const rows = Array.from(
    listEl.querySelectorAll(".shortcut-row[data-shortcut-index]"),
  ) as HTMLElement[];
  rows.forEach((el) => {
    el.classList.remove("selected");
    el.setAttribute("aria-selected", "false");
  });

  if (state.shortcutsSelectedIndex < 0 || rows.length === 0) {
    searchInput?.removeAttribute("aria-activedescendant");
    return;
  }

  const target = listEl.querySelector(
    `.shortcut-row[data-shortcut-index="${state.shortcutsSelectedIndex}"]`,
  ) as HTMLElement | null;
  if (!target) {
    searchInput?.removeAttribute("aria-activedescendant");
    return;
  }

  target.classList.add("selected");
  target.setAttribute("aria-selected", "true");
  if (!target.id) {
    target.id = `tab-flow-shortcut-item-${state.shortcutsSelectedIndex}`;
  }
  searchInput?.setAttribute("aria-activedescendant", target.id);

  if (scrollIntoView) {
    target.scrollIntoView({
      behavior: "auto",
      block: "nearest",
      inline: "nearest",
    });
  }
}

export function renderShortcutsPopoverList(
  listEl: HTMLElement,
  commands: ResolvedCommand[],
  hasQuery: boolean,
): void {
  listEl.textContent = "";

  if (commands.length === 0) {
    const empty = document.createElement("div");
    empty.className = "shortcuts-empty";
    empty.textContent = "No matching shortcuts or actions";
    listEl.appendChild(empty);
    state.shortcutsSelectedIndex = -1;
    updateShortcutsSelection(false);
    return;
  }

  const fragment = document.createDocumentFragment();
  let lastCategory: string | null = null;

  commands.forEach((item, index) => {
    if (!hasQuery && lastCategory !== null && item.category !== lastCategory) {
      const divider = document.createElement("div");
      divider.className = "shortcuts-divider";
      divider.setAttribute("role", "separator");
      fragment.appendChild(divider);
    }
    lastCategory = item.category;

    const isInteractive = !item.isReferenceOnly;
    const row = document.createElement(isInteractive ? "button" : "div");
    row.id = `tab-flow-shortcut-item-${index}`;
    row.classList.add("shortcut-row");

    if (row instanceof HTMLButtonElement) {
      row.type = "button";
      row.tabIndex = -1;
      row.dataset.commandId = item.id;
      row.dataset.shortcutIndex = String(index);
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      if (!item.enabled) {
        row.classList.add("disabled");
        row.setAttribute("aria-disabled", "true");
        if (item.disabledReason) {
          row.title = item.disabledReason;
        }
      }
    } else {
      row.classList.add("reference-only");
    }

    if (item.danger && item.enabled) row.classList.add("is-danger");

    const left = document.createElement("span");
    left.className = "shortcut-row-label";

    const iconWrap = document.createElement("span");
    iconWrap.className = "shortcut-row-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    if (item.groupColor) {
      const dot = document.createElement("span");
      dot.className = "command-group-dot";
      dot.style.background = item.groupColor;
      iconWrap.appendChild(dot);
    } else {
      iconWrap.appendChild(createCommandIcon(item.icon));
    }

    const labelText = document.createElement("span");
    labelText.className = "shortcut-row-title";
    labelText.textContent = item.title;

    left.appendChild(iconWrap);
    left.appendChild(labelText);
    row.appendChild(left);

    const right = document.createElement("span");
    right.className = "shortcut-row-meta";

    if (item.badge) {
      const badge = document.createElement("span");
      badge.className = "shortcut-row-badge";
      badge.textContent = item.badge;
      right.appendChild(badge);
    }

    if (item.shortcut && item.shortcut.length > 0) {
      right.appendChild(createShortcutKeycaps(item.shortcut, "shortcut-keys"));
    }

    if (right.childElementCount > 0) {
      row.appendChild(right);
    }

    fragment.appendChild(row);
  });

  listEl.appendChild(fragment);
  listEl.scrollTop = 0;

  // Select the first runnable action automatically
  const firstRunnable = commands.findIndex(
    (cmd) => cmd.enabled && !cmd.isReferenceOnly,
  );
  state.shortcutsSelectedIndex = firstRunnable;
  updateShortcutsSelection(false);
}

