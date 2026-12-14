import { state, type Tab } from "./state";
import * as handlers from "./input/keyboard";
import * as focus from "./input/focus";
import {
  buildPlayButtonTitle,
  cleanupTabRendering,
  createCloseIcon,
  createCopyIcon,
  createCommandIcon,
  createCommandPromptIcon,
  getFaviconUrl,
  getGroupColor,
  invalidateGridColumnCache,
  renderCommandList,
  renderShortcutsPopoverList,
  renderShortcutsPopoverShell,
  renderTabsStandard,
  renderTabsVirtual,
  shouldUseVirtualRendering,
  updateShortcutsSelection,
  createMediaIcon,
  getEffectivePlaybackState,
  withAlpha,
} from "./ui/rendering";
import { notifyOverlayClosed } from "./ui/overlay";
import { syncPanelDensity } from "./ui/panel-layout";
import { handleSearch } from "./input/search";
import {
  buildCommands,
  filterCommands,
  filterPopoverCommands,
  type CommandContext,
  type CommandId,
  type ResolvedCommand,
} from "./input/commands";
import { releaseTabPayloadState } from "./memory";
import {
  cycleWindowScope,
  filterActiveTabs,
  findDuplicateTabs,
  getScopedTabs,
  isTabMediaCandidate,
  shouldShowWindowToggle,
  sortTabsPinnedFirst,
  type WindowScope,
} from "./input/tab-filter";

export { isTabMediaCandidate };

let noticeTimeout: ReturnType<typeof setTimeout> | null = null;
let isClosingDuplicates = false;
let cachedLayoutViewMode: "grid" | "list" = "grid";

try {
  chrome.storage.local.get(["TabFlowViewMode"], (result) => {
    if (!chrome.runtime.lastError && result.TabFlowViewMode) {
      const mode = result.TabFlowViewMode as "grid" | "list";
      if (mode === "grid" || mode === "list") {
        cachedLayoutViewMode = mode;
      }
    }
  });
} catch {
  // Ignore - use default
}

try {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    const updated = changes.TabFlowViewMode?.newValue as
      | "grid"
      | "list"
      | undefined;
    if (updated === "grid" || updated === "list") {
      cachedLayoutViewMode = updated;
    }
  });
} catch {
  // Ignore - storage events may be unavailable in some contexts.
}

export function getCachedLayoutViewMode(): "grid" | "list" {
  return cachedLayoutViewMode;
}

export function setLayoutViewMode(mode: "grid" | "list"): void {
  cachedLayoutViewMode = mode;
  try {
    chrome.storage.local.set({ TabFlowViewMode: mode });
  } catch {
    // Ignore storage errors
  }

  const container = state.domCache.container;
  const grid = state.domCache.grid;
  if (container) {
    const gridBtn = container.querySelector('.view-toggle-btn[data-view="grid"]');
    const listBtn = container.querySelector('.view-toggle-btn[data-view="list"]');
    gridBtn?.classList.toggle("active", mode === "grid");
    listBtn?.classList.toggle("active", mode === "list");
    gridBtn?.setAttribute("aria-pressed", String(mode === "grid"));
    listBtn?.setAttribute("aria-pressed", String(mode === "list"));
  }

  if (grid) {
    grid.classList.toggle("list-view", mode === "list");
    invalidateGridColumnCache(grid);
  }

  if (
    state.isOverlayVisible &&
    !state.commandMode.active &&
    !state.history.active &&
    !state.webSearch.active &&
    !state.launcherSearch.active
  ) {
    if (shouldUseVirtualRendering(state.filteredTabs.length)) {
      renderTabsVirtual(state.filteredTabs);
    } else {
      renderTabsStandard(state.filteredTabs);
    }
  }
}

export function toggleLayoutViewMode(): void {
  setLayoutViewMode(cachedLayoutViewMode === "grid" ? "list" : "grid");
}

export function getActiveBaseTabs(tabs: Tab[] = state.currentTabs): Tab[] {
  let result = tabs;
  if (state.duplicatesFilterActive) {
    const duplicates = findDuplicateTabs(tabs, state.activeTabId);
    result = result.filter(
      (tab) =>
        typeof tab.id === "number" &&
        duplicates.duplicateGroupTabIds.has(tab.id),
    );
  }
  if (state.selectedGroupId !== null) {
    result = result.filter((tab) => tab.groupId === state.selectedGroupId);
  }
  if (state.mediaFilterActive) {
    result = result.filter(isTabMediaCandidate);
  }
  return result;
}

export function getActiveSectionTitle(): string {
  if (state.commandMode.active) return "Commands";
  if (state.viewMode === "recent") {
    return state.filteredTabs.length > 0
      ? `Recently Closed (${state.filteredTabs.length})`
      : "Recently Closed";
  }
  if (state.history.active) return "Tab History";
  if (state.webSearch.active) return "Web Search";
  if (state.launcherSearch.active) return "Bookmarks";
  if (state.selectedGroupId !== null) {
    const group = state.groups.find((g) => g.id === state.selectedGroupId);
    const groupLabel = group?.title?.trim() || "Group";
    const modifiers: string[] = [];
    if (state.duplicatesFilterActive) modifiers.push("Duplicates");
    if (state.mediaFilterActive) modifiers.push("Media");
    return modifiers.length > 0
      ? `${groupLabel} · ${modifiers.join(" · ")}`
      : groupLabel;
  }
  if (state.duplicatesFilterActive && state.mediaFilterActive) {
    return "Duplicates · Media";
  }
  if (state.duplicatesFilterActive) return "Duplicate Tabs";
  if (state.mediaFilterActive) return "Media Tabs";
  if ((state.domCache.searchBox?.value?.trim().length || 0) > 0) {
    return "Search";
  }
  return "Opened Tabs";
}

export function showOverlayNotice(
  message: string,
  options: { showSettingsAction?: boolean; durationMs?: number } = {},
): void {
  const noticeBar = state.domCache.noticeBar;
  if (!noticeBar) return;

  if (noticeTimeout) {
    clearTimeout(noticeTimeout);
    noticeTimeout = null;
  }

  noticeBar.replaceChildren();

  const text = document.createElement("span");
  text.className = "tab-flow-notice-text";
  text.textContent = message;
  noticeBar.appendChild(text);

  if (options.showSettingsAction) {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "tab-flow-notice-action";
    actionBtn.textContent = "Open Settings";
    actionBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ action: "openOptionsPage" }, () => {
        if (chrome.runtime.lastError) {
          // Ignore
        }
      });
      closeOverlay();
    });
    noticeBar.appendChild(actionBtn);
  }

  noticeBar.classList.remove("hidden");

  const duration = options.durationMs ?? 5000;
  if (duration > 0) {
    noticeTimeout = setTimeout(() => {
      hideOverlayNotice();
    }, duration);
  }
}

export function hideOverlayNotice(): void {
  if (noticeTimeout) {
    clearTimeout(noticeTimeout);
    noticeTimeout = null;
  }
  const noticeBar = state.domCache.noticeBar;
  if (!noticeBar) return;
  noticeBar.classList.add("hidden");
  noticeBar.replaceChildren();
}

