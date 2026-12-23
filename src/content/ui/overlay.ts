import { state, type Group, type Tab, type WindowInfo } from "../state";
import {
  clearMultiSelection,
  closeDuplicateTabs,
  closeOverlay,
  closeSelectedTabs,
  getCachedLayoutViewMode,
  groupSelectedTabs,
  moveSelectedTabsToNewWindow,
  openOptionsPageAndClose,
  pauseAllMediaTabs,
  selectAllVisibleTabs,
  setLayoutViewMode,
  setViewMode,
  setWindowScope,
  syncLayoutViewUI,
  toggleDuplicatesFilter,
  toggleGroupFilter,
  toggleMediaFilter,
  toggleMuteAllMediaTabs,
  toggleMuteSelectedTabs,
  togglePinSelectedTabs,
} from "../actions";
import {
  closeShortcutsPopover,
  enterCommandMode,
  executeCommandById,
  refreshShortcutsPopoverList,
  resetCommandModeState,
  setSearchRefreshHandler,
  syncCommandModeChrome,
  toggleShortcutsPopover,
} from "../input/command-controller";
import type { CommandId } from "../input/commands";
import { getInitialSelectedIndex, getScopedTabs } from "../input/tab-filter";
import { applyPanelStyleContract } from "./panel-layout";
import {
  applyThemeAttribute,
  subscribeThemePreference,
  syncThemeToggleButton,
  toggleThemePreference,
} from "../../shared/theme";
import { tabFlowViewMode } from "../../shared/view-mode";
import { createSmartSearchHandler, handleSearch } from "../input/search";
import {
  handleGridClick,
  handleKeyDown,
  handleKeyUp,
  handleSearchKeydown,
} from "../input/keyboard";
import { createCommandIcon } from "./icons";
import { renderTabs, setHistoryCloseHandler } from "./rendering";
import {
  createFocusGuard,
  createKbd,
  createTopLayerOverlay,
  ensureHostMountedAbovePage,
  ensureShadowRoot,
  showOverlayInTopLayer,
} from "./shadow-host";
import { hideOverlayNotice, syncAllToolbars } from "./toolbars";
import { closeQuickSwitch } from "./quick-switch";
import * as focus from "../input/focus";

let unsubscribeOverlayTheme: (() => void) | null = null;
let unsubscribeOverlayViewMode: (() => void) | null = null;

