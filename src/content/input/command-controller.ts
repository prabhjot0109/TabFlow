import { state, type Tab } from "../state";
import {
  clearAllFiltersAction,
  closeDuplicateTabs,
  closeTab,
  controlTabMedia,
  copyTabUrl,
  createGroup,
  cycleWindowScopeAction,
  discardTab,
  duplicateTab,
  getCachedLayoutViewMode,
  openOptionsPageAndClose,
  pauseAllMediaTabs,
  sleepInactiveTabs,
  switchToActive,
  switchToRecent,
  switchToTab,
  toggleDuplicatesFilter,
  toggleGroupFilter,
  toggleLayoutViewMode,
  toggleMediaFilter,
  toggleMute,
  toggleMuteAllMediaTabs,
  togglePin,
  togglePlayPause,
} from "../actions";
import {
  buildCommands,
  filterCommands,
  filterPopoverCommands,
  type CommandContext,
  type CommandId,
  type ResolvedCommand,
} from "./commands";
import { getScopedTabs } from "./tab-filter";
import { createCommandIcon, createCommandPromptIcon } from "../ui/icons";
import { syncPanelDensity } from "../ui/panel-layout";
import {
  getFaviconUrl,
  renderCommandList,
  renderShortcutsPopoverList,
  renderShortcutsPopoverShell,
  renderTabs,
  updateShortcutsSelection,
} from "../ui/rendering";
import { getActiveSectionTitle, syncAllToolbars } from "../ui/toolbars";

let searchRefreshHandler: ((e: Event) => void) | null = null;

export function setSearchRefreshHandler(handler: ((e: Event) => void) | null): void {
  searchRefreshHandler = handler;
}