export function syncGroupsToolbar(): void {
  const groupsBar = state.domCache.groupsBar;
  if (!groupsBar) return;

  if (
    state.commandMode.active ||
    state.viewMode !== "active" ||
    state.history.active ||
    state.webSearch.active ||
    state.launcherSearch.active
  ) {
    groupsBar.classList.add("hidden");
    groupsBar.replaceChildren();
    return;
  }

  const groupTabCounts = new Map<number, number>();
  for (const tab of state.activeTabs) {
    if (typeof tab.groupId === "number" && tab.groupId !== -1) {
      groupTabCounts.set(tab.groupId, (groupTabCounts.get(tab.groupId) || 0) + 1);
    }
  }

  const visibleGroups = state.groups.filter(
    (group) => (groupTabCounts.get(group.id) || 0) > 0,
  );

  if (visibleGroups.length === 0) {
    if (state.selectedGroupId !== null) {
      state.selectedGroupId = null;
    }
    groupsBar.classList.add("hidden");
    groupsBar.replaceChildren();
    return;
  }

  groupsBar.replaceChildren();

  for (const group of visibleGroups) {
    const isActive = state.selectedGroupId === group.id;
    const color = getGroupColor(group.color);
    const label = group.title?.trim() || "Group";
    const count = groupTabCounts.get(group.id) || 0;
    const winInfo =
      typeof group.windowId === "number" &&
      state.currentWindowId !== null &&
      group.windowId !== state.currentWindowId
        ? state.windows.find((w) => w.id === group.windowId)
        : undefined;
    const groupDesc = winInfo ? `"${label}" · ${winInfo.shortLabel}` : `"${label}"`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `group-filter-btn${isActive ? " active" : ""}`;
    btn.dataset.groupId = String(group.id);
    btn.setAttribute("aria-pressed", String(isActive));
    btn.title = isActive
      ? `Clear filter: ${label}`
      : `Show tabs in ${groupDesc} (${count})`;
    btn.style.setProperty("--group-filter-color", color);
    btn.style.setProperty(
      "--group-filter-bg",
      withAlpha(color, isActive ? "3D" : "1F"),
    );
    btn.style.setProperty(
      "--group-filter-border",
      withAlpha(color, isActive ? "CC" : "59"),
    );

    const dot = document.createElement("span");
    dot.className = "group-filter-dot";
    dot.setAttribute("aria-hidden", "true");

    const text = document.createElement("span");
    text.className = "group-filter-label";
    text.textContent = label;

    btn.appendChild(dot);
    btn.appendChild(text);
    groupsBar.appendChild(btn);
  }

  groupsBar.classList.remove("hidden");
}

export function syncMediaToolbar(): void {
  const mediaBar = state.domCache.mediaBar;
  if (!mediaBar) return;

  if (
    state.commandMode.active ||
    state.viewMode !== "active" ||
    state.history.active ||
    state.webSearch.active ||
    state.launcherSearch.active
  ) {
    mediaBar.classList.add("hidden");
    mediaBar.replaceChildren();
    return;
  }

  const mediaTabs = state.activeTabs.filter(isTabMediaCandidate);
  if (mediaTabs.length === 0 && !state.mediaFilterActive) {
    mediaBar.classList.add("hidden");
    mediaBar.replaceChildren();
    return;
  }

  const playingTabs = mediaTabs.filter((tab) => getEffectivePlaybackState(tab));
  const anyUnmuted = mediaTabs.some((tab) => !tab.mutedInfo?.muted);

  mediaBar.replaceChildren();

  const filterBtn = document.createElement("button");
  filterBtn.type = "button";
  filterBtn.className = `media-toolbar-btn media-filter-btn${state.mediaFilterActive ? " active" : ""}`;
  filterBtn.dataset.action = "toggle-media-filter";
  filterBtn.setAttribute("aria-pressed", String(state.mediaFilterActive));
  filterBtn.title = state.mediaFilterActive
    ? "Show all open tabs"
    : "Show only tabs with media or audio";
  filterBtn.textContent = `Media (${mediaTabs.length})`;
  mediaBar.appendChild(filterBtn);

  if (playingTabs.length > 0) {
    const pauseAllBtn = document.createElement("button");
    pauseAllBtn.type = "button";
    pauseAllBtn.className = "media-toolbar-btn";
    pauseAllBtn.dataset.action = "pause-all-media";
    pauseAllBtn.title = "Pause all playing tabs";
    pauseAllBtn.textContent = "Pause all";
    mediaBar.appendChild(pauseAllBtn);
  }

  if (mediaTabs.length > 0) {
    const muteAllBtn = document.createElement("button");
    muteAllBtn.type = "button";
    muteAllBtn.className = `media-toolbar-btn${!anyUnmuted ? " active" : ""}`;
    muteAllBtn.dataset.action = "mute-all-media";
    muteAllBtn.title = anyUnmuted
      ? "Mute all media tabs"
      : "Unmute all media tabs";
    muteAllBtn.textContent = anyUnmuted ? "Mute all" : "Unmute all";
    mediaBar.appendChild(muteAllBtn);
  }

  mediaBar.classList.remove("hidden");
}