export function createOverlay(): void {
  if (
    state.overlay &&
    state.overlay.isConnected &&
    state.shadowRoot?.contains(state.overlay)
  ) {
    return;
  }

  unsubscribeOverlayTheme?.();
  unsubscribeOverlayTheme = null;
  unsubscribeOverlayViewMode?.();
  unsubscribeOverlayViewMode = null;

  setHistoryCloseHandler(closeOverlay);
  setSearchRefreshHandler(handleSearch);
  unsubscribeOverlayViewMode = tabFlowViewMode.subscribe(syncLayoutViewUI);

  const shadowRoot = ensureShadowRoot();
  if (!shadowRoot) {
    return;
  }

  const overlay = createTopLayerOverlay(
    "visual-tab-flow-overlay",
    "tab-flow-overlay",
    closeOverlay,
  );

  const backdrop = document.createElement("div");
  backdrop.className = "tab-flow-backdrop";
  overlay.appendChild(backdrop);

  const container = document.createElement("div");
  container.className = "tab-flow-container";
  container.setAttribute("role", "dialog");
  container.setAttribute("aria-modal", "true");
  applyPanelStyleContract(overlay, container);

  const searchRow = document.createElement("div");
  searchRow.className = "tab-flow-search-row";

  const searchWrap = document.createElement("div");
  searchWrap.className = "tab-flow-search-wrap";

  const searchBox = document.createElement("input");
  searchBox.type = "text";
  searchBox.className = "tab-flow-search";
  searchBox.placeholder = "Search tabs by title or URL...";
  searchBox.autocomplete = "off";
  searchBox.setAttribute("aria-label", "Search tabs");
  searchBox.setAttribute("aria-controls", "tab-flow-grid");

  const searchIcon = document.createElement("div");
  searchIcon.className = "search-icon";
  const initialSearchSvg = createCommandIcon("search");
  initialSearchSvg.setAttribute("width", "20");
  initialSearchSvg.setAttribute("height", "20");
  searchIcon.appendChild(initialSearchSvg);

  const tabHint = document.createElement("div");
  tabHint.className = "search-tab-hint";
  tabHint.id = "tab-flow-search-hint";
  tabHint.appendChild(createKbd("Tab"));
  tabHint.appendChild(document.createTextNode(" Search Google"));
  searchBox.setAttribute("aria-describedby", tabHint.id);

  searchWrap.appendChild(searchIcon);
  searchWrap.appendChild(searchBox);
  searchWrap.appendChild(tabHint);
  searchRow.appendChild(searchWrap);
  container.appendChild(searchRow);

  const sectionHeader = document.createElement("div");
  sectionHeader.className = "tab-flow-section-header";

  const sectionTitle = document.createElement("span");
  sectionTitle.className = "tab-flow-section-title";
  sectionTitle.textContent = "Opened Tabs";
  sectionTitle.id = "tab-flow-title";

  const groupsBar = document.createElement("div");
  groupsBar.className = "tab-flow-groups-bar hidden";
  groupsBar.setAttribute("role", "group");
  groupsBar.setAttribute("aria-label", "Filter by tab group");

  const commandTargetChip = document.createElement("div");
  commandTargetChip.className = "command-target-chip hidden";

  sectionHeader.appendChild(sectionTitle);
  sectionHeader.appendChild(groupsBar);
  sectionHeader.appendChild(commandTargetChip);
  container.appendChild(sectionHeader);

  const currentView = getCachedLayoutViewMode();

  const grid = document.createElement("div");
  grid.className = `tab-flow-grid ${currentView === "list" ? "list-view" : ""}`;
  grid.id = "tab-flow-grid";
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Open tabs");
  container.appendChild(grid);

  const bulkBar = document.createElement("div");
  bulkBar.className = "tab-flow-bulk-bar hidden";
  bulkBar.setAttribute("role", "toolbar");
  bulkBar.setAttribute("aria-label", "Bulk tab actions");
  container.appendChild(bulkBar);

  const noticeBar = document.createElement("div");
  noticeBar.className = "tab-flow-notice hidden";
  noticeBar.setAttribute("role", "status");
  noticeBar.setAttribute("aria-live", "polite");
  container.appendChild(noticeBar);

  const footerBar = document.createElement("div");
  footerBar.className = "tab-flow-footer";
  footerBar.id = "tab-flow-footer";

  const footerLeft = document.createElement("div");
  footerLeft.className = "tab-flow-footer-left";

  const windowBar = document.createElement("div");
  windowBar.className = "tab-flow-window-bar hidden";
  windowBar.setAttribute("role", "group");
  windowBar.setAttribute("aria-label", "Filter by window");

  const mediaBar = document.createElement("div");
  mediaBar.className = "tab-flow-media-bar hidden";

  const duplicatesBar = document.createElement("div");
  duplicatesBar.className = "tab-flow-duplicates-bar hidden";
  duplicatesBar.setAttribute("role", "group");
  duplicatesBar.setAttribute("aria-label", "Duplicate tabs");

  footerLeft.appendChild(windowBar);
  footerLeft.appendChild(mediaBar);
  footerLeft.appendChild(duplicatesBar);

  const footerRight = document.createElement("div");
  footerRight.className = "tab-flow-footer-right";

  const viewToggle = document.createElement("div");
  viewToggle.className = "tab-flow-view-toggle";

  const gridViewBtn = document.createElement("button");
  gridViewBtn.type = "button";
  gridViewBtn.className = `view-toggle-btn ${currentView === "grid" ? "active" : ""}`;
  gridViewBtn.dataset.view = "grid";
  gridViewBtn.title = "Grid View";
  gridViewBtn.setAttribute("aria-label", "Grid view");
  gridViewBtn.setAttribute("aria-pressed", String(currentView === "grid"));
  gridViewBtn.appendChild(createCommandIcon("grid"));

  const listViewBtn = document.createElement("button");
  listViewBtn.type = "button";
  listViewBtn.className = `view-toggle-btn ${currentView === "list" ? "active" : ""}`;
  listViewBtn.dataset.view = "list";
  listViewBtn.title = "List View";
  listViewBtn.setAttribute("aria-label", "List view");
  listViewBtn.setAttribute("aria-pressed", String(currentView === "list"));
  listViewBtn.appendChild(createCommandIcon("list"));

  viewToggle.appendChild(gridViewBtn);
  viewToggle.appendChild(listViewBtn);

  const commandPaletteBtn = document.createElement("button");
  commandPaletteBtn.type = "button";
  commandPaletteBtn.className = "footer-help-btn";
  commandPaletteBtn.dataset.action = "open-command-palette";
  commandPaletteBtn.title = "Shortcuts (?) or Command Palette (>)";
  commandPaletteBtn.setAttribute("aria-label", "Shortcuts and commands");
  commandPaletteBtn.setAttribute("aria-expanded", "false");
  commandPaletteBtn.setAttribute("aria-controls", "tab-flow-shortcuts-popover");
  commandPaletteBtn.appendChild(createKbd("?"));
  const helpLabel = document.createElement("span");
  helpLabel.textContent = "Shortcuts";
  commandPaletteBtn.appendChild(helpLabel);

  const themeToggleBtn = document.createElement("button");
  themeToggleBtn.type = "button";
  themeToggleBtn.className = "theme-toggle-btn";
  themeToggleBtn.dataset.action = "toggle-theme";
  syncThemeToggleButton(themeToggleBtn);

  const settingsBtn = document.createElement("button");
  settingsBtn.type = "button";
  settingsBtn.className = "settings-toggle-btn";
  settingsBtn.dataset.action = "open-settings";
  settingsBtn.title = "Settings & optional permissions";
  settingsBtn.setAttribute("aria-label", "Open settings");
  settingsBtn.appendChild(createCommandIcon("settings"));

  footerRight.appendChild(commandPaletteBtn);
  footerRight.appendChild(themeToggleBtn);
  footerRight.appendChild(settingsBtn);
  footerRight.appendChild(viewToggle);

  footerBar.appendChild(footerLeft);
  footerBar.appendChild(footerRight);
  container.appendChild(footerBar);

  const shortcutsScrim = document.createElement("div");
  shortcutsScrim.className = "shortcuts-scrim";
  shortcutsScrim.setAttribute("aria-hidden", "true");

  const shortcutsPopover = document.createElement("div");
  shortcutsPopover.id = "tab-flow-shortcuts-popover";
  shortcutsPopover.className = "shortcuts-popover";
  shortcutsPopover.setAttribute("role", "dialog");
  shortcutsPopover.setAttribute("aria-labelledby", "tab-flow-shortcuts-title");
  shortcutsPopover.setAttribute("aria-hidden", "true");

  container.appendChild(shortcutsScrim);
  container.appendChild(shortcutsPopover);

  container.setAttribute("aria-labelledby", sectionTitle.id);
  container.setAttribute("aria-describedby", footerBar.id);

  const focusActiveInput = () => {
    const target = state.shortcutsOpen
      ? (state.domCache.shortcutsSearch ?? searchBox)
      : searchBox;
    target.focus();
  };
  const focusStart = createFocusGuard(focusActiveInput);
  const focusEnd = createFocusGuard(focusActiveInput);
  container.prepend(focusStart);
  container.appendChild(focusEnd);

  overlay.appendChild(container);

  searchBox.addEventListener("input", createSmartSearchHandler());
  searchBox.addEventListener("keydown", handleSearchKeydown);
  backdrop.addEventListener("click", closeOverlay);
  grid.addEventListener("click", handleGridClick);

  groupsBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".group-filter-btn",
    ) as HTMLButtonElement | null;
    if (!btn) return;
    const groupId = Number.parseInt(btn.dataset.groupId || "", 10);
    if (!Number.isNaN(groupId)) {
      toggleGroupFilter(groupId);
    }
  });

  const attachHorizontalWheel = (
    hostEl: HTMLElement,
    getScrollTarget: () => HTMLElement | null,
  ) => {
    hostEl.addEventListener(
      "wheel",
      (e) => {
        const scrollTarget = getScrollTarget();
        if (!scrollTarget || scrollTarget.scrollWidth <= scrollTarget.clientWidth) {
          return;
        }
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          scrollTarget.scrollLeft += e.deltaY;
        }
      },
      { passive: false },
    );
  };

  attachHorizontalWheel(groupsBar, () => groupsBar);
  attachHorizontalWheel(
    windowBar,
    () => windowBar.querySelector(".window-pills") as HTMLElement | null,
  );

  windowBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".window-scope-btn",
    ) as HTMLButtonElement | null;
    if (!btn) return;
    const rawScope = btn.dataset.windowScope;
    if (!rawScope) return;
    if (rawScope === "all") {
      setWindowScope("all");
    } else {
      const parsedId = Number.parseInt(rawScope, 10);
      if (!Number.isNaN(parsedId)) {
        setWindowScope(parsedId);
      }
    }
  });

  mediaBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".media-toolbar-btn",
    ) as HTMLButtonElement | null;
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "toggle-media-filter") {
      toggleMediaFilter();
    } else if (action === "pause-all-media") {
      pauseAllMediaTabs();
    } else if (action === "mute-all-media") {
      toggleMuteAllMediaTabs();
    }
  });

  duplicatesBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      "button[data-action]",
    ) as HTMLButtonElement | null;
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "toggle-duplicates-filter") {
      toggleDuplicatesFilter();
    } else if (action === "close-duplicates") {
      closeDuplicateTabs();
    }
  });

  viewToggle.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".view-toggle-btn",
    ) as HTMLButtonElement | null;
    if (!btn) return;
    const view = btn.dataset.view as "grid" | "list" | undefined;
    if (view === "grid" || view === "list") {
      setLayoutViewMode(view);
    }
  });

  bulkBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      "button[data-bulk-action]",
    ) as HTMLButtonElement | null;
    if (!btn) return;
    switch (btn.dataset.bulkAction) {
      case "select-all":
        selectAllVisibleTabs();
        searchBox.focus();
        break;
      case "clear":
        clearMultiSelection();
        searchBox.focus();
        break;
      case "close":
        closeSelectedTabs();
        break;
      case "group":
        groupSelectedTabs();
        break;
      case "pin":
        togglePinSelectedTabs();
        break;
      case "mute":
        toggleMuteSelectedTabs();
        break;
      case "move-window":
        moveSelectedTabsToNewWindow();
        break;
    }
  });

  themeToggleBtn.addEventListener("click", () => {
    toggleThemePreference();
    searchBox.focus();
  });

  settingsBtn.addEventListener("click", () => {
    openOptionsPageAndClose();
  });

  unsubscribeOverlayTheme = subscribeThemePreference((pref) => {
    applyThemeAttribute(overlay, pref);
    syncThemeToggleButton(themeToggleBtn);
  });

  commandPaletteBtn.addEventListener("click", () => {
    toggleShortcutsPopover();
  });

  shortcutsScrim.addEventListener("click", () => {
    closeShortcutsPopover({ restoreFocus: true });
  });

  shortcutsPopover.addEventListener("input", (e) => {
    const target = e.target;
    if (
      target instanceof HTMLInputElement &&
      target.classList.contains("shortcuts-search")
    ) {
      refreshShortcutsPopoverList(target.value);
    }
  });

  shortcutsPopover.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const actionBtn = target.closest("[data-action]") as HTMLElement | null;
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      if (action === "close-shortcuts") {
        closeShortcutsPopover({ restoreFocus: true });
        return;
      }
      if (action === "enter-command-mode") {
        enterCommandMode(">");
        return;
      }
    }

    const commandBtn = target.closest(
      "button[data-command-id]",
    ) as HTMLButtonElement | null;
    if (!commandBtn) {
      if (target !== state.domCache.shortcutsSearch) {
        state.domCache.shortcutsSearch?.focus();
      }
      return;
    }
    if (commandBtn.getAttribute("aria-disabled") === "true") {
      state.domCache.shortcutsSearch?.focus();
      return;
    }

    const commandId = commandBtn.dataset.commandId as CommandId | undefined;
    if (commandId) {
      executeCommandById(commandId);
    }
  });

  state.overlay = overlay;
  state.domCache = {
    grid,
    searchBox,
    container,
    searchWrap,
    searchRow,
    searchIcon,
    sectionTitle,
    tabHint,
    groupsBar,
    commandTargetChip,
    windowBar,
    mediaBar,
    duplicatesBar,
    bulkBar,
    noticeBar,
    commandPaletteBtn,
    shortcutsScrim,
    shortcutsPopover,
    shortcutsList: null,
    shortcutsSearch: null,
  };

  shadowRoot.appendChild(overlay);
}

