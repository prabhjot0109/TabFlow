type ReleasableTabPayloadState = {
  allTabs?: unknown[];
  currentTabs: unknown[];
  activeTabs: unknown[];
  filteredTabs: unknown[];
  quickSwitchTabs: unknown[];
  recentItems: unknown[];
  groups: unknown[];
  windows?: unknown[];
  currentWindowId?: number | null;
  activeTabId?: number | null;
  windowScope?: "all" | number;
  selectedIndex: number;
  selectedTabIds?: Set<number>;
  selectionAnchorTabId?: number | null;
  history: {
    active: boolean;
    backEls: unknown[];
    forwardEls: unknown[];
    column: "back" | "forward";
    index: number;
  };
  webSearch: {
    active: boolean;
  };
  launcherSearch?: {
    active: boolean;
    mode: "fallback" | "prefix";
    query: string;
    enabled: boolean | null;
    loading: boolean;
    requestSeq: number;
    results: unknown[];
  };
  shortcutsOpen?: boolean;
  shortcutsCommands?: unknown[];
  shortcutsSelectedIndex?: number;
  commandMode?: {
    active: boolean;
    targetTabId: number | null;
    commands: unknown[];
    selectedIndex: number;
  };
};

export function releaseTabPayloadState(state: ReleasableTabPayloadState): void {
  if ("allTabs" in state) state.allTabs = [];
  state.currentTabs = [];
  state.activeTabs = [];
  state.filteredTabs = [];
  state.quickSwitchTabs = [];
  state.recentItems = [];
  state.groups = [];
  if ("windows" in state) state.windows = [];
  if ("currentWindowId" in state) state.currentWindowId = null;
  if ("activeTabId" in state) state.activeTabId = null;
  if ("windowScope" in state) state.windowScope = "all";
  state.selectedIndex = 0;
  if ("selectedTabIds" in state && state.selectedTabIds) {
    state.selectedTabIds.clear();
  }
  if ("selectionAnchorTabId" in state) {
    state.selectionAnchorTabId = null;
  }

  state.history.active = false;
  state.history.backEls = [];
  state.history.forwardEls = [];
  state.history.column = "back";
  state.history.index = 0;

  state.webSearch.active = false;

  if ("launcherSearch" in state && state.launcherSearch) {
    state.launcherSearch.active = false;
    state.launcherSearch.mode = "fallback";
    state.launcherSearch.query = "";
    state.launcherSearch.enabled = null;
    state.launcherSearch.loading = false;
    state.launcherSearch.requestSeq += 1;
    state.launcherSearch.results = [];
  }

  if ("shortcutsOpen" in state) state.shortcutsOpen = false;
  if ("shortcutsCommands" in state) state.shortcutsCommands = [];
  if ("shortcutsSelectedIndex" in state) state.shortcutsSelectedIndex = 0;
  if ("commandMode" in state && state.commandMode) {
    state.commandMode.active = false;
    state.commandMode.targetTabId = null;
    state.commandMode.commands = [];
    state.commandMode.selectedIndex = 0;
  }
}