export function syncDuplicatesToolbar(): void {
  const duplicatesBar = state.domCache.duplicatesBar;
  if (!duplicatesBar) return;

  if (
    state.commandMode.active ||
    state.viewMode !== "active" ||
    state.history.active ||
    state.webSearch.active ||
    state.launcherSearch.active
  ) {
    duplicatesBar.classList.add("hidden");
    duplicatesBar.classList.remove("active");
    duplicatesBar.replaceChildren();
    return;
  }

  const summary = findDuplicateTabs(state.activeTabs, state.activeTabId);
  if (summary.duplicateCount === 0) {
    duplicatesBar.classList.add("hidden");
    duplicatesBar.classList.remove("active");
    duplicatesBar.replaceChildren();
    return;
  }

  duplicatesBar.replaceChildren();
  duplicatesBar.classList.toggle("active", state.duplicatesFilterActive);

  const filterBtn = document.createElement("button");
  filterBtn.type = "button";
  filterBtn.className = `duplicates-filter-btn${state.duplicatesFilterActive ? " active" : ""}`;
  filterBtn.dataset.action = "toggle-duplicates-filter";
  filterBtn.setAttribute("aria-pressed", String(state.duplicatesFilterActive));
  const copyNoun = summary.duplicateCount === 1 ? "copy" : "copies";
  filterBtn.title = state.duplicatesFilterActive
    ? "Show all open tabs"
    : `Show duplicate tabs (${summary.duplicateCount} extra ${copyNoun})`;

  const labelEl = document.createElement("span");
  labelEl.className = "duplicates-label";
  labelEl.textContent = "Duplicates";

  const countEl = document.createElement("span");
  countEl.className = "duplicates-count";
  countEl.textContent = String(summary.duplicateCount);

  filterBtn.appendChild(labelEl);
  filterBtn.appendChild(countEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "duplicates-close-btn";
  closeBtn.dataset.action = "close-duplicates";
  const tabNoun = summary.duplicateCount === 1 ? "tab" : "tabs";
  const closeTitle = `Close ${summary.duplicateCount} duplicate ${tabNoun} (keep most recent)`;
  closeBtn.title = closeTitle;
  closeBtn.setAttribute("aria-label", closeTitle);
  closeBtn.disabled = isClosingDuplicates;
  closeBtn.appendChild(createCloseIcon());

  duplicatesBar.appendChild(filterBtn);
  duplicatesBar.appendChild(closeBtn);
  duplicatesBar.classList.remove("hidden");
}

function syncAllToolbars(): void {
  syncWindowToolbar();
  syncGroupsToolbar();
  syncMediaToolbar();
  syncDuplicatesToolbar();
}

export function syncWindowToolbar(): void {
  const windowBar = state.domCache.windowBar;
  if (!windowBar) return;

  const visible =
    !state.commandMode.active &&
    !state.launcherSearch.active &&
    shouldShowWindowToggle({
      windows: state.windows,
      viewMode: state.viewMode,
      historyActive: state.history.active,
      webSearchActive: state.webSearch.active,
    });

  if (!visible) {
    windowBar.classList.add("hidden");
    windowBar.replaceChildren();
    return;
  }

  windowBar.replaceChildren();

  const heading = document.createElement("span");
  heading.className = "window-bar-label";
  heading.textContent = "Window";
  windowBar.appendChild(heading);

  const pills = document.createElement("div");
  pills.className = "window-pills";

  const isAll = state.windowScope === "all";
  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = `window-scope-btn window-scope-all-btn${isAll ? " active" : ""}`;
  allBtn.dataset.windowScope = "all";
  allBtn.setAttribute("aria-pressed", String(isAll));
  allBtn.title = "Show all open windows (Shift+Tab)";
  allBtn.textContent = "All";
  pills.appendChild(allBtn);

  state.windows.forEach((win, index) => {
    const isActive = state.windowScope === win.id;
    const numBtn = document.createElement("button");
    numBtn.type = "button";
    numBtn.className = `window-scope-btn window-scope-num-btn${isActive ? " active" : ""}`;
    numBtn.dataset.windowScope = String(win.id);
    numBtn.setAttribute("aria-pressed", String(isActive));
    numBtn.title = `${win.label} (${win.tabCount} tabs) · Shift+Tab`;
    numBtn.textContent = String(index + 1);
    pills.appendChild(numBtn);
  });

  windowBar.appendChild(pills);
  windowBar.classList.remove("hidden");

  const activeBtn = pills.querySelector(
    ".window-scope-btn.active",
  ) as HTMLElement | null;
  activeBtn?.scrollIntoView({
    behavior: "auto",
    block: "nearest",
    inline: "nearest",
  });
}

function updateToggleButton(
  btnElement: HTMLElement,
  {
    title,
    pressed,
    iconName,
  }: { title: string; pressed: boolean; iconName: "play" | "pause" | "mute" | "unmute" }
) {
  btnElement.setAttribute("aria-label", title);
  btnElement.setAttribute("aria-pressed", String(pressed));
  btnElement.setAttribute("title", title);
  btnElement.replaceChildren(createMediaIcon(iconName));
}

function buildActionIconButton(
  className: string,
  action: string,
  iconName: "play" | "pause" | "mute" | "unmute" | "prev" | "next",
  title: string,
  tabId: number,
  pressed?: boolean,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = className;
  btn.dataset.action = action;
  btn.dataset.tabId = String(tabId);
  btn.title = title;
  btn.setAttribute("aria-label", title);
  if (typeof pressed === "boolean") {
    btn.setAttribute("aria-pressed", String(pressed));
  }
  btn.appendChild(createMediaIcon(iconName));
  return btn;
}

function updateTrackedTabState(
  tabId: number,
  updater: (tab: (typeof state.currentTabs)[number]) => void
) {
  const seen = new Set<object>();

  [state.allTabs, state.currentTabs, state.filteredTabs, state.activeTabs].forEach((tabs) => {
    tabs.forEach((tab) => {
      if (!tab || tab.id !== tabId || seen.has(tab)) {
        return;
      }

      seen.add(tab);
      updater(tab);
    });
  });
}

function syncTabCardMediaState(tabId: number) {
  const tab =
    state.allTabs.find((candidate) => candidate.id === tabId) ||
    state.currentTabs.find((candidate) => candidate.id === tabId) ||
    state.filteredTabs.find((candidate) => candidate.id === tabId) ||
    state.activeTabs.find((candidate) => candidate.id === tabId);
  const grid = state.domCache.grid;

  if (!tab || !grid) {
    syncMediaToolbar();
    return;
  }

  const card = grid.querySelector(
    `.tab-card[data-tab-id="${tabId}"]`,
  ) as HTMLElement | null;
  if (!card) {
    syncMediaToolbar();
    return;
  }

  const isPlaying = getEffectivePlaybackState(tab);
  const isMuted = Boolean(tab.mutedInfo?.muted);
  const isAudible = Boolean(tab.audible);
  const hasMedia = Boolean(tab.hasMedia || isPlaying || isMuted || isAudible);

  card.classList.toggle("has-media", hasMedia);
  card.classList.toggle("is-playing", isPlaying);
  card.classList.toggle("is-audible", isAudible);
  card.classList.toggle("is-muted", isMuted);

  const controls = card.querySelector(".tab-media-controls") as HTMLElement | null;
  if (controls) {
    let prevBtn = controls.querySelector(".tab-prev-btn") as HTMLElement | null;
    let playBtn = controls.querySelector(".tab-play-btn") as HTMLElement | null;
    let nextBtn = controls.querySelector(".tab-next-btn") as HTMLElement | null;
    let muteBtn = controls.querySelector(".tab-mute-btn") as HTMLElement | null;

    if (hasMedia && tab.canPrev && !prevBtn) {
      prevBtn = buildActionIconButton(
        "tab-prev-btn visible",
        "prev-track",
        "prev",
        "Previous track (Alt+[)",
        tabId,
      );
      controls.prepend(prevBtn);
    } else if ((!hasMedia || !tab.canPrev) && prevBtn) {
      prevBtn.remove();
    }

    if (hasMedia) {
      const playTitle = buildPlayButtonTitle(isPlaying, tab.mediaTitle);
      if (!playBtn) {
        playBtn = buildActionIconButton(
          "tab-play-btn visible",
          "play-pause",
          isPlaying ? "pause" : "play",
          playTitle,
          tabId,
          isPlaying,
        );
        if (muteBtn) {
          controls.insertBefore(playBtn, muteBtn);
        } else {
          controls.appendChild(playBtn);
        }
      } else {
        updateToggleButton(playBtn, {
          title: playTitle,
          pressed: isPlaying,
          iconName: isPlaying ? "pause" : "play",
        });
      }
      playBtn.classList.toggle("playing", isPlaying);
    } else if (playBtn) {
      playBtn.remove();
    }

    if (hasMedia && tab.canNext && !nextBtn) {
      nextBtn = buildActionIconButton(
        "tab-next-btn visible",
        "next-track",
        "next",
        "Next track (Alt+])",
        tabId,
      );
      if (muteBtn) {
        controls.insertBefore(nextBtn, muteBtn);
      } else {
        controls.appendChild(nextBtn);
      }
    } else if ((!hasMedia || !tab.canNext) && nextBtn) {
      nextBtn.remove();
    }

    if (hasMedia) {
      if (!muteBtn) {
        muteBtn = buildActionIconButton(
          "tab-mute-btn visible",
          "mute",
          isMuted ? "mute" : "unmute",
          isMuted ? "Unmute tab (Alt+M)" : "Mute tab (Alt+M)",
          tabId,
          isMuted,
        );
        controls.appendChild(muteBtn);
      } else {
        muteBtn.classList.add("visible");
        muteBtn.classList.toggle("muted", isMuted);
        updateToggleButton(muteBtn, {
          title: isMuted ? "Unmute tab (Alt+M)" : "Mute tab (Alt+M)",
          pressed: isMuted,
          iconName: isMuted ? "mute" : "unmute",
        });
      }
    } else if (muteBtn) {
      muteBtn.remove();
    }
  }

  syncMediaToolbar();
}

function cleanupGlobalListeners() {
  document.removeEventListener("keydown", handlers.handleKeyDown, true);
  document.removeEventListener("keyup", handlers.handleKeyUp, true);
  document.removeEventListener("focus", focus.handleGlobalFocus, true);
  document.removeEventListener("focusin", focus.handleGlobalFocusIn, true);
  document.removeEventListener("keydown", focus.handleGlobalKeydown, true);
  document.removeEventListener("keypress", focus.handleGlobalKeydown, true);
  document.removeEventListener("keyup", focus.handleGlobalKeydown, true);
  document.removeEventListener("input", focus.handleGlobalInput, true);
  document.removeEventListener("beforeinput", focus.handleGlobalInput, true);
  document.removeEventListener("textInput", focus.handleGlobalInput, true);
  document.removeEventListener("click", focus.handleGlobalClick, true);
  document.removeEventListener("mousedown", focus.handleGlobalClick, true);
  document.removeEventListener("compositionstart", focus.handleGlobalComposition, true);
  document.removeEventListener("compositionupdate", focus.handleGlobalComposition, true);
  document.removeEventListener("compositionend", focus.handleGlobalComposition, true);
}

export function closeOverlay() {
  try {
    if (!state.isOverlayVisible) return;

    // If already closing, don't restart logic, but ensure we don't break
    if (state.isClosing) return;

    state.isClosing = true;
    if (state.closeTimeout) {
      clearTimeout(state.closeTimeout);
      state.closeTimeout = null;
    }

    // Immediately restore page interaction and remove the overlay from the top layer.
    focus.unlockPageInteraction();
    if (state.overlay) {
      state.overlay.style.visibility = "hidden";
      state.overlay.style.pointerEvents = "none";

      if (state.overlay instanceof HTMLDialogElement) {
        if (state.overlay.open) {
          state.overlay.close();
        } else {
          state.overlay.removeAttribute("open");
        }
      }
    }
    state.isOverlayVisible = false;
    state.isClosing = false;

    // Clear focus enforcement interval
    if (state.focusInterval) {
      clearInterval(state.focusInterval);
      state.focusInterval = null;
    }

    hideOverlayNotice();
    closeShortcutsPopover({ restoreFocus: false });
    state.commandMode.active = false;
    state.commandMode.targetTabId = null;
    state.commandMode.commands = [];
    state.commandMode.selectedIndex = 0;
    syncCommandModeChrome(false, null);
    state.mediaFilterActive = false;
    state.duplicatesFilterActive = false;
    state.selectedGroupId = null;
    state.windowScope = "all";
    isClosingDuplicates = false;

    // Cleanup
    state.lastFullscreenElement = null;
    cleanupGlobalListeners();

    if (state.intersectionObserver) {
      state.intersectionObserver.disconnect();
      state.intersectionObserver = null;
    }

    // Clean up resize observer
    if (state.resizeObserver) {
      state.resizeObserver.disconnect();
      state.resizeObserver = null;
    }

    cleanupTabRendering();
    releaseTabPayloadState(state);
    notifyOverlayClosed();
  } catch (error) {
    console.error("[Tab Flow] Error in closeOverlay:", error);
    // Force cleanup even on error
    state.isOverlayVisible = false;
    state.isClosing = false;
    focus.unlockPageInteraction();
    if (state.focusInterval) {
      clearInterval(state.focusInterval);
      state.focusInterval = null;
    }
    // Try to remove listeners anyway
    try {
      cleanupGlobalListeners();
      cleanupTabRendering();
      releaseTabPayloadState(state);
    } catch { }
  }
}

const copyResetTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

async function writeTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below for non-secure origins or restricted contexts.
  }

  try {
    const activeBefore = state.shadowRoot?.activeElement as HTMLElement | null;
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    const mountTarget =
      state.shadowRoot || document.body || document.documentElement;
    if (!mountTarget) return false;
    mountTarget.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    textarea.remove();
    if (activeBefore && typeof activeBefore.focus === "function") {
      activeBefore.focus({ preventScroll: true });
    } else if (state.domCache.searchBox) {
      state.domCache.searchBox.focus({ preventScroll: true });
    }
    return copied;
  } catch {
    return false;
  }
}