export function showTabFlow(
  tabs: Tab[],
  activeTabId: number | null | undefined,
  groups: Group[] = [],
  windowContext: {
    currentWindowId?: number | null;
    windows?: WindowInfo[];
  } = {},
): void {
  if (state.isOverlayVisible && !state.isClosing) return;

  // Never allow both overlays on screen together.
  if (state.isQuickSwitchVisible) {
    closeQuickSwitch();
  }

  state.isClosing = false;
  state.isOverlayVisible = true;
  state.overlaySessionId += 1;

  // Always open fresh (do not persist last used modes)
  state.webSearch.active = false;
  state.launcherSearch.active = false;
  state.launcherSearch.mode = "fallback";
  state.launcherSearch.query = "";
  state.launcherSearch.enabled = null;
  state.launcherSearch.loading = false;
  state.launcherSearch.requestSeq += 1;
  state.launcherSearch.results = [];
  state.history.active = false;
  state.mediaFilterActive = false;
  state.duplicatesFilterActive = false;
  state.selectedGroupId = null;
  state.windowScope = "all";
  state.selectedTabIds.clear();
  state.selectionAnchorTabId = null;
  state.shortcutsOpen = false;
  resetCommandModeState();

  createOverlay();
  closeShortcutsPopover({ restoreFocus: false });
  syncCommandModeChrome(false, null);
  hideOverlayNotice();

  if (!state.overlay) {
    state.isOverlayVisible = false;
    return;
  }

  ensureHostMountedAbovePage();
  showOverlayInTopLayer(state.overlay);

  const resolvedCurrentWindowId =
    typeof windowContext.currentWindowId === "number"
      ? windowContext.currentWindowId
      : (tabs.find((tab) => tab.id === activeTabId)?.windowId ?? null);

  state.allTabs = tabs;
  state.currentWindowId = resolvedCurrentWindowId;
  state.activeTabId = typeof activeTabId === "number" ? activeTabId : null;
  state.windows = Array.isArray(windowContext.windows)
    ? windowContext.windows
    : [];
  state.activeTabs = getScopedTabs(tabs, state.windowScope);
  state.currentTabs = state.activeTabs;
  state.groups = groups;
  state.filteredTabs = state.activeTabs;
  setViewMode("active");
  syncAllToolbars();

  if (state.domCache?.grid) {
    state.domCache.grid.classList.remove("search-mode", "recent-mode");
  }

  state.selectedIndex = getInitialSelectedIndex(state.filteredTabs, activeTabId);
  renderTabs(state.filteredTabs);

  focus.lockPageInteraction();
  focus.blurPageElements();
  if (state.domCache.searchBox) {
    state.domCache.searchBox.value = "";
    state.domCache.searchBox.focus();
  }

  if (state.domCache.grid) {
    state.domCache.grid.scrollTop = 0;
  }

  document.addEventListener("keydown", handleKeyDown, true);
  document.addEventListener("keyup", handleKeyUp, true);
  document.addEventListener("focus", focus.handleGlobalFocus, true);
  document.addEventListener("focusin", focus.handleGlobalFocusIn, true);
  document.addEventListener("keydown", focus.handleGlobalKeydown, true);
  document.addEventListener("keypress", focus.handleGlobalKeydown, true);
  document.addEventListener("keyup", focus.handleGlobalKeydown, true);
  document.addEventListener("input", focus.handleGlobalInput, true);
  document.addEventListener("beforeinput", focus.handleGlobalInput, true);
  document.addEventListener("textInput", focus.handleGlobalInput, true);
  document.addEventListener("click", focus.handleGlobalClick, true);
  document.addEventListener("mousedown", focus.handleGlobalClick, true);
  document.addEventListener("compositionstart", focus.handleGlobalComposition, true);
  document.addEventListener("compositionupdate", focus.handleGlobalComposition, true);
  document.addEventListener("compositionend", focus.handleGlobalComposition, true);
}