function triggerSearchRefresh(searchBox: HTMLInputElement): void {
  if (searchRefreshHandler) {
    searchRefreshHandler({ target: searchBox } as unknown as Event);
  } else {
    searchBox.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

export function resetCommandModeState(): void {
  state.commandMode.active = false;
  state.commandMode.targetTabId = null;
  state.commandMode.commands = [];
  state.commandMode.selectedIndex = 0;
}

function getSelectedOpenTabFallback(): Tab | null {
  const selected = state.filteredTabs[state.selectedIndex];
  if (
    selected &&
    !selected.isWebSearch &&
    (state.viewMode === "active"
      ? (typeof selected.id === "number" && selected.id >= 0) ||
        Boolean(selected.source)
      : Boolean(selected.sessionId || selected.isRecent))
  ) {
    return selected;
  }

  if (typeof state.activeTabId === "number") {
    const active = state.allTabs.find((tab) => tab.id === state.activeTabId);
    if (active) return active;
  }

  return null;
}

export function getCommandTargetTab(): Tab | null {
  if (state.commandMode.active) {
    if (typeof state.commandMode.targetTabId === "number") {
      const target =
        state.activeTabs.find((tab) => tab.id === state.commandMode.targetTabId) ||
        state.allTabs.find((tab) => tab.id === state.commandMode.targetTabId);
      if (target) return target;
    }
    return null;
  }

  return getSelectedOpenTabFallback();
}

function buildCurrentCommandContext(): CommandContext {
  return {
    targetTab: getCommandTargetTab(),
    activeTabs: state.activeTabs,
    groups: state.groups,
    windows: state.windows,
    windowScope: state.windowScope,
    activeTabId: state.activeTabId,
    viewMode: state.viewMode,
    layoutViewMode: getCachedLayoutViewMode(),
    mediaFilterActive: state.mediaFilterActive,
    duplicatesFilterActive: state.duplicatesFilterActive,
    selectedGroupId: state.selectedGroupId,
    historyActive: state.history.active,
    webSearchActive: state.webSearch.active,
  };
}

export function getResolvedCommands(): ResolvedCommand[] {
  return buildCommands(buildCurrentCommandContext());
}

function buildSearchHintContent(
  tabHint: HTMLElement,
  mode: "command" | "search",
): void {
  tabHint.textContent = "";
  const kbd = document.createElement("kbd");
  if (mode === "command") {
    kbd.textContent = "Esc";
    tabHint.appendChild(kbd);
    tabHint.appendChild(document.createTextNode(" Back to tabs"));
    tabHint.classList.remove("hidden");
  } else {
    kbd.textContent = "Tab";
    tabHint.appendChild(kbd);
    tabHint.appendChild(document.createTextNode(" Search Google"));
  }
}

export function syncCommandModeChrome(
  isActive: boolean,
  targetTab: Tab | null,
): void {
  const {
    searchRow,
    searchIcon,
    searchBox,
    tabHint,
    commandTargetChip,
    sectionTitle,
  } = state.domCache;

  searchRow?.classList.toggle("command-mode", isActive);

  if (searchIcon) {
    const icon = isActive ? createCommandPromptIcon() : createCommandIcon("search");
    icon.setAttribute("width", "20");
    icon.setAttribute("height", "20");
    searchIcon.replaceChildren(icon);
  }

  if (searchBox) {
    searchBox.placeholder = isActive
      ? "Type a command or shortcut..."
      : state.viewMode === "recent"
        ? "Search recently closed tabs..."
        : "Search tabs by title or URL...";
  }

  if (tabHint) {
    buildSearchHintContent(tabHint, isActive ? "command" : "search");
  }

  if (sectionTitle) {
    sectionTitle.textContent = getActiveSectionTitle();
  }

  if (commandTargetChip) {
    commandTargetChip.replaceChildren();
    if (isActive && targetTab && typeof targetTab.id === "number") {
      const prefix = document.createElement("span");
      prefix.className = "command-target-prefix";
      prefix.textContent = "On";
      commandTargetChip.appendChild(prefix);

      const favUrl = getFaviconUrl(targetTab.url, targetTab.favIconUrl, 16);
      if (favUrl) {
        const img = document.createElement("img");
        img.className = "command-target-favicon";
        img.src = favUrl;
        img.alt = "";
        img.onerror = () => {
          img.style.display = "none";
        };
        commandTargetChip.appendChild(img);
      }

      const label = document.createElement("span");
      label.className = "command-target-title";
      label.textContent = (targetTab.title || targetTab.url || "Tab").trim();
      commandTargetChip.appendChild(label);
      commandTargetChip.title = `Selected tab target: ${targetTab.title || targetTab.url || ""}`;
      commandTargetChip.classList.remove("hidden");
    } else {
      commandTargetChip.classList.add("hidden");
    }
  }
}

export function refreshCommandPalette(rawInput?: string): void {
  const query =
    typeof rawInput === "string"
      ? rawInput
      : state.domCache.searchBox?.value ?? ">";
  const allCommands = getResolvedCommands();
  const filtered = filterCommands(allCommands, query);
  const filterText = query.replace(/^\s*>/, "").trim();

  state.commandMode.commands = filtered;
  if (state.commandMode.selectedIndex >= filtered.length) {
    state.commandMode.selectedIndex = 0;
  }

  syncAllToolbars();
  syncCommandModeChrome(true, getCommandTargetTab());
  renderCommandList(filtered, filterText.length > 0);
}

export function enterCommandMode(prefillQuery = ">"): void {
  closeShortcutsPopover({ restoreFocus: false });

  if (!state.commandMode.active) {
    const target = getSelectedOpenTabFallback();
    state.commandMode.active = true;
    state.commandMode.targetTabId =
      typeof target?.id === "number" ? target.id : null;
    state.commandMode.selectedIndex = 0;
  }

  const searchBox = state.domCache.searchBox;
  if (searchBox) {
    searchBox.value = prefillQuery.startsWith(">")
      ? prefillQuery
      : `>${prefillQuery}`;
    searchBox.focus();
    const len = searchBox.value.length;
    searchBox.setSelectionRange(len, len);
    triggerSearchRefresh(searchBox);
  } else {
    refreshCommandPalette(prefillQuery);
  }
}

export function exitCommandMode(
  options: { focusSearch?: boolean; preserveSelection?: boolean } = {},
): void {
  if (!state.commandMode.active) return;

  const previousTargetTabId = state.commandMode.targetTabId;
  resetCommandModeState();
  syncCommandModeChrome(false, null);

  const searchBox = state.domCache.searchBox;
  if (searchBox) {
    searchBox.value = "";
    if (options.focusSearch !== false) {
      searchBox.focus();
    }
    triggerSearchRefresh(searchBox);
  }

  if (options.preserveSelection && typeof previousTargetTabId === "number") {
    const idx = state.filteredTabs.findIndex(
      (tab) => tab.id === previousTargetTabId,
    );
    if (idx !== -1) {
      state.selectedIndex = idx;
      renderTabs(state.filteredTabs);
    }
  }
}

export function refreshShortcutsPopoverList(query = ""): void {
  const listEl = state.domCache.shortcutsList;
  if (!listEl) return;

  const filtered = filterPopoverCommands(getResolvedCommands(), query);
  state.shortcutsCommands = filtered;
  renderShortcutsPopoverList(listEl, filtered, query.trim().length > 0);
}

export function stepShortcutsSelection(step: 1 | -1): void {
  const commands = state.shortcutsCommands;
  if (commands.length === 0) return;

  const runnableIndices = commands
    .map((cmd, idx) => (cmd.enabled && !cmd.isReferenceOnly ? idx : -1))
    .filter((idx) => idx !== -1);
  if (runnableIndices.length === 0) return;

  const currentPos = runnableIndices.indexOf(state.shortcutsSelectedIndex);
  const nextPos =
    currentPos === -1
      ? step > 0
        ? 0
        : runnableIndices.length - 1
      : (currentPos + step + runnableIndices.length) % runnableIndices.length;

  state.shortcutsSelectedIndex = runnableIndices[nextPos];
  updateShortcutsSelection(true);
}

export function executeSelectedShortcut(): void {
  const cmd = state.shortcutsCommands[state.shortcutsSelectedIndex];
  if (!cmd || !cmd.enabled || cmd.isReferenceOnly) return;
  executeCommandById(cmd.id);
}

export function openShortcutsPopover(): void {
  const { shortcutsScrim, shortcutsPopover, commandPaletteBtn, container } =
    state.domCache;
  if (!shortcutsPopover) return;

  const targetTab = getCommandTargetTab();
  const { listEl, searchInput } = renderShortcutsPopoverShell(
    shortcutsPopover,
    targetTab,
  );
  state.domCache.shortcutsList = listEl;
  state.domCache.shortcutsSearch = searchInput;

  state.shortcutsOpen = true;
  refreshShortcutsPopoverList("");

  shortcutsScrim?.classList.add("open");
  shortcutsScrim?.setAttribute("aria-hidden", "false");
  shortcutsPopover.classList.add("open");
  shortcutsPopover.setAttribute("aria-hidden", "false");
  commandPaletteBtn?.classList.add("active");
  commandPaletteBtn?.setAttribute("aria-expanded", "true");

  if (container) {
    container.dataset.panelDensity = "standard";
  }

  searchInput.focus();
  requestAnimationFrame(() => {
    if (state.shortcutsOpen) {
      searchInput.focus();
    }
  });
}

export function closeShortcutsPopover(
  options: { restoreFocus?: boolean } = {},
): void {
  const {
    shortcutsScrim,
    shortcutsPopover,
    shortcutsSearch,
    commandPaletteBtn,
    container,
    grid,
  } = state.domCache;

  state.shortcutsOpen = false;
  state.shortcutsCommands = [];
  state.shortcutsSelectedIndex = 0;
  if (shortcutsSearch) {
    shortcutsSearch.value = "";
  }
  shortcutsScrim?.classList.remove("open");
  shortcutsScrim?.setAttribute("aria-hidden", "true");
  shortcutsPopover?.classList.remove("open");
  shortcutsPopover?.setAttribute("aria-hidden", "true");
  commandPaletteBtn?.classList.remove("active");
  commandPaletteBtn?.setAttribute("aria-expanded", "false");

  if (container && grid && !state.commandMode.active) {
    syncPanelDensity(container, grid, state.filteredTabs.length);
  }

  if (options.restoreFocus && state.isOverlayVisible) {
    state.domCache.searchBox?.focus();
  }
}

export function toggleShortcutsPopover(): void {
  if (state.shortcutsOpen) {
    closeShortcutsPopover({ restoreFocus: true });
  } else {
    openShortcutsPopover();
  }
}

function getTabCardButton(tabId: number, selector: string): HTMLElement | null {
  return (
    (state.domCache.grid?.querySelector(
      `.tab-card[data-tab-id="${tabId}"] ${selector}`,
    ) as HTMLElement | null) ?? null
  );
}

function enterSearchPrefixMode(prefix: string): void {
  if (state.viewMode !== "active") {
    state.viewMode = "active";
    state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
    state.currentTabs = state.activeTabs;
  }
  const searchBox = state.domCache.searchBox;
  if (searchBox) {
    searchBox.value = prefix;
    searchBox.focus();
    searchBox.setSelectionRange(prefix.length, prefix.length);
    triggerSearchRefresh(searchBox);
  }
}

export function executeCommandById(commandId: CommandId): void {
  const resolved = getResolvedCommands().find((cmd) => cmd.id === commandId);
  if (!resolved || !resolved.enabled || resolved.isReferenceOnly) {
    return;
  }

  const targetTab = getCommandTargetTab();
  const wasInCommandMode = state.commandMode.active;

  if (state.shortcutsOpen && commandId !== "open-shortcuts") {
    closeShortcutsPopover({ restoreFocus: false });
  }

  const leaveCommandMode = (preserveSelection = true) => {
    if (wasInCommandMode) {
      exitCommandMode({ focusSearch: true, preserveSelection });
    }
  };

  const clearCommandModeBeforeSwitch = () => {
    if (wasInCommandMode) {
      resetCommandModeState();
      syncCommandModeChrome(false, null);
    }
  };

  if (commandId.startsWith("filter-group:")) {
    const groupId = Number.parseInt(commandId.slice("filter-group:".length), 10);
    if (!Number.isNaN(groupId)) {
      leaveCommandMode(false);
      toggleGroupFilter(groupId);
    }
    return;
  }

  switch (commandId) {
    case "switch-tab":
      if (targetTab?.id) {
        switchToTab(targetTab.id);
      }
      break;

    case "copy-url": {
      const copyTarget = targetTab ?? state.filteredTabs[state.selectedIndex] ?? null;
      if (copyTarget?.url && !copyTarget.isWebSearch) {
        leaveCommandMode(true);
        const cardBtn =
          (typeof copyTarget.id === "number"
            ? getTabCardButton(copyTarget.id, ".tab-copy-btn")
            : null) ??
          (state.domCache.grid?.querySelector(
            `.tab-card[data-tab-index="${state.selectedIndex}"] .tab-copy-btn`,
          ) as HTMLElement | null);
        void copyTabUrl(copyTarget.url, cardBtn);
      }
      break;
    }

    case "duplicate-tab":
      if (targetTab?.id) {
        leaveCommandMode(true);
        duplicateTab(targetTab.id);
      }
      break;

    case "toggle-pin":
      if (targetTab?.id) {
        leaveCommandMode(true);
        togglePin(targetTab.id);
      }
      break;

    case "create-group":
      if (targetTab?.id) {
        createGroup(targetTab.id);
      }
      break;

    case "discard-tab":
      if (targetTab?.id) {
        leaveCommandMode(true);
        discardTab(targetTab.id);
      }
      break;

    case "close-tab":
      if (targetTab?.id) {
        leaveCommandMode(false);
        closeTab(targetTab.id);
      }
      break;

    case "media-play-pause":
      if (targetTab?.id) {
        leaveCommandMode(true);
        togglePlayPause(targetTab.id, getTabCardButton(targetTab.id, ".tab-play-btn"));
      }
      break;

    case "media-mute-toggle":
      if (targetTab?.id) {
        leaveCommandMode(true);
        toggleMute(targetTab.id, getTabCardButton(targetTab.id, ".tab-mute-btn"));
      }
      break;

    case "media-prev-track":
      if (targetTab?.id && targetTab.canPrev) {
        leaveCommandMode(true);
        controlTabMedia(
          targetTab.id,
          "previous",
          getTabCardButton(targetTab.id, ".tab-prev-btn"),
        );
      }
      break;

    case "media-next-track":
      if (targetTab?.id && targetTab.canNext) {
        leaveCommandMode(true);
        controlTabMedia(
          targetTab.id,
          "next",
          getTabCardButton(targetTab.id, ".tab-next-btn"),
        );
      }
      break;

    case "pause-all-media":
      leaveCommandMode(true);
      pauseAllMediaTabs();
      break;

    case "mute-all-media":
      leaveCommandMode(true);
      toggleMuteAllMediaTabs();
      break;

    case "toggle-view-mode":
      leaveCommandMode(true);
      toggleLayoutViewMode();
      break;

    case "toggle-recent":
      clearCommandModeBeforeSwitch();
      if (wasInCommandMode && state.domCache.searchBox) {
        state.domCache.searchBox.value = "";
      }
      if (state.viewMode === "recent") {
        switchToActive();
      } else {
        switchToRecent();
      }
      break;

    case "open-history":
      clearCommandModeBeforeSwitch();
      enterSearchPrefixMode(";");
      break;

    case "open-launcher-search":
      clearCommandModeBeforeSwitch();
      enterSearchPrefixMode("@");
      break;

    case "open-web-search":
      clearCommandModeBeforeSwitch();
      state.webSearch.active = true;
      if (state.domCache.searchBox) {
        state.domCache.searchBox.value = "";
        state.domCache.searchBox.focus();
        triggerSearchRefresh(state.domCache.searchBox);
      }
      break;

    case "cycle-window-scope":
      leaveCommandMode(false);
      cycleWindowScopeAction();
      break;

    case "toggle-media-filter":
      leaveCommandMode(false);
      toggleMediaFilter();
      break;

    case "toggle-duplicates-filter":
      leaveCommandMode(false);
      toggleDuplicatesFilter();
      break;

    case "close-duplicates":
      leaveCommandMode(true);
      closeDuplicateTabs();
      break;

    case "sleep-inactive-tabs":
      leaveCommandMode(true);
      sleepInactiveTabs();
      break;

    case "clear-filters":
      leaveCommandMode(false);
      clearAllFiltersAction();
      break;

    case "open-command-mode":
      enterCommandMode(">");
      break;

    case "open-shortcuts":
      if (wasInCommandMode) {
        exitCommandMode({ focusSearch: true, preserveSelection: true });
      }
      toggleShortcutsPopover();
      break;

    case "open-settings":
      openOptionsPageAndClose();
      break;
  }
}