function markCopyButtonCopied(btnElement?: HTMLElement | null): void {
  if (!btnElement) return;
  const existing = copyResetTimers.get(btnElement);
  if (existing) {
    clearTimeout(existing);
  }

  btnElement.classList.add("copied");
  btnElement.title = "Copied!";
  btnElement.setAttribute("aria-label", "Copied URL");
  btnElement.replaceChildren(createCopyIcon(true));

  const timer = setTimeout(() => {
    copyResetTimers.delete(btnElement);
    if (!btnElement.isConnected) return;
    btnElement.classList.remove("copied");
    btnElement.title = "Copy URL (Alt+C)";
    btnElement.setAttribute("aria-label", "Copy URL");
    btnElement.replaceChildren(createCopyIcon(false));
  }, 1500);
  copyResetTimers.set(btnElement, timer);
}

export async function copyTabUrl(
  url: string | undefined,
  btnElement?: HTMLElement | null,
): Promise<boolean> {
  const trimmed = typeof url === "string" ? url.trim() : "";
  if (!trimmed) return false;

  const ok = await writeTextToClipboard(trimmed);
  if (ok) {
    markCopyButtonCopied(btnElement);
  }
  return ok;
}

export function switchToTab(tabId: number) {
  try {
    if (!tabId || typeof tabId !== "number") {
      console.error("[Tab Flow] Invalid tab ID:", tabId);
      return;
    }

    try {
      chrome.runtime.sendMessage({ action: "switchToTab", tabId }, () => {
        if (chrome.runtime.lastError) {
          console.debug(
            "[Tab Flow] SW not ready:",
            chrome.runtime.lastError.message
          );
        }
      });
    } catch (msgErr: any) {
      console.debug("[Tab Flow] sendMessage warn:", msgErr?.message || msgErr);
    }
    closeOverlay();
  } catch (error) {
    console.error("[Tab Flow] Exception in switchToTab:", error);
    closeOverlay();
  }
}

export function restoreSession(sessionId: string) {
  try {
    if (!sessionId) return;
    try {
      chrome.runtime.sendMessage(
        { action: "restoreSession", sessionId },
        () => {
          if (chrome.runtime.lastError) {
            console.debug(
              "[Tab Flow] SW not ready (restoreSession):",
              chrome.runtime.lastError.message
            );
          }
        }
      );
    } catch (msgErr: any) {
      console.debug("[Tab Flow] sendMessage warn:", msgErr?.message || msgErr);
    }
    closeOverlay();
  } catch (error) {
    console.error("[Tab Flow] Exception in restoreSession:", error);
    closeOverlay();
  }
}

export function restoreRecentItem(tab: Tab | undefined | null): void {
  if (!tab) return;
  if (tab.sessionId) {
    restoreSession(tab.sessionId);
    return;
  }
  if (tab.url) {
    const trimmed = tab.url.trim();
    if (!trimmed) return;
    try {
      chrome.runtime.sendMessage(
        { action: "restoreClosedTab", url: trimmed },
        (response) => {
          if (chrome.runtime.lastError || !response?.success) {
            window.open(trimmed, "_blank", "noopener,noreferrer");
          }
        },
      );
    } catch {
      window.open(trimmed, "_blank", "noopener,noreferrer");
    }
    closeOverlay();
  }
}

function handleEmptyAfterTabRemoval(): void {
  if (
    (state.mediaFilterActive ||
      state.duplicatesFilterActive ||
      state.selectedGroupId !== null) &&
    state.activeTabs.length > 0
  ) {
    state.mediaFilterActive = false;
    state.duplicatesFilterActive = false;
    state.selectedGroupId = null;
    state.filteredTabs = state.activeTabs;
    state.selectedIndex = 0;
    if (state.domCache.sectionTitle) {
      state.domCache.sectionTitle.textContent = getActiveSectionTitle();
    }
    if (shouldUseVirtualRendering(state.filteredTabs.length)) {
      renderTabsVirtual(state.filteredTabs);
    } else {
      renderTabsStandard(state.filteredTabs);
    }
    syncAllToolbars();
    return;
  }
  closeOverlay();
}

function removeTabsFromAllLists(tabIds: number[]): void {
  if (tabIds.length === 0) return;
  const removedIdSet = new Set(tabIds);
  const removedWindowCounts = new Map<number, number>();

  for (const tab of state.allTabs) {
    if (
      tab &&
      typeof tab.id === "number" &&
      removedIdSet.has(tab.id) &&
      typeof tab.windowId === "number"
    ) {
      removedWindowCounts.set(
        tab.windowId,
        (removedWindowCounts.get(tab.windowId) || 0) + 1,
      );
    }
  }

  const keepTab = (tab: Tab | undefined | null) =>
    Boolean(tab) &&
    !(typeof tab?.id === "number" && removedIdSet.has(tab.id));

  state.allTabs = state.allTabs.filter(keepTab);
  state.currentTabs = state.currentTabs.filter(keepTab);
  state.filteredTabs = state.filteredTabs.filter(keepTab);
  state.activeTabs = state.activeTabs.filter(keepTab);

  if (removedWindowCounts.size > 0) {
    state.windows = state.windows
      .map((win) => {
        const delta = removedWindowCounts.get(win.id) || 0;
        return delta > 0
          ? { ...win, tabCount: Math.max(0, win.tabCount - delta) }
          : win;
      })
      .filter((win) => win.isCurrent || win.tabCount > 0);

    if (
      state.windows.length <= 1 ||
      (typeof state.windowScope === "number" &&
        !state.windows.some(
          (win) => win.id === state.windowScope && win.tabCount > 0,
        ))
    ) {
      state.windowScope = "all";
      state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
      state.currentTabs = state.activeTabs;
    }
  }
}

