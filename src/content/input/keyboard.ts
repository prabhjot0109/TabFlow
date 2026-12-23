import { state } from "../state";
import {
  clearMultiSelection,
  closeOverlay,
  closeSelectedTabs,
  copyTabUrl,
  isSelectableTab,
  selectRangeToTab,
  switchToTab,
  toggleMute,
  togglePin,
  togglePlayPause,
  toggleTabSelection,
  controlTabMedia,
  closeTab,
  duplicateTab,
  openLauncherUrl,
  openWebSearch,
  restoreRecentItem,
  switchToActive,
  switchToRecent,
  createGroup,
  cycleWindowScopeAction,
} from "../actions";
import {
  closeShortcutsPopover,
  executeCommandById,
  executeSelectedShortcut,
  exitCommandMode,
  openShortcutsPopover,
  stepShortcutsSelection,
} from "./command-controller";
import type { CommandId } from "./commands";
import {
  countGridColumns,
  updateCommandSelection,
  updateSelection,
  updateHistorySelection,
  activateSelectedHistoryItem,
} from "../ui/rendering";

export function handleGridClick(e: MouseEvent) {
  try {
    const target = e.target as HTMLElement;

    // Handle close button. Match the whole button rather than the exact event
    // target: a click almost always lands on the <svg> icon inside it, which
    // carries neither the class nor the dataset, and used to fall through to
    // the tab-card branch below and switch to the tab instead of closing it.
    const closeBtn = target.closest(".tab-close-btn") as HTMLElement | null;
    if (closeBtn) {
      e.stopPropagation();
      const tabId = parseInt(closeBtn.dataset.tabId || "0");
      if (tabId && !Number.isNaN(tabId)) {
        closeTab(tabId);
      }
      return;
    }

    const copyBtn = target.closest(".tab-copy-btn") as HTMLElement | null;
    if (copyBtn) {
      e.stopPropagation();
      const idx = parseInt(copyBtn.dataset.tabIndex || "-1", 10);
      const tabUrl =
        copyBtn.dataset.url ||
        (idx >= 0 ? state.filteredTabs[idx]?.url : undefined);
      if (tabUrl) {
        void copyTabUrl(tabUrl, copyBtn);
      }
      return;
    }

    // Handle mute button
    if (target.dataset.action === "mute" || target.closest(".tab-mute-btn")) {
      e.stopPropagation();
      const btn = target.closest(".tab-mute-btn") as HTMLElement;
      const tabId = parseInt(btn.dataset.tabId || "0");

      if (tabId && !Number.isNaN(tabId)) {
        toggleMute(tabId, btn);
      }
      return;
    }

    // Handle play button
    if (
      target.dataset.action === "play-pause" ||
      target.closest(".tab-play-btn")
    ) {
      e.stopPropagation();
      const btn = target.closest(".tab-play-btn") as HTMLElement;
      const tabId = parseInt(btn.dataset.tabId || "0");

      if (tabId && !Number.isNaN(tabId)) {
        togglePlayPause(tabId, btn);
      }
      return;
    }

    // Handle previous track button
    if (
      target.dataset.action === "prev-track" ||
      target.closest(".tab-prev-btn")
    ) {
      e.stopPropagation();
      const btn = target.closest(".tab-prev-btn") as HTMLElement;
      const tabId = parseInt(btn.dataset.tabId || "0");

      if (tabId && !Number.isNaN(tabId)) {
        controlTabMedia(tabId, "previous", btn);
      }
      return;
    }

    // Handle next track button
    if (
      target.dataset.action === "next-track" ||
      target.closest(".tab-next-btn")
    ) {
      e.stopPropagation();
      const btn = target.closest(".tab-next-btn") as HTMLElement;
      const tabId = parseInt(btn.dataset.tabId || "0");

      if (tabId && !Number.isNaN(tabId)) {
        controlTabMedia(tabId, "next", btn);
      }
      return;
    }

    // Handle command item click in > Command Mode
    const commandBtn = target.closest(".command-item") as HTMLElement | null;
    if (commandBtn) {
      e.stopPropagation();
      if (commandBtn.getAttribute("aria-disabled") === "true") {
        return;
      }
      const commandId = commandBtn.dataset.commandId as CommandId | undefined;
      if (commandId) {
        executeCommandById(commandId);
      }
      return;
    }

    // Handle direct click on selection dot/checkbox (works with or without Ctrl)
    const selectBtn = target.closest(".tab-select-badge") as HTMLElement | null;
    if (selectBtn) {
      e.stopPropagation();
      e.preventDefault();
      const tabId = parseInt(selectBtn.dataset.tabId || "0", 10);
      const card = selectBtn.closest(".tab-card") as HTMLElement | null;
      const idx = parseInt(card?.dataset.tabIndex || "-1", 10);
      if (tabId && !Number.isNaN(tabId)) {
        if (idx >= 0) {
          state.selectedIndex = idx;
          updateSelection();
        }
        toggleTabSelection(tabId);
        state.domCache.searchBox?.focus({ preventScroll: true });
      }
      return;
    }

    // Handle tab card click
    const tabCard = target.closest(".tab-card") as HTMLElement;
    if (!tabCard) return;

    if (state.viewMode === "recent" || tabCard.dataset.recent === "1") {
      const idx = parseInt(tabCard.dataset.tabIndex || "-1", 10);
      const tab = idx >= 0 ? state.filteredTabs[idx] : undefined;
      if (tab) {
        restoreRecentItem(tab);
      } else if (tabCard.dataset.sessionId) {
        restoreRecentItem({ sessionId: tabCard.dataset.sessionId });
      }
      return;
    }

    if (tabCard.dataset.webSearch === "1") {
      const query = tabCard.dataset.searchQuery;
      if (query) {
        openWebSearch(query);
      }
      return;
    }

    if (tabCard.dataset.externalUrl) {
      openLauncherUrl(tabCard.dataset.externalUrl);
      return;
    }

    const tabId = parseInt(tabCard.dataset.tabId || "0");
    if (tabId && !Number.isNaN(tabId)) {
      const idx = parseInt(tabCard.dataset.tabIndex || "-1", 10);
      if (state.viewMode === "active" && !state.history.active && !state.webSearch.active) {
        if (e.shiftKey) {
          e.preventDefault();
          const prevAnchor = state.filteredTabs[state.selectedIndex]?.id ?? null;
          if (idx >= 0) {
            state.selectedIndex = idx;
            updateSelection();
          }
          selectRangeToTab(tabId, { fallbackAnchorTabId: prevAnchor });
          state.domCache.searchBox?.focus({ preventScroll: true });
          return;
        }
        if (e.ctrlKey || e.metaKey || state.selectedTabIds.size > 0) {
          e.preventDefault();
          if (idx >= 0) {
            state.selectedIndex = idx;
            updateSelection();
          }
          toggleTabSelection(tabId);
          state.domCache.searchBox?.focus({ preventScroll: true });
          return;
        }
      }
      switchToTab(tabId);
    } else {
      console.error("[Tab Flow] Invalid tab ID in card:", tabCard);
    }
  } catch (error) {
    console.error("[Tab Flow] Error in handleGridClick:", error);
  }
}

