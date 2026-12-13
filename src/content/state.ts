// Import shared types for local use and re-export (single source of truth)
import type { Tab, Group, WindowInfo } from "../shared/types";
import type { ResolvedCommand } from "./input/commands";
import type { WindowScope } from "./input/tab-filter";
export type { Tab, Group, WindowInfo } from "../shared/types";
export type { WindowScope } from "./input/tab-filter";

export interface State {
  overlay: HTMLElement | null;
  allTabs: Tab[];
  currentTabs: Tab[];
  activeTabs: Tab[];
  filteredTabs: Tab[];
  windows: WindowInfo[];
  currentWindowId: number | null;
  activeTabId: number | null;
  windowScope: WindowScope;
  selectedIndex: number;
  isOverlayVisible: boolean;
  isQuickSwitchVisible: boolean;
  quickSwitchTabs: Tab[];
  viewMode: "active" | "recent";
  mediaFilterActive: boolean;
  duplicatesFilterActive: boolean;
  selectedGroupId: number | null;
  recentItems: Tab[];
  groups: Group[];
  host: HTMLElement | null;
  shadowRoot: ShadowRoot | null;
  styleElement: HTMLStyleElement | null;
  lastFullscreenElement: HTMLElement | null; // Track fullscreen element before overlay
  domCache: {
    grid: HTMLElement | null;
    searchBox: HTMLInputElement | null;
    container: HTMLElement | null;
    searchWrap: HTMLElement | null;
    searchRow?: HTMLElement | null;
    searchIcon?: HTMLElement | null;
    sectionTitle?: HTMLElement | null;
    tabHint?: HTMLElement | null;
    groupsBar?: HTMLElement | null;
    commandTargetChip?: HTMLElement | null;
    windowBar?: HTMLElement | null;
    mediaBar?: HTMLElement | null;
    duplicatesBar?: HTMLElement | null;
    noticeBar?: HTMLElement | null;
    commandPaletteBtn?: HTMLButtonElement | null;
    shortcutsScrim?: HTMLElement | null;
    shortcutsPopover?: HTMLElement | null;
    shortcutsList?: HTMLElement | null;
    shortcutsSearch?: HTMLInputElement | null;
  };
  virtualScroll: {
    startIndex: number;
    endIndex: number;
    visibleCount: number;
    bufferCount: number;
  };
  lastKeyTime: number;
  keyThrottleMs: number;
  resizeObserver: ResizeObserver | null;
  intersectionObserver: IntersectionObserver | null;
  focusInterval: number | null; // Use number for window.setInterval
  closeTimeout: ReturnType<typeof setTimeout> | null;
  isClosing: boolean;
  pageLock: {
    bodyPointerEvents: string;
    bodyUserSelect: string;
    bodyInert: boolean;
  } | null;
  history: {
    active: boolean;
    backEls: HTMLElement[];
    forwardEls: HTMLElement[];
    column: "back" | "forward";
    index: number;
  };
  webSearch: {
    active: boolean;
  };
  launcherSearch: {
    active: boolean;
    mode: "fallback" | "prefix";
    query: string;
    enabled: boolean | null;
    loading: boolean;
    requestSeq: number;
    results: Tab[];
  };
  shortcutsOpen: boolean;
  shortcutsCommands: ResolvedCommand[];
  shortcutsSelectedIndex: number;
  commandMode: {
    active: boolean;
    targetTabId: number | null;
    commands: ResolvedCommand[];
    selectedIndex: number;
  };
}

export const state: State = {
  overlay: null,
  allTabs: [],
  currentTabs: [],
  activeTabs: [],
  filteredTabs: [],
  windows: [],
  currentWindowId: null,
  activeTabId: null,
  windowScope: "all",
  selectedIndex: 0,
  isOverlayVisible: false,
  isQuickSwitchVisible: false,
  quickSwitchTabs: [],
  viewMode: "active",
  mediaFilterActive: false,
  duplicatesFilterActive: false,
  selectedGroupId: null,
  recentItems: [],
  groups: [],
  host: null,
  shadowRoot: null,
  styleElement: null,
  lastFullscreenElement: null,

  // DOM cache
  domCache: {
    grid: null,
    searchBox: null,
    container: null,
    searchWrap: null,
    searchRow: null,
    searchIcon: null,
    sectionTitle: null,
    tabHint: null,
    groupsBar: null,
    commandTargetChip: null,
    windowBar: null,
    mediaBar: null,
    duplicatesBar: null,
    noticeBar: null,
    commandPaletteBtn: null,
    shortcutsScrim: null,
    shortcutsPopover: null,
    shortcutsList: null,
    shortcutsSearch: null,
  },

  // Virtual scrolling - optimized for 100+ tabs
  virtualScroll: {
    startIndex: 0,
    endIndex: 0,
    visibleCount: 30, // Increased for smoother scrolling
    bufferCount: 10, // Increased buffer for better scroll experience
  },

  // Performance
  lastKeyTime: 0,
  keyThrottleMs: 16,
  resizeObserver: null,
  intersectionObserver: null,
  focusInterval: null,
  closeTimeout: null,
  isClosing: false,

  // Page interaction lock (restores on close)
  pageLock: null,

  // History view selection state
  history: {
    active: false,
    backEls: [],
    forwardEls: [],
    column: "back",
    index: 0,
  },

  // Web search mode (entered via Tab)
  webSearch: {
    active: false,
  },

  // Optional Bookmarks & History launcher search (fallback on 0 matches or '@' prefix)
  launcherSearch: {
    active: false,
    mode: "fallback",
    query: "",
    enabled: null,
    loading: false,
    requestSeq: 0,
    results: [],
  },

  // Shortcut cheat-sheet popover (?) and command palette mode (>)
  shortcutsOpen: false,
  shortcutsCommands: [],
  shortcutsSelectedIndex: 0,
  commandMode: {
    active: false,
    targetTabId: null,
    commands: [],
    selectedIndex: 0,
  },
};