function removeTabFromAllLists(tabId: number): void {
  removeTabsFromAllLists([tabId]);
}

function syncFilteredViewAfterTabRemoval(preferredTabId?: number): void {
  const wasDuplicatesFilterActive = state.duplicatesFilterActive;
  if (
    state.duplicatesFilterActive &&
    findDuplicateTabs(state.activeTabs, state.activeTabId).duplicateCount === 0
  ) {
    state.duplicatesFilterActive = false;
  }

  if (
    state.viewMode === "active" &&
    (wasDuplicatesFilterActive ||
      state.duplicatesFilterActive ||
      state.filteredTabs.length === 0)
  ) {
    const query = state.domCache.searchBox?.value?.trim() || "";
    state.filteredTabs = filterActiveTabs({
      allTabs: state.allTabs,
      windowScope: state.windowScope,
      selectedGroupId: state.selectedGroupId,
      mediaFilterActive: state.mediaFilterActive,
      duplicatesFilterActive: state.duplicatesFilterActive,
      activeTabId: state.activeTabId,
      query,
    });
  }

  if (state.domCache.sectionTitle && !state.history.active && !state.webSearch.active) {
    state.domCache.sectionTitle.textContent = getActiveSectionTitle();
  }

  if (state.filteredTabs.length > 0) {
    if (typeof preferredTabId === "number") {
      const preservedIndex = state.filteredTabs.findIndex(
        (tab) => tab.id === preferredTabId,
      );
      if (preservedIndex !== -1) {
        state.selectedIndex = preservedIndex;
      } else {
        state.selectedIndex = Math.max(
          0,
          Math.min(state.selectedIndex, state.filteredTabs.length - 1),
        );
      }
    } else if (state.selectedIndex >= state.filteredTabs.length) {
      state.selectedIndex = Math.max(0, state.filteredTabs.length - 1);
    }

    if (shouldUseVirtualRendering(state.filteredTabs.length)) {
      renderTabsVirtual(state.filteredTabs);
    } else {
      renderTabsStandard(state.filteredTabs);
    }
    syncAllToolbars();
  } else {
    handleEmptyAfterTabRemoval();
  }
}

export function closeTab(tabId: number) {
  try {
    if (!tabId || typeof tabId !== "number") {
      console.error("[Tab Flow] Invalid tab ID for closing:", tabId);
      return;
    }

    const tabExists = state.currentTabs.some((tab) => tab && tab.id === tabId);
    if (!tabExists) {
      console.warn("[Tab Flow] Tab no longer exists:", tabId);
      removeTabFromAllLists(tabId);
      syncFilteredViewAfterTabRemoval();
      return;
    }

    chrome.runtime.sendMessage(
      {
        action: "closeTab",
        tabId: tabId,
      },
      (response) => {
        if (chrome.runtime.lastError) {
          console.error(
            "[Tab Flow] Error closing tab:",
            chrome.runtime.lastError.message
          );
          return;
        }

        if (response?.success) {
          removeTabFromAllLists(tabId);
          syncFilteredViewAfterTabRemoval();
          if (state.isOverlayVisible && state.domCache.searchBox) {
            state.domCache.searchBox.focus();
          }
        }
      }
    );
  } catch (error) {
    console.error("[Tab Flow] Exception in closeTab:", error);
  }
}

export function duplicateTab(tabId: number) {
  try {
    if (!tabId || typeof tabId !== "number") {
      console.error("[Tab Flow] Invalid tab ID for duplication:", tabId);
      return;
    }

    chrome.runtime.sendMessage(
      { action: "duplicateTab", tabId },
      (response) => {
        if (chrome.runtime.lastError) {
          console.error(
            "[Tab Flow] Error duplicating tab:",
            chrome.runtime.lastError.message
          );
          return;
        }
        if (response?.success) {
          const selectedTabId = state.filteredTabs[state.selectedIndex]?.id;
          chrome.runtime.sendMessage(
            {
              action: "getTabsForFlow",
              windowId: state.currentWindowId ?? undefined,
            },
            (getRes) => {
            if (chrome.runtime.lastError) {
              console.error(
                "[Tab Flow] Error getting tabs for Flow after duplication:",
                chrome.runtime.lastError.message
              );
              return;
            }
            if (getRes?.success && Array.isArray(getRes.tabs)) {
              state.allTabs = getRes.tabs;
              if (typeof getRes.currentWindowId === "number") {
                state.currentWindowId = getRes.currentWindowId;
              }
              if (Array.isArray(getRes.windows)) {
                state.windows = getRes.windows;
                if (
                  state.windows.length <= 1 ||
                  (typeof state.windowScope === "number" &&
                    !state.windows.some((win) => win.id === state.windowScope))
                ) {
                  state.windowScope = "all";
                }
              }
              state.groups = getRes.groups || [];
              state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
              state.currentTabs = state.activeTabs;

              // Re-apply current search query, window scope, group filter, media filter, and duplicates filter if any
              const query = state.domCache.searchBox?.value?.trim() || "";
              state.filteredTabs = filterActiveTabs({
                allTabs: state.allTabs,
                windowScope: state.windowScope,
                selectedGroupId: state.selectedGroupId,
                mediaFilterActive: state.mediaFilterActive,
                duplicatesFilterActive: state.duplicatesFilterActive,
                activeTabId: state.activeTabId,
                query,
              });
              if (state.domCache.sectionTitle) {
                state.domCache.sectionTitle.textContent = getActiveSectionTitle();
              }
              syncAllToolbars();

              // Restore selected index
              if (typeof selectedTabId === "number") {
                const newIndex = state.filteredTabs.findIndex((tab) => tab.id === selectedTabId);
                if (newIndex !== -1) {
                  state.selectedIndex = newIndex;
                } else {
                  state.selectedIndex = Math.min(state.selectedIndex, state.filteredTabs.length - 1);
                }
              } else {
                state.selectedIndex = Math.min(state.selectedIndex, state.filteredTabs.length - 1);
              }
              if (state.selectedIndex < 0) {
                state.selectedIndex = 0;
              }

              // Re-render
              if (shouldUseVirtualRendering(state.filteredTabs.length)) {
                renderTabsVirtual(state.filteredTabs);
              } else {
                renderTabsStandard(state.filteredTabs);
              }
            }
          });
        }
      }
    );
  } catch (error) {
    console.error("[Tab Flow] Exception in duplicateTab:", error);
  }
}

export function togglePin(tabId: number): void {
  try {
    if (!tabId || typeof tabId !== "number") return;

    chrome.runtime.sendMessage({ action: "togglePin", tabId }, (response) => {
      if (chrome.runtime.lastError) {
        console.error(
          "[Tab Flow] Error toggling pin:",
          chrome.runtime.lastError.message,
        );
        return;
      }

      if (response && response.success) {
        const isPinned = Boolean(response.pinned);
        const nextIndex =
          typeof response.index === "number" ? response.index : undefined;
        updateTrackedTabState(tabId, (tab) => {
          tab.pinned = isPinned;
          if (typeof nextIndex === "number") {
            tab.index = nextIndex;
          }
        });

        state.allTabs = sortTabsPinnedFirst(state.allTabs);
        state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
        state.currentTabs = state.activeTabs;

        if (state.viewMode === "active" && !state.history.active && !state.webSearch.active) {
          const query = state.domCache.searchBox?.value?.trim() || "";
          state.filteredTabs = filterActiveTabs({
            allTabs: state.allTabs,
            windowScope: state.windowScope,
            selectedGroupId: state.selectedGroupId,
            mediaFilterActive: state.mediaFilterActive,
            duplicatesFilterActive: state.duplicatesFilterActive,
            activeTabId: state.activeTabId,
            query,
          });

          const movedIndex = state.filteredTabs.findIndex(
            (tab) => tab.id === tabId,
          );
          if (movedIndex !== -1) {
            state.selectedIndex = movedIndex;
          }

          if (shouldUseVirtualRendering(state.filteredTabs.length)) {
            renderTabsVirtual(state.filteredTabs);
          } else {
            renderTabsStandard(state.filteredTabs);
          }
        }
      } else if (response?.error) {
        showOverlayNotice(String(response.error));
      }
    });
  } catch (error) {
    console.error("[Tab Flow] Exception in togglePin:", error);
  }
}