function getSelectedCardButton(selector: string): HTMLElement | null {
  const grid = state.domCache.grid;
  const tab = state.filteredTabs[state.selectedIndex];
  if (!grid || !tab?.id) return null;
  const card = grid.querySelector(`.tab-card[data-tab-id="${tab.id}"]`);
  return (card?.querySelector(selector) as HTMLElement | null) ?? null;
}

function getSelectedCardButtonByIndex(selector: string): HTMLElement | null {
  const grid = state.domCache.grid;
  if (!grid || state.selectedIndex < 0) return null;
  const card = grid.querySelector(`.tab-card[data-tab-index="${state.selectedIndex}"]`);
  return (card?.querySelector(selector) as HTMLElement | null) ?? null;
}

function handleCopyShortcut(e: KeyboardEvent): boolean {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  if (e.key.toLowerCase() !== "c") return false;
  if (state.commandMode.active || state.history.active || state.webSearch.active) {
    return false;
  }
  const tab = state.filteredTabs[state.selectedIndex];
  if (!tab?.url || tab.isWebSearch) return false;
  e.preventDefault();
  e.stopPropagation();
  void copyTabUrl(tab.url, getSelectedCardButtonByIndex(".tab-copy-btn"));
  return true;
}

function handleMediaShortcut(e: KeyboardEvent): boolean {
  if (!e.altKey || e.ctrlKey || e.metaKey) return false;
  if (
    state.commandMode.active ||
    state.viewMode === "recent" ||
    state.history.active ||
    state.webSearch.active ||
    state.launcherSearch.active
  ) {
    return false;
  }
  const tab = state.filteredTabs[state.selectedIndex];
  if (!tab?.id || tab.id < 0) return false;

  const key = e.key.toLowerCase();
  if (e.shiftKey) {
    if (key === "p") {
      e.preventDefault();
      e.stopPropagation();
      togglePin(tab.id);
      return true;
    }
    return false;
  }

  if (key === "g") {
    e.preventDefault();
    e.stopPropagation();
    createGroup(tab.id);
    return true;
  }
  if (key === "p") {
    e.preventDefault();
    e.stopPropagation();
    togglePlayPause(tab.id, getSelectedCardButton(".tab-play-btn"));
    return true;
  }
  if (key === "m") {
    e.preventDefault();
    e.stopPropagation();
    toggleMute(tab.id, getSelectedCardButton(".tab-mute-btn"));
    return true;
  }
  if (e.key === "[" && tab.canPrev) {
    e.preventDefault();
    e.stopPropagation();
    controlTabMedia(tab.id, "previous", getSelectedCardButton(".tab-prev-btn"));
    return true;
  }
  if (e.key === "]" && tab.canNext) {
    e.preventDefault();
    e.stopPropagation();
    controlTabMedia(tab.id, "next", getSelectedCardButton(".tab-next-btn"));
    return true;
  }
  return false;
}