export function openOptionsPageAndClose(): void {
  try {
    chrome.runtime.sendMessage({ action: "openOptionsPage" }, () => {
      if (chrome.runtime.lastError) {
        // Ignore
      }
    });
  } catch {
    // Ignore
  }
  closeOverlay();
}

export function openLauncherUrl(url: string): void {
  const trimmed = url.trim();
  if (!trimmed) return;
  try {
    chrome.runtime.sendMessage({ action: "openUrl", url: trimmed }, (response) => {
      if (chrome.runtime.lastError || !response?.success) {
        window.open(trimmed, "_blank", "noopener,noreferrer");
      }
    });
  } catch {
    window.open(trimmed, "_blank", "noopener,noreferrer");
  }
  closeOverlay();
}

export function openWebSearch(query: string): void {
  const trimmed = query.trim();
  if (!trimmed) return;

  try {
    chrome.runtime.sendMessage(
      { action: "searchWeb", query: trimmed },
      (response) => {
        if (chrome.runtime.lastError || !response?.success) {
          window.open(
            `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`,
            "_blank",
          );
        }
      },
    );
  } catch {
    window.open(
      `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`,
      "_blank",
    );
  }
  closeOverlay();
}

export function toggleMute(tabId: number, btnElement?: HTMLElement | null) {
  try {
    if (!tabId) return;

    chrome.runtime.sendMessage({ action: "toggleMute", tabId }, (response) => {
      if (chrome.runtime.lastError) {
        console.error(
          "[Tab Flow] Error toggling mute:",
          chrome.runtime.lastError
        );
        return;
      }

      if (response && response.success) {
        const isMuted = Boolean(response.muted);
        btnElement?.classList.toggle("muted", isMuted);

        updateTrackedTabState(tabId, (tab) => {
          tab.mutedInfo = {
            ...(tab.mutedInfo || {}),
            muted: isMuted,
          };
          tab.hasMedia = Boolean(tab.hasMedia || isMuted);

          if (typeof response.audible === "boolean") {
            tab.audible = response.audible;
          }
        });
        syncTabCardMediaState(tabId);
      } else if (response?.error) {
        showOverlayNotice(String(response.error));
      }
    });
  } catch (error) {
    console.error("[Tab Flow] Exception in toggleMute:", error);
  }
}

function applyMediaControlResponse(
  tabId: number,
  response: {
    success?: boolean;
    hasMedia?: boolean;
    playing?: boolean;
    canPrev?: boolean;
    canNext?: boolean;
    mediaTitle?: string;
    needsHostAccess?: boolean;
    error?: string;
  } | null | undefined,
  btnElement?: HTMLElement | null,
) {
  if (!response) return;

  if (typeof response.playing === "boolean") {
    const isPlaying = response.playing;
    btnElement?.classList.toggle("playing", isPlaying);

    updateTrackedTabState(tabId, (tab) => {
      tab.hasMedia =
        typeof response.hasMedia === "boolean"
          ? response.hasMedia
          : Boolean(tab.hasMedia || isPlaying);
      tab.isPlaying = isPlaying;
      if (typeof response.canPrev === "boolean") {
        tab.canPrev = response.canPrev;
      }
      if (typeof response.canNext === "boolean") {
        tab.canNext = response.canNext;
      }
      if (typeof response.mediaTitle === "string") {
        tab.mediaTitle = response.mediaTitle || undefined;
      }
      if (!isPlaying) {
        tab.audible = false;
      }
    });
    syncTabCardMediaState(tabId);
  }

  if (response.success === false && response.error) {
    showOverlayNotice(response.error, {
      showSettingsAction: Boolean(response.needsHostAccess),
    });
  }
}

export function togglePlayPause(tabId: number, btnElement?: HTMLElement | null) {
  try {
    if (!tabId) return;

    chrome.runtime.sendMessage(
      { action: "togglePlayPause", tabId },
      (response) => {
        if (chrome.runtime.lastError) {
          console.error(
            "[Tab Flow] Error toggling play/pause:",
            chrome.runtime.lastError
          );
          return;
        }
        applyMediaControlResponse(tabId, response, btnElement);
      }
    );
  } catch (error) {
    console.error("[Tab Flow] Exception in togglePlayPause:", error);
  }
}

export function controlTabMedia(
  tabId: number,
  command: "next" | "previous" | "play" | "pause",
  btnElement?: HTMLElement | null,
) {
  try {
    if (!tabId) return;

    chrome.runtime.sendMessage(
      { action: "mediaControl", tabId, command },
      (response) => {
        if (chrome.runtime.lastError) {
          console.error(
            "[Tab Flow] Error controlling media:",
            chrome.runtime.lastError
          );
          return;
        }
        applyMediaControlResponse(tabId, response, btnElement);
      }
    );
  } catch (error) {
    console.error("[Tab Flow] Exception in controlTabMedia:", error);
  }
}

function refreshActiveTabFiltering(): void {
  if (state.domCache?.sectionTitle && !state.history.active && !state.webSearch.active) {
    state.domCache.sectionTitle.textContent = getActiveSectionTitle();
  }

  const searchBox = state.domCache.searchBox;
  if (searchBox) {
    searchBox.dispatchEvent(new Event("input", { bubbles: true }));
    searchBox.focus();
  }
  syncAllToolbars();
}

export function setWindowScope(nextScope: WindowScope): void {
  if (state.viewMode !== "active" || state.history.active || state.windows.length <= 1) {
    return;
  }

  if (state.webSearch.active) {
    state.webSearch.active = false;
  }

  state.windowScope = nextScope;
  state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
  state.currentTabs = state.activeTabs;

  if (
    state.selectedGroupId !== null &&
    !state.activeTabs.some((tab) => tab.groupId === state.selectedGroupId)
  ) {
    state.selectedGroupId = null;
  }

  if (
    state.mediaFilterActive &&
    !state.activeTabs.some(isTabMediaCandidate)
  ) {
    state.mediaFilterActive = false;
  }

  if (
    state.duplicatesFilterActive &&
    findDuplicateTabs(state.activeTabs, state.activeTabId).duplicateCount === 0
  ) {
    state.duplicatesFilterActive = false;
  }

  const query = state.domCache.searchBox?.value?.trim() || "";
  state.filteredTabs = filterActiveTabs({
    allTabs: state.allTabs,
    windowScope: state.windowScope,
    selectedGroupId: state.selectedGroupId,
    mediaFilterActive: state.mediaFilterActive,
    duplicatesFilterActive: state.duplicatesFilterActive,
    activeTabId: state.activeTabId,
    query,
  });

  if (!query && state.filteredTabs.length > 1 && state.filteredTabs[0]?.id === state.activeTabId) {
    state.selectedIndex = 1;
  } else {
    state.selectedIndex = 0;
  }

  if (state.domCache.grid) {
    state.domCache.grid.classList.remove("search-mode", "recent-mode");
    state.domCache.grid.scrollTop = 0;
  }

  if (state.domCache.sectionTitle) {
    state.domCache.sectionTitle.textContent = getActiveSectionTitle();
  }

  if (shouldUseVirtualRendering(state.filteredTabs.length)) {
    renderTabsVirtual(state.filteredTabs);
  } else {
    renderTabsStandard(state.filteredTabs);
  }

  syncAllToolbars();
  state.domCache.searchBox?.focus();
}

export function cycleWindowScopeAction(): void {
  if (state.viewMode !== "active" || state.history.active || state.windows.length <= 1) {
    return;
  }
  setWindowScope(cycleWindowScope(state.windows, state.windowScope));
}

export function toggleGroupFilter(groupId: number): void {
  if (state.viewMode !== "active") return;
  state.selectedGroupId = state.selectedGroupId === groupId ? null : groupId;
  refreshActiveTabFiltering();

  if (state.selectedGroupId !== null && state.domCache.groupsBar) {
    const activeBtn = state.domCache.groupsBar.querySelector(
      `.group-filter-btn[data-group-id="${state.selectedGroupId}"]`,
    ) as HTMLElement | null;
    activeBtn?.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
  }
}

export function toggleMediaFilter(): void {
  if (state.viewMode !== "active") return;
  state.mediaFilterActive = !state.mediaFilterActive;
  refreshActiveTabFiltering();
}

export function toggleDuplicatesFilter(): void {
  if (state.viewMode !== "active") return;
  state.duplicatesFilterActive = !state.duplicatesFilterActive;
  refreshActiveTabFiltering();
}

export function closeDuplicateTabs(): void {
  if (state.viewMode !== "active" || isClosingDuplicates) return;

  const summary = findDuplicateTabs(state.activeTabs, state.activeTabId);
  if (summary.duplicateTabIds.length === 0) {
    state.duplicatesFilterActive = false;
    syncDuplicatesToolbar();
    return;
  }

  const selectedTabId = state.filteredTabs[state.selectedIndex]?.id;
  isClosingDuplicates = true;
  syncDuplicatesToolbar();

  try {
    chrome.runtime.sendMessage(
      { action: "closeTabs", tabIds: summary.duplicateTabIds },
      (response) => {
        isClosingDuplicates = false;

        if (chrome.runtime.lastError) {
          console.error(
            "[Tab Flow] Error closing duplicate tabs:",
            chrome.runtime.lastError.message,
          );
          syncDuplicatesToolbar();
          showOverlayNotice("Could not close duplicate tabs.");
          return;
        }

        if (!response?.success) {
          syncDuplicatesToolbar();
          if (response?.error) {
            showOverlayNotice(String(response.error));
          }
          return;
        }

        const closedIds = Array.isArray(response.closedTabIds)
          ? response.closedTabIds.filter(
              (id: unknown): id is number => typeof id === "number",
            )
          : [];
        const missingIds = Array.isArray(response.missingTabIds)
          ? response.missingTabIds.filter(
              (id: unknown): id is number => typeof id === "number",
            )
          : [];

        const removedIds = Array.from(new Set([...closedIds, ...missingIds]));
        if (removedIds.length > 0) {
          removeTabsFromAllLists(removedIds);
        }

        const query = state.domCache.searchBox?.value?.trim() || "";
        if (
          state.duplicatesFilterActive &&
          findDuplicateTabs(state.activeTabs, state.activeTabId).duplicateCount === 0
        ) {
          state.duplicatesFilterActive = false;
        }

        state.filteredTabs = filterActiveTabs({
          allTabs: state.allTabs,
          windowScope: state.windowScope,
          selectedGroupId: state.selectedGroupId,
          mediaFilterActive: state.mediaFilterActive,
          duplicatesFilterActive: state.duplicatesFilterActive,
          activeTabId: state.activeTabId,
          query,
        });

        syncFilteredViewAfterTabRemoval(selectedTabId);
        if (state.isOverlayVisible && state.domCache.searchBox) {
          state.domCache.searchBox.focus();
        }
      },
    );
  } catch (error) {
    isClosingDuplicates = false;
    syncDuplicatesToolbar();
    console.error("[Tab Flow] Exception in closeDuplicateTabs:", error);
  }
}

export function pauseAllMediaTabs(): void {
  const targetIds = state.activeTabs
    .filter((tab) => typeof tab.id === "number" && getEffectivePlaybackState(tab))
    .map((tab) => tab.id as number);

  if (targetIds.length === 0) return;

  chrome.runtime.sendMessage(
    { action: "pauseAllMedia", tabIds: targetIds },
    (response) => {
      if (chrome.runtime.lastError || !response?.success) return;

      const results = Array.isArray(response.results) ? response.results : [];
      let needsHostAccess = false;
      let firstError: string | undefined;

      for (const entry of results) {
        if (!entry || typeof entry.tabId !== "number") continue;
        if (typeof entry.playing === "boolean") {
          updateTrackedTabState(entry.tabId, (tab) => {
            tab.isPlaying = entry.playing;
            if (!entry.playing) tab.audible = false;
            if (typeof entry.hasMedia === "boolean") tab.hasMedia = entry.hasMedia;
          });
          syncTabCardMediaState(entry.tabId);
        }
        if (entry.success === false) {
          if (entry.needsHostAccess) needsHostAccess = true;
          if (entry.error && !firstError) firstError = entry.error;
        }
      }

      if (firstError) {
        showOverlayNotice(firstError, { showSettingsAction: needsHostAccess });
      }
      syncMediaToolbar();
    },
  );
}

export function toggleMuteAllMediaTabs(): void {
  const mediaTabs = state.activeTabs.filter(isTabMediaCandidate);
  const targetIds = mediaTabs
    .filter((tab) => typeof tab.id === "number")
    .map((tab) => tab.id as number);

  if (targetIds.length === 0) return;

  const targetMuted = mediaTabs.some((tab) => !tab.mutedInfo?.muted);

  chrome.runtime.sendMessage(
    { action: "muteAllMedia", tabIds: targetIds, muted: targetMuted },
    (response) => {
      if (chrome.runtime.lastError || !response?.success) return;

      const updated = Array.isArray(response.updated) ? response.updated : [];
      for (const entry of updated) {
        if (!entry || typeof entry.tabId !== "number" || !entry.success) continue;
        updateTrackedTabState(entry.tabId, (tab) => {
          tab.mutedInfo = {
            ...(tab.mutedInfo || {}),
            muted: Boolean(entry.muted),
          };
          tab.hasMedia = Boolean(tab.hasMedia || entry.muted);
          if (typeof entry.audible === "boolean") {
            tab.audible = entry.audible;
          }
        });
        syncTabCardMediaState(entry.tabId);
      }
      syncMediaToolbar();
    },
  );
}

export function setViewMode(mode: "active" | "recent") {
  state.viewMode = mode;
  if (state.domCache?.searchBox) {
    state.domCache.searchBox.placeholder =
      mode === "recent"
        ? "Search recently closed tabs..."
        : "Search tabs by title or URL...";
  }

  // Update section title based on mode
  if (state.domCache?.sectionTitle) {
    state.domCache.sectionTitle.textContent = getActiveSectionTitle();
  }

  syncAllToolbars();

  // Update tab hint visibility
  if (state.domCache?.tabHint) {
    state.domCache.tabHint.classList.toggle("hidden", mode === "recent");
  }
}

export function createGroup(tabId: number) {
  try {
    if (!tabId || typeof tabId !== "number") return;

    chrome.runtime.sendMessage({ action: "createGroup", tabId }, (response) => {
      if (chrome.runtime.lastError) {
        console.error(
          "[Tab Flow] Error creating group:",
          chrome.runtime.lastError.message
        );
        return;
      }
      if (response?.success) {
        closeOverlay();
      }
    });
  } catch (error) {
    console.error("[Tab Flow] Exception in createGroup:", error);
  }
}

export function switchToActive() {
  if (state.viewMode === "active") return;
  state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
  state.currentTabs = state.activeTabs;
  state.filteredTabs = getActiveBaseTabs(state.currentTabs);
  setViewMode("active");

  state.selectedIndex = 0;
  if (state.domCache.grid) {
    state.domCache.grid.classList.remove("recent-mode");
    state.domCache.grid.classList.remove("search-mode");
    state.domCache.grid.scrollTop = 0;
  }
  if (shouldUseVirtualRendering(state.filteredTabs.length)) {
    renderTabsVirtual(state.filteredTabs);
  } else {
    renderTabsStandard(state.filteredTabs);
  }
  if (state.domCache.searchBox) {
    state.domCache.searchBox.value = "";
    state.domCache.searchBox.focus();
  }
}