export function selectCommandNext(): void {
  const count = state.commandMode.commands.length;
  if (count === 0) return;
  state.commandMode.selectedIndex =
    (state.commandMode.selectedIndex + 1) % count;
  updateCommandSelection(true);
}

export function selectCommandPrev(): void {
  const count = state.commandMode.commands.length;
  if (count === 0) return;
  state.commandMode.selectedIndex =
    (state.commandMode.selectedIndex - 1 + count) % count;
  updateCommandSelection(true);
}

function executeSelectedCommand(): void {
  const cmd = state.commandMode.commands[state.commandMode.selectedIndex];
  if (!cmd || !cmd.enabled) return;
  executeCommandById(cmd.id);
}

function handleShortcutsPopoverKeydown(e: KeyboardEvent): boolean {
  if (!state.shortcutsOpen) return false;

  if (e.key === "?" && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const popoverQuery = state.domCache.shortcutsSearch?.value || "";
    if (popoverQuery.length === 0) {
      e.preventDefault();
      e.stopPropagation();
      closeShortcutsPopover({ restoreFocus: true });
      return true;
    }
    return false;
  }

  if (e.key === "ArrowDown") {
    e.preventDefault();
    e.stopPropagation();
    stepShortcutsSelection(1);
    return true;
  }

  if (e.key === "ArrowUp") {
    e.preventDefault();
    e.stopPropagation();
    stepShortcutsSelection(-1);
    return true;
  }

  if (e.key === "Enter") {
    const closeBtn = state.domCache.shortcutsPopover?.querySelector(
      ".shortcuts-close-btn",
    );
    if (state.shadowRoot?.activeElement === closeBtn) {
      e.preventDefault();
      e.stopPropagation();
      closeShortcutsPopover({ restoreFocus: true });
      return true;
    }
    e.preventDefault();
    e.stopPropagation();
    executeSelectedShortcut();
    return true;
  }

  return false;
}

function handleTabKey(e: KeyboardEvent, rawValue: string): void {
  e.preventDefault();
  const trimmedVal = rawValue.trim();

  if (e.shiftKey) {
    if (
      state.viewMode === "active" &&
      !state.history.active &&
      state.windows.length > 1
    ) {
      cycleWindowScopeAction();
    } else {
      selectPrevious();
    }
    return;
  }

  if (state.viewMode === "recent") {
    selectNext();
  } else if (trimmedVal.length === 0) {
    // Empty search: toggle web search mode on/off
    state.webSearch.active = !state.webSearch.active;
    if (state.domCache?.searchBox) {
      state.domCache.searchBox.dispatchEvent(
        new Event("input", { bubbles: true }),
      );
      state.domCache.searchBox.focus();
    }
  } else if (!trimmedVal.startsWith(";") && !trimmedVal.startsWith("@")) {
    // Has text and not in history or launcher mode: search Google directly
    openWebSearch(trimmedVal);
  } else {
    // Already in special mode: just navigate
    selectNext();
  }
}

function isHistoryModeActive() {
  const v =
    (state.domCache?.searchBox &&
    typeof state.domCache.searchBox.value === "string"
      ? state.domCache.searchBox.value
      : "") || "";
  return v.trim().startsWith(";");
}

export function handleKeyDown(e: KeyboardEvent) {
  if (!state.isOverlayVisible) return;

  // Escape pops the active sub-surface (? shortcuts or > command mode) before closing Tab Flow.
  // Note: Browsers may still exit fullscreen on Escape.
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    if (typeof (e as any).stopImmediatePropagation === "function") {
      (e as any).stopImmediatePropagation();
    }
    if (state.shortcutsOpen) {
      closeShortcutsPopover({ restoreFocus: true });
      return;
    }
    if (state.commandMode.active) {
      exitCommandMode({ focusSearch: true, preserveSelection: true });
      return;
    }
    if (state.selectedTabIds.size > 0) {
      clearMultiSelection();
      return;
    }
    closeOverlay();
    return;
  }

  if (handleShortcutsPopoverKeydown(e)) {
    return;
  }

  // While the shortcuts popover is open, allow Alt shortcuts (and close),
  // and let typing flow into the popover's own search box while blocking
  // background tab grid shortcuts underneath.
  if (state.shortcutsOpen) {
    if (handleCopyShortcut(e) || handleMediaShortcut(e)) {
      closeShortcutsPopover({ restoreFocus: true });
    }
    return;
  }

  const isInSearchBox =
    e.target === state.domCache.searchBox ||
    (e.composedPath &&
      state.domCache.searchBox &&
      e.composedPath().includes(state.domCache.searchBox));
  const isInHistoryMode = isHistoryModeActive() && state.history.active;

  // In history mode, allow arrow keys and Enter through even from search box
  const historyNavKeys = [
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Enter",
  ];
  const isHistoryNavKey = isInHistoryMode && historyNavKeys.includes(e.key);

  // Avoid double-handling when typing in the search box; allow history nav keys and Alt shortcuts through
  if (handleCopyShortcut(e) || handleMediaShortcut(e)) {
    return;
  }

  if (isInSearchBox && !isHistoryNavKey) {
    return;
  }

  // '?' toggles the shortcuts cheat-sheet even when focus is outside searchBox
  if (
    e.key === "?" &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.metaKey &&
    !state.commandMode.active &&
    (state.domCache.searchBox?.value.length || 0) === 0
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (state.shortcutsOpen) {
      closeShortcutsPopover({ restoreFocus: true });
    } else {
      openShortcutsPopover();
    }
    return;
  }

  // Command mode keyboard navigation when focus is outside searchBox
  if (state.commandMode.active) {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        selectCommandNext();
        return;
      case "ArrowUp":
        e.preventDefault();
        selectCommandPrev();
        return;
      case "Tab":
        e.preventDefault();
        if (e.shiftKey) selectCommandPrev();
        else selectCommandNext();
        return;
      case "Enter":
        e.preventDefault();
        executeSelectedCommand();
        return;
    }
  }

  // Throttle to ~60fps for repeated nav keys
  const now = performance.now();
  if (now - state.lastKeyTime < state.keyThrottleMs) {
    e.preventDefault();
    return;
  }
  state.lastKeyTime = now;

  try {
    // History mode keyboard navigation
    if (isInHistoryMode) {
      switch (e.key) {
        case "Enter":
          e.preventDefault();
          activateSelectedHistoryItem();
          return;

        case "ArrowDown": {
          e.preventDefault();
          const list =
            state.history.column === "forward"
              ? state.history.forwardEls
              : state.history.backEls;
          if (list.length) {
            state.history.index = Math.min(
              state.history.index + 1,
              list.length - 1
            );
            updateHistorySelection();
          }
          return;
        }

        case "ArrowUp": {
          e.preventDefault();
          const list =
            state.history.column === "forward"
              ? state.history.forwardEls
              : state.history.backEls;
          if (list.length) {
            state.history.index = Math.max(state.history.index - 1, 0);
            updateHistorySelection();
          }
          return;
        }

        case "ArrowLeft": {
          e.preventDefault();
          if (
            state.history.column === "forward" &&
            state.history.backEls.length
          ) {
            state.history.column = "back";
            state.history.index = Math.min(
              state.history.index,
              state.history.backEls.length - 1
            );
            updateHistorySelection();
          }
          return;
        }

        case "ArrowRight": {
          e.preventDefault();
          if (
            state.history.column === "back" &&
            state.history.forwardEls.length
          ) {
            state.history.column = "forward";
            state.history.index = Math.min(
              state.history.index,
              state.history.forwardEls.length - 1
            );
            updateHistorySelection();
          }
          return;
        }
      }
    }

    switch (e.key) {
      case "Enter":
        e.preventDefault();
        if (
          state.filteredTabs.length > 0 &&
          state.selectedIndex >= 0 &&
          state.selectedIndex < state.filteredTabs.length
        ) {
          const selectedTab = state.filteredTabs[state.selectedIndex];
          if (selectedTab) {
            if (selectedTab.isWebSearch) {
              const q = (selectedTab.searchQuery || "").trim();
              if (q) {
                openWebSearch(q);
              }
            } else if (selectedTab.source && selectedTab.url) {
              openLauncherUrl(selectedTab.url);
            } else if (state.viewMode === "recent" && (selectedTab.sessionId || selectedTab.isRecent)) {
              restoreRecentItem(selectedTab);
            } else if (selectedTab.id) {
              switchToTab(selectedTab.id);
            }
          }
        }
        break;

      case "Tab":
        handleTabKey(e, state.domCache?.searchBox?.value || "");
        break;

      case "ArrowRight":
        e.preventDefault();
        navigateWithOptionalRange(selectRight, e.shiftKey);
        break;

      case "ArrowLeft":
        e.preventDefault();
        navigateWithOptionalRange(selectLeft, e.shiftKey);
        break;

      case "ArrowDown":
        e.preventDefault();
        navigateWithOptionalRange(selectDown, e.shiftKey);
        break;

      case "ArrowUp":
        e.preventDefault();
        navigateWithOptionalRange(selectUp, e.shiftKey);
        break;

      case " ":
        if (
          state.viewMode === "active" &&
          !state.launcherSearch.active &&
          !state.webSearch.active
        ) {
          const tab = state.filteredTabs[state.selectedIndex];
          if (isSelectableTab(tab)) {
            e.preventDefault();
            toggleTabSelection(tab.id);
          }
        }
        break;

      case "Delete":
        // Delete only applies to active tabs view
        if (
          state.viewMode !== "recent" &&
          !state.launcherSearch.active &&
          state.filteredTabs.length > 0
        ) {
          e.preventDefault();
          if (state.selectedTabIds.size > 0) {
            closeSelectedTabs();
          } else {
            const tab = state.filteredTabs[state.selectedIndex];
            if (tab?.id) {
              closeTab(tab.id);
            }
          }
        }
        break;

      case "g":
      case "G":
        if (e.altKey) {
          e.preventDefault();
          if (
            state.viewMode !== "recent" &&
            state.filteredTabs.length > 0 &&
            state.selectedIndex >= 0 &&
            state.selectedIndex < state.filteredTabs.length
          ) {
            const tab = state.filteredTabs[state.selectedIndex];
            if (tab?.id) {
              createGroup(tab.id);
            }
          }
        }
        break;

      case "`":
        // Duplicate selected tab (only in active tabs view)
        if (
          state.viewMode !== "recent" &&
          !state.launcherSearch.active &&
          state.filteredTabs.length > 0 &&
          state.selectedIndex >= 0 &&
          state.selectedIndex < state.filteredTabs.length
        ) {
          e.preventDefault();
          const tab = state.filteredTabs[state.selectedIndex];
          if (tab?.id) {
            duplicateTab(tab.id);
          }
        }
        break;
    }
  } catch (error) {
    console.error("[Tab Flow] Error in handleKeyDown:", error);
  }
}