export async function switchToRecent() {
  if (state.viewMode === "recent") return;
  setViewMode("recent");
  let items: Array<{
    kind?: "tab" | "window";
    sessionId?: string;
    closedAt?: number;
    title?: string;
    url?: string;
    favIconUrl?: string;
  }> = [];
  try {
    items = await new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { action: "getRecentlyClosed", maxResults: 100 },
          (res) => {
            if (chrome.runtime.lastError) {
              console.debug(
                "[Tab Flow] Runtime error:",
                chrome.runtime.lastError.message
              );
              resolve([]);
              return;
            }
            if (res?.success) resolve(res.items || []);
            else resolve([]);
          }
        );
      } catch {
        resolve([]);
      }
    });
  } catch (e) {
    console.debug("[Tab Flow] Failed to load recently closed:", e);
  }
  state.recentItems = items.map((it, idx) => ({
    id: undefined, // Recent items don't have open tab IDs
    title: it.title || it.url || "Untitled",
    url: it.url || "",
    favIconUrl: it.favIconUrl || "",
    screenshot: null,
    sessionId: it.sessionId,
    isRecent: true,
    closedAt: typeof it.closedAt === "number" ? it.closedAt : undefined,
    sessionKind: it.kind === "window" ? "window" : "tab",
    index: idx,
  }));
  state.currentTabs = state.recentItems;
  state.filteredTabs = state.recentItems;
  state.selectedIndex = 0;
  if (state.domCache?.sectionTitle) {
    state.domCache.sectionTitle.textContent = getActiveSectionTitle();
  }
  if (state.domCache.grid) {
    state.domCache.grid.classList.add("recent-mode");
    state.domCache.grid.scrollTop = 0;
  }
  renderTabsStandard(state.filteredTabs);
  if (state.domCache.searchBox) state.domCache.searchBox.focus();
}

function getSelectedOpenTabFallback(): Tab | null {
  const selected = state.filteredTabs[state.selectedIndex];
  if (
    selected &&
    !selected.isWebSearch &&
    (state.viewMode === "active"
      ? (typeof selected.id === "number" && selected.id >= 0) || Boolean(selected.source)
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

export function buildCurrentCommandContext(): CommandContext {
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
    handleSearch({ target: searchBox } as unknown as Event);
  } else {
    refreshCommandPalette(prefillQuery);
  }
}

export function exitCommandMode(
  options: { focusSearch?: boolean; preserveSelection?: boolean } = {},
): void {
  if (!state.commandMode.active) return;

  const previousTargetTabId = state.commandMode.targetTabId;
  state.commandMode.active = false;
  state.commandMode.targetTabId = null;
  state.commandMode.commands = [];
  state.commandMode.selectedIndex = 0;
  syncCommandModeChrome(false, null);

  const searchBox = state.domCache.searchBox;
  if (searchBox) {
    searchBox.value = "";
    if (options.focusSearch !== false) {
      searchBox.focus();
    }
    handleSearch({ target: searchBox } as unknown as Event);
  }

  if (options.preserveSelection && typeof previousTargetTabId === "number") {
    const idx = state.filteredTabs.findIndex(
      (tab) => tab.id === previousTargetTabId,
    );
    if (idx !== -1) {
      state.selectedIndex = idx;
      if (shouldUseVirtualRendering(state.filteredTabs.length)) {
        renderTabsVirtual(state.filteredTabs);
      } else {
        renderTabsStandard(state.filteredTabs);
      }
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

export function clearAllFiltersAction(): void {
  state.selectedGroupId = null;
  state.mediaFilterActive = false;
  state.duplicatesFilterActive = false;
  state.windowScope = "all";
  state.history.active = false;
  state.webSearch.active = false;
  state.launcherSearch.active = false;
  state.launcherSearch.mode = "fallback";
  state.launcherSearch.query = "";
  state.launcherSearch.loading = false;
  state.launcherSearch.requestSeq += 1;
  state.launcherSearch.results = [];
  state.activeTabs = getScopedTabs(state.allTabs, "all");
  state.currentTabs = state.activeTabs;
  if (state.viewMode !== "active") {
    switchToActive();
    return;
  }
  refreshActiveTabFiltering();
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
            ? (state.domCache.grid?.querySelector(
                `.tab-card[data-tab-id="${copyTarget.id}"] .tab-copy-btn`,
              ) as HTMLElement | null)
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

    case "close-tab":
      if (targetTab?.id) {
        leaveCommandMode(false);
        closeTab(targetTab.id);
      }
      break;

    case "media-play-pause":
      if (targetTab?.id) {
        leaveCommandMode(true);
        const cardBtn = state.domCache.grid?.querySelector(
          `.tab-card[data-tab-id="${targetTab.id}"] .tab-play-btn`,
        ) as HTMLElement | null;
        togglePlayPause(targetTab.id, cardBtn);
      }
      break;

    case "media-mute-toggle":
      if (targetTab?.id) {
        leaveCommandMode(true);
        const cardBtn = state.domCache.grid?.querySelector(
          `.tab-card[data-tab-id="${targetTab.id}"] .tab-mute-btn`,
        ) as HTMLElement | null;
        toggleMute(targetTab.id, cardBtn);
      }
      break;

    case "media-prev-track":
      if (targetTab?.id && targetTab.canPrev) {
        leaveCommandMode(true);
        const cardBtn = state.domCache.grid?.querySelector(
          `.tab-card[data-tab-id="${targetTab.id}"] .tab-prev-btn`,
        ) as HTMLElement | null;
        controlTabMedia(targetTab.id, "previous", cardBtn);
      }
      break;

    case "media-next-track":
      if (targetTab?.id && targetTab.canNext) {
        leaveCommandMode(true);
        const cardBtn = state.domCache.grid?.querySelector(
          `.tab-card[data-tab-id="${targetTab.id}"] .tab-next-btn`,
        ) as HTMLElement | null;
        controlTabMedia(targetTab.id, "next", cardBtn);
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
      if (wasInCommandMode) {
        state.commandMode.active = false;
        state.commandMode.targetTabId = null;
        state.commandMode.commands = [];
        state.commandMode.selectedIndex = 0;
        syncCommandModeChrome(false, null);
        if (state.domCache.searchBox) {
          state.domCache.searchBox.value = "";
        }
      }
      if (state.viewMode === "recent") {
        switchToActive();
      } else {
        switchToRecent();
      }
      break;

    case "open-history":
      if (wasInCommandMode) {
        state.commandMode.active = false;
        state.commandMode.targetTabId = null;
        state.commandMode.commands = [];
        state.commandMode.selectedIndex = 0;
        syncCommandModeChrome(false, null);
      }
      if (state.viewMode !== "active") {
        state.viewMode = "active";
        state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
        state.currentTabs = state.activeTabs;
      }
      if (state.domCache.searchBox) {
        state.domCache.searchBox.value = ";";
        state.domCache.searchBox.focus();
        state.domCache.searchBox.setSelectionRange(1, 1);
        handleSearch({ target: state.domCache.searchBox } as unknown as Event);
      }
      break;

    case "open-launcher-search":
      if (wasInCommandMode) {
        state.commandMode.active = false;
        state.commandMode.targetTabId = null;
        state.commandMode.commands = [];
        state.commandMode.selectedIndex = 0;
        syncCommandModeChrome(false, null);
      }
      if (state.viewMode !== "active") {
        state.viewMode = "active";
        state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
        state.currentTabs = state.activeTabs;
      }
      if (state.domCache.searchBox) {
        state.domCache.searchBox.value = "@";
        state.domCache.searchBox.focus();
        state.domCache.searchBox.setSelectionRange(1, 1);
        handleSearch({ target: state.domCache.searchBox } as unknown as Event);
      }
      break;

    case "open-web-search":
      if (wasInCommandMode) {
        state.commandMode.active = false;
        state.commandMode.targetTabId = null;
        state.commandMode.commands = [];
        state.commandMode.selectedIndex = 0;
        syncCommandModeChrome(false, null);
      }
      state.webSearch.active = true;
      if (state.domCache.searchBox) {
        state.domCache.searchBox.value = "";
        state.domCache.searchBox.focus();
        handleSearch({ target: state.domCache.searchBox } as unknown as Event);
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