export function handleKeyUp() {
  // Reserved for future use
}

export function handleSearchKeydown(e: KeyboardEvent) {
  try {
    if (handleShortcutsPopoverKeydown(e)) {
      return;
    }

    if (handleCopyShortcut(e) || handleMediaShortcut(e)) {
      return;
    }

    // '?' opens the shortcuts cheat-sheet when search input is empty
    if (
      e.key === "?" &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      !state.commandMode.active &&
      ((e.target as HTMLInputElement).value || "").length === 0
    ) {
      e.preventDefault();
      openShortcutsPopover();
      return;
    }

    // In Command Mode (>), handle command list navigation & exit on Backspace
    if (state.commandMode.active) {
      const val = (e.target as HTMLInputElement).value || "";
      if (e.key === "ArrowDown") {
        e.preventDefault();
        selectCommandNext();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        selectCommandPrev();
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        if (e.shiftKey) selectCommandPrev();
        else selectCommandNext();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        executeSelectedCommand();
        return;
      }
      if (e.key === "Backspace" && val.trim() === ">") {
        e.preventDefault();
        exitCommandMode({ focusSearch: true, preserveSelection: true });
        return;
      }
      // Allow normal text editing keys (Delete, `.`, `` ` ``) in command query
      return;
    }

    // In history mode, let the main handleKeyDown deal with navigation
    const isInHistoryMode = isHistoryModeActive() && state.history.active;
    const historyNavKeys = [
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Enter",
    ];
    if (isInHistoryMode && historyNavKeys.includes(e.key)) {
      // Don't handle here - let it bubble to handleKeyDown
      // But prevent default to stop cursor movement in input
      e.preventDefault();
      return;
    }

    // Throttle navigation keys to ~60fps similar to global handler
    const navKeys = [
      "Delete",
      "Tab",
      "ArrowDown",
      "ArrowUp",
      "ArrowRight",
      "ArrowLeft",
      "Enter",
    ];
    if (navKeys.includes(e.key)) {
      const now = performance.now();
      if (now - state.lastKeyTime < state.keyThrottleMs) {
        e.preventDefault();
        return;
      }
      state.lastKeyTime = now;
    }

    // '`' (backtick) duplicates the selected tab regardless of search box state
    if (e.key === "`") {
      if (state.viewMode !== "recent" && !state.launcherSearch.active) {
        e.preventDefault();
        if (
          state.filteredTabs.length > 0 &&
          state.selectedIndex >= 0 &&
          state.selectedIndex < state.filteredTabs.length
        ) {
          const tab = state.filteredTabs[state.selectedIndex];
          if (tab?.id) {
            duplicateTab(tab.id);
          }
        }
        return;
      }
    }

    // '.' toggles between Active and Recently Closed when input empty
    if (e.key === ".") {
      const val = (e.target as HTMLInputElement).value || "";
      if (val.length === 0) {
        e.preventDefault();
        if (state.viewMode === "recent") {
          switchToActive();
        } else {
          switchToRecent();
        }
        return;
      }
    }

    // Backspace: if empty in recent mode, go back to active
    if (e.key === "Backspace") {
      const val = (e.target as HTMLInputElement).value || "";
      if (val.length === 0 && state.webSearch.active) {
        e.preventDefault();
        state.webSearch.active = false;
        if (state.domCache?.searchBox) {
          state.domCache.searchBox.dispatchEvent(
            new Event("input", { bubbles: true })
          );
        }
        return;
      }
      if (val.length === 0 && state.viewMode === "recent") {
        e.preventDefault();
        switchToActive();
        return;
      }
      // else allow default deletion
      return;
    }

    // Delete key: Close selected tab(s) even from search box
    if (e.key === "Delete") {
      e.preventDefault();
      if (
        state.viewMode !== "recent" &&
        !state.launcherSearch.active &&
        state.filteredTabs.length > 0
      ) {
        if (state.selectedTabIds.size > 0) {
          closeSelectedTabs();
        } else {
          const tab = state.filteredTabs[state.selectedIndex];
          if (tab?.id) closeTab(tab.id);
        }
      }
      return;
    }

    // Ctrl+Space / Cmd+Space toggles multi-selection while staying in search box
    if (e.key === " " && (e.ctrlKey || e.metaKey) && !e.altKey) {
      if (
        state.viewMode === "active" &&
        !state.launcherSearch.active &&
        !state.webSearch.active
      ) {
        const tab = state.filteredTabs[state.selectedIndex];
        if (isSelectableTab(tab)) {
          e.preventDefault();
          toggleTabSelection(tab.id);
        }
      }
      return;
    }

    // Tab key: Shift+Tab switches window scope (when multi-window), Tab triggers Google search
    if (e.key === "Tab") {
      handleTabKey(e, (e.target as HTMLInputElement).value || "");
      return;
    }

    // Arrow Down: Move to next item (Shift extends multi-select range)
    if (e.key === "ArrowDown") {
      e.preventDefault();
      navigateWithOptionalRange(selectDown, e.shiftKey);
      return;
    }

    // Arrow Up: Move to previous item (Shift extends multi-select range)
    if (e.key === "ArrowUp") {
      e.preventDefault();
      navigateWithOptionalRange(selectUp, e.shiftKey);
      return;
    }

    // Arrow Right: Move to next item (Shift extends multi-select range)
    if (e.key === "ArrowRight") {
      e.preventDefault();
      navigateWithOptionalRange(selectRight, e.shiftKey);
      return;
    }

    // Arrow Left: Move to previous item (Shift extends multi-select range)
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      navigateWithOptionalRange(selectLeft, e.shiftKey);
      return;
    }

    // Enter: Switch/restore selected item
    if (e.key === "Enter") {
      e.preventDefault();
      if (
        state.filteredTabs.length > 0 &&
        state.selectedIndex >= 0 &&
        state.selectedIndex < state.filteredTabs.length
      ) {
        const selectedTab = state.filteredTabs[state.selectedIndex];

        if (state.viewMode === "recent" && (selectedTab?.sessionId || selectedTab?.isRecent)) {
          restoreRecentItem(selectedTab);
        } else if (selectedTab?.isWebSearch && selectedTab.searchQuery) {
          openWebSearch(selectedTab.searchQuery);
        } else if (selectedTab?.source && selectedTab.url) {
          openLauncherUrl(selectedTab.url);
        } else if (selectedTab?.id && selectedTab.id >= 0) {
          switchToTab(selectedTab.id);
        }
      }
      return;
    }
  } catch (error) {
    console.error("[Tab Flow] Error in handleSearchKeydown:", error);
  }
}

function navigateWithOptionalRange(
  moveFn: () => void,
  extendSelection: boolean,
): void {
  const canMultiSelect =
    extendSelection &&
    state.viewMode === "active" &&
    !state.history.active &&
    !state.webSearch.active &&
    !state.launcherSearch.active;
  const previousTab = canMultiSelect
    ? state.filteredTabs[state.selectedIndex]
    : undefined;
  const fallbackAnchorTabId = isSelectableTab(previousTab)
    ? previousTab.id
    : null;

  moveFn();

  if (!canMultiSelect) return;
  const nextTab = state.filteredTabs[state.selectedIndex];
  if (isSelectableTab(nextTab)) {
    selectRangeToTab(nextTab.id, { fallbackAnchorTabId });
  }
}

// Simple linear navigation - next item
export function selectNext() {
  if (!state.filteredTabs || state.filteredTabs.length === 0) return;
  state.selectedIndex++;
  if (state.selectedIndex >= state.filteredTabs.length) {
    state.selectedIndex = 0;
  }
  updateSelection();
}

// Simple linear navigation - previous item
export function selectPrevious() {
  if (!state.filteredTabs || state.filteredTabs.length === 0) return;
  state.selectedIndex--;
  if (state.selectedIndex < 0) {
    state.selectedIndex = state.filteredTabs.length - 1;
  }
  updateSelection();
}

function selectRight() {
  selectNext();
}

function selectLeft() {
  selectPrevious();
}

// 2D navigation - down in grid
export function selectDown() {
  if (!state.filteredTabs || state.filteredTabs.length === 0) return;
  if (state.selectedIndex < 0) {
    state.selectedIndex = 0;
    updateSelection();
    return;
  }
  const columnCount = getColumnCount();
  let newIndex = state.selectedIndex + columnCount;
  if (newIndex >= state.filteredTabs.length) {
    newIndex = state.selectedIndex % columnCount;
  }
  state.selectedIndex = newIndex;
  updateSelection();
}

// 2D navigation - up in grid
export function selectUp() {
  if (!state.filteredTabs || state.filteredTabs.length === 0) return;
  if (state.selectedIndex < 0) {
    state.selectedIndex = state.filteredTabs.length - 1;
    updateSelection();
    return;
  }
  const columnCount = getColumnCount();
  let newIndex = state.selectedIndex - columnCount;
  if (newIndex < 0) {
    const remainder = state.selectedIndex % columnCount;
    let lastRowIndex = remainder;
    while (lastRowIndex + columnCount < state.filteredTabs.length) {
      lastRowIndex += columnCount;
    }
    newIndex = lastRowIndex;
  }
  state.selectedIndex = newIndex;
  updateSelection();
}

function getColumnCount(): number {
  const grid = state.domCache.grid;
  return countGridColumns(
    grid,
    Boolean(
      grid?.classList.contains("list-view") ||
        grid?.classList.contains("search-mode") ||
        grid?.classList.contains("recent-mode"),
    ),
  );
}

