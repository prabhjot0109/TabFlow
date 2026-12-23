import { state, type Tab } from "./state";
import * as handlers from "./input/keyboard";
import * as focus from "./input/focus";
import {
  buildPlayButtonTitle,
  cleanupTabRendering,
  getEffectivePlaybackState,
  invalidateGridColumnCache,
  renderTabs,
} from "./ui/rendering";
import { createCopyIcon, createMediaIcon } from "./ui/icons";
import {
  closeShortcutsPopover,
  resetCommandModeState,
  syncCommandModeChrome,
} from "./input/command-controller";
import {
  getActiveSectionTitle,
  hideOverlayNotice,
  setClosingDuplicatesInProgress,
  showOverlayNotice,
  syncAllToolbars,
  syncBulkToolbar,
  syncDuplicatesToolbar,
  syncMediaToolbar,
} from "./ui/toolbars";
import { hideOverlayFromTopLayer, notifyOverlayClosed } from "./ui/shadow-host";
import { releaseTabPayloadState } from "./memory";
import {
  cycleWindowScope,
  filterActiveTabs,
  findDuplicateTabs,
  getInitialSelectedIndex,
  getRangeTabIds,
  getScopedTabs,
  getSleepableInactiveTabIds,
  isTabMediaCandidate,
  sortTabsPinnedFirst,
  type WindowScope,
} from "./input/tab-filter";
import { tabFlowViewMode, type LayoutViewMode } from "../shared/view-mode";
import { postRuntimeMessage, sendRuntimeMessage } from "../shared/runtime-message";

const copyResetTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

export function syncLayoutViewUI(mode: LayoutViewMode): void {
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
    renderTabs(state.filteredTabs);
  }
}

export function getCachedLayoutViewMode(): LayoutViewMode {
  return tabFlowViewMode.get();
}

export function setLayoutViewMode(mode: LayoutViewMode): void {
  tabFlowViewMode.set(mode);
}

export function toggleLayoutViewMode(): void {
  tabFlowViewMode.toggle();
}

function showOverlayActionNotice(
  message: string,
  options: { showSettingsAction?: boolean; durationMs?: number } = {},
): void {
  showOverlayNotice(message, {
    ...options,
    onOpenSettings: closeOverlay,
  });
}

function getFilteredActiveTabs(query: string): Tab[] {
  return filterActiveTabs({
    allTabs: state.allTabs,
    groups: state.groups,
    windowScope: state.windowScope,
    selectedGroupId: state.selectedGroupId,
    mediaFilterActive: state.mediaFilterActive,
    duplicatesFilterActive: state.duplicatesFilterActive,
    activeTabId: state.activeTabId,
    query,
  });
}

function updateToggleButton(
  btnElement: HTMLElement,
  {
    title,
    pressed,
    iconName,
  }: {
    title: string;
    pressed: boolean;
    iconName: "play" | "pause" | "mute" | "unmute";
  },
): void {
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
  updater: (tab: Tab) => void,
): void {
  const seen = new Set<object>();

  [state.allTabs, state.currentTabs, state.filteredTabs, state.activeTabs].forEach(
    (tabs) => {
      tabs.forEach((tab) => {
        if (!tab || tab.id !== tabId || seen.has(tab)) {
          return;
        }
        seen.add(tab);
        updater(tab);
      });
    },
  );
}

function syncTabCardMediaState(tabId: number): void {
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

function cleanupGlobalListeners(): void {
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

export function closeOverlay(): void {
  try {
    if (!state.isOverlayVisible || state.isClosing) return;

    state.isClosing = true;
    state.overlaySessionId += 1;

    focus.unlockPageInteraction();
    hideOverlayFromTopLayer(state.overlay);
    state.isOverlayVisible = false;
    state.isClosing = false;

    hideOverlayNotice();
    closeShortcutsPopover({ restoreFocus: false });
    resetCommandModeState();
    syncCommandModeChrome(false, null);
    state.mediaFilterActive = false;
    state.duplicatesFilterActive = false;
    state.selectedGroupId = null;
    state.windowScope = "all";
    state.selectedTabIds.clear();
    state.selectionAnchorTabId = null;
    setClosingDuplicatesInProgress(false);

    cleanupGlobalListeners();

    if (state.intersectionObserver) {
      state.intersectionObserver.disconnect();
      state.intersectionObserver = null;
    }

    cleanupTabRendering();
    releaseTabPayloadState(state);
    notifyOverlayClosed();
  } catch (error) {
    console.error("[Tab Flow] Error in closeOverlay:", error);
    state.isOverlayVisible = false;
    state.isClosing = false;
    state.overlaySessionId += 1;
    focus.unlockPageInteraction();
    try {
      cleanupGlobalListeners();
      cleanupTabRendering();
      releaseTabPayloadState(state);
    } catch {
      // Ignore secondary cleanup errors.
    }
  }
}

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

export function switchToTab(tabId: number): void {
  if (!tabId || typeof tabId !== "number") {
    console.error("[Tab Flow] Invalid tab ID:", tabId);
    return;
  }
  postRuntimeMessage({ action: "switchToTab", tabId });
  closeOverlay();
}

export function restoreSession(sessionId: string): void {
  if (!sessionId) return;
  postRuntimeMessage({ action: "restoreSession", sessionId });
  closeOverlay();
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
    void sendRuntimeMessage({ action: "restoreClosedTab", url: trimmed }).then(
      (response) => {
        if (!response?.success) {
          window.open(trimmed, "_blank", "noopener,noreferrer");
        }
      },
    );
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
    renderTabs(state.filteredTabs);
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
  for (const id of removedIdSet) {
    state.selectedTabIds.delete(id);
  }
  if (
    state.selectionAnchorTabId !== null &&
    removedIdSet.has(state.selectionAnchorTabId)
  ) {
    state.selectionAnchorTabId = null;
  }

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
    state.filteredTabs = getFilteredActiveTabs(query);
  }

  if (
    state.domCache.sectionTitle &&
    !state.history.active &&
    !state.webSearch.active
  ) {
    state.domCache.sectionTitle.textContent = getActiveSectionTitle();
  }

  if (state.filteredTabs.length > 0) {
    if (typeof preferredTabId === "number") {
      const preservedIndex = state.filteredTabs.findIndex(
        (tab) => tab.id === preferredTabId,
      );
      state.selectedIndex =
        preservedIndex !== -1
          ? preservedIndex
          : Math.max(
              0,
              Math.min(state.selectedIndex, state.filteredTabs.length - 1),
            );
    } else if (state.selectedIndex >= state.filteredTabs.length) {
      state.selectedIndex = Math.max(0, state.filteredTabs.length - 1);
    }

    renderTabs(state.filteredTabs);
    syncAllToolbars();
  } else {
    handleEmptyAfterTabRemoval();
  }
}

export function closeTab(tabId: number): void {
  if (!tabId || typeof tabId !== "number") {
    console.error("[Tab Flow] Invalid tab ID for closing:", tabId);
    return;
  }

  const tabExists = state.currentTabs.some((tab) => tab && tab.id === tabId);
  if (!tabExists) {
    removeTabsFromAllLists([tabId]);
    syncFilteredViewAfterTabRemoval();
    return;
  }

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage({ action: "closeTab", tabId }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    if (response?.success) {
      removeTabsFromAllLists([tabId]);
      syncFilteredViewAfterTabRemoval();
      state.domCache.searchBox?.focus();
    }
  });
}

export function duplicateTab(tabId: number): void {
  if (!tabId || typeof tabId !== "number") {
    console.error("[Tab Flow] Invalid tab ID for duplication:", tabId);
    return;
  }

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage({ action: "duplicateTab", tabId }).then(
    async (response) => {
      if (
        !response?.success ||
        !state.isOverlayVisible ||
        state.overlaySessionId !== sessionId
      ) {
        return;
      }

      const selectedTabId = state.filteredTabs[state.selectedIndex]?.id;
      const getRes = await sendRuntimeMessage<{
        success?: boolean;
        tabs?: Tab[];
        groups?: typeof state.groups;
        currentWindowId?: number;
        windows?: typeof state.windows;
      }>({
        action: "getTabsForFlow",
        windowId: state.currentWindowId ?? undefined,
      });

      if (
        !getRes?.success ||
        !Array.isArray(getRes.tabs) ||
        !state.isOverlayVisible ||
        state.overlaySessionId !== sessionId
      ) {
        return;
      }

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

      const query = state.domCache.searchBox?.value?.trim() || "";
      state.filteredTabs = getFilteredActiveTabs(query);
      if (state.domCache.sectionTitle) {
        state.domCache.sectionTitle.textContent = getActiveSectionTitle();
      }
      syncAllToolbars();

      if (typeof selectedTabId === "number") {
        const newIndex = state.filteredTabs.findIndex(
          (tab) => tab.id === selectedTabId,
        );
        state.selectedIndex =
          newIndex !== -1
            ? newIndex
            : Math.max(0, Math.min(state.selectedIndex, state.filteredTabs.length - 1));
      } else {
        state.selectedIndex = Math.max(
          0,
          Math.min(state.selectedIndex, state.filteredTabs.length - 1),
        );
      }

      renderTabs(state.filteredTabs);
    },
  );
}

export function togglePin(tabId: number): void {
  if (!tabId || typeof tabId !== "number") return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<{
    success?: boolean;
    pinned?: boolean;
    index?: number;
    error?: string;
  }>({ action: "togglePin", tabId }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;

    if (response?.success) {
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

      if (
        state.viewMode === "active" &&
        !state.history.active &&
        !state.webSearch.active
      ) {
        const query = state.domCache.searchBox?.value?.trim() || "";
        state.filteredTabs = getFilteredActiveTabs(query);

        const movedIndex = state.filteredTabs.findIndex((tab) => tab.id === tabId);
        if (movedIndex !== -1) {
          state.selectedIndex = movedIndex;
        }
        renderTabs(state.filteredTabs);
      }
    } else if (response?.error) {
      showOverlayActionNotice(String(response.error));
    }
  });
}

export function openOptionsPageAndClose(): void {
  postRuntimeMessage({ action: "openOptionsPage" });
  closeOverlay();
}

export function openLauncherUrl(url: string): void {
  const trimmed = url.trim();
  if (!trimmed) return;
  void sendRuntimeMessage({ action: "openUrl", url: trimmed }).then((response) => {
    if (!response?.success) {
      window.open(trimmed, "_blank", "noopener,noreferrer");
    }
  });
  closeOverlay();
}

export function openWebSearch(query: string): void {
  const trimmed = query.trim();
  if (!trimmed) return;

  void sendRuntimeMessage({ action: "searchWeb", query: trimmed }).then(
    (response) => {
      if (!response?.success) {
        window.open(
          `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`,
          "_blank",
          "noopener,noreferrer",
        );
      }
    },
  );
  closeOverlay();
}

export function toggleMute(tabId: number, btnElement?: HTMLElement | null): void {
  if (!tabId) return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<{
    success?: boolean;
    muted?: boolean;
    audible?: boolean;
    error?: string;
  }>({ action: "toggleMute", tabId }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;

    if (response?.success) {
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
      showOverlayActionNotice(String(response.error));
    }
  });
}

type MediaControlResponse = {
  success?: boolean;
  hasMedia?: boolean;
  playing?: boolean;
  canPrev?: boolean;
  canNext?: boolean;
  mediaTitle?: string;
  needsHostAccess?: boolean;
  error?: string;
};

function applyMediaControlResponse(
  tabId: number,
  response: MediaControlResponse | null | undefined,
  btnElement?: HTMLElement | null,
): void {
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
    showOverlayActionNotice(response.error, {
      showSettingsAction: Boolean(response.needsHostAccess),
    });
  }
}

export function togglePlayPause(
  tabId: number,
  btnElement?: HTMLElement | null,
): void {
  if (!tabId) return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<MediaControlResponse>({
    action: "togglePlayPause",
    tabId,
  }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    applyMediaControlResponse(tabId, response, btnElement);
  });
}

export function controlTabMedia(
  tabId: number,
  command: "next" | "previous" | "play" | "pause",
  btnElement?: HTMLElement | null,
): void {
  if (!tabId) return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<MediaControlResponse>({
    action: "mediaControl",
    tabId,
    command,
  }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    applyMediaControlResponse(tabId, response, btnElement);
  });
}

function refreshActiveTabFiltering(): void {
  if (
    state.domCache?.sectionTitle &&
    !state.history.active &&
    !state.webSearch.active
  ) {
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
  if (
    state.viewMode !== "active" ||
    state.history.active ||
    state.windows.length <= 1
  ) {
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
  state.filteredTabs = getFilteredActiveTabs(query);

  state.selectedIndex = query
    ? 0
    : getInitialSelectedIndex(state.filteredTabs, state.activeTabId);

  if (state.domCache.grid) {
    state.domCache.grid.classList.remove("search-mode", "recent-mode");
    state.domCache.grid.scrollTop = 0;
  }

  if (state.domCache.sectionTitle) {
    state.domCache.sectionTitle.textContent = getActiveSectionTitle();
  }

  renderTabs(state.filteredTabs);
  syncAllToolbars();
  state.domCache.searchBox?.focus();
}

export function cycleWindowScopeAction(): void {
  if (
    state.viewMode !== "active" ||
    state.history.active ||
    state.windows.length <= 1
  ) {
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
    activeBtn?.scrollIntoView({
      behavior: "auto",
      block: "nearest",
      inline: "nearest",
    });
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
  if (state.viewMode !== "active") return;

  const summary = findDuplicateTabs(state.activeTabs, state.activeTabId);
  if (summary.duplicateTabIds.length === 0) {
    state.duplicatesFilterActive = false;
    syncDuplicatesToolbar();
    return;
  }

  const selectedTabId = state.filteredTabs[state.selectedIndex]?.id;
  const sessionId = state.overlaySessionId;
  setClosingDuplicatesInProgress(true);
  syncDuplicatesToolbar();

  void sendRuntimeMessage<{
    success?: boolean;
    closedTabIds?: number[];
    missingTabIds?: number[];
    error?: string;
  }>({ action: "closeTabs", tabIds: summary.duplicateTabIds }).then(
    (response) => {
      if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
      setClosingDuplicatesInProgress(false);

      if (!response) {
        syncDuplicatesToolbar();
        showOverlayActionNotice("Could not close duplicate tabs.");
        return;
      }

      if (!response.success) {
        syncDuplicatesToolbar();
        if (response.error) {
          showOverlayActionNotice(String(response.error));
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

      state.filteredTabs = getFilteredActiveTabs(query);
      syncFilteredViewAfterTabRemoval(selectedTabId);
      state.domCache.searchBox?.focus();
    },
  );
}

export function pauseAllMediaTabs(): void {
  const targetIds = state.activeTabs
    .filter(
      (tab) => typeof tab.id === "number" && getEffectivePlaybackState(tab),
    )
    .map((tab) => tab.id as number);

  if (targetIds.length === 0) return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<{
    success?: boolean;
    results?: Array<MediaControlResponse & { tabId?: number }>;
  }>({ action: "pauseAllMedia", tabIds: targetIds }).then((response) => {
    if (
      !response?.success ||
      !state.isOverlayVisible ||
      state.overlaySessionId !== sessionId
    ) {
      return;
    }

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
      showOverlayActionNotice(firstError, { showSettingsAction: needsHostAccess });
    }
    syncMediaToolbar();
  });
}

export function toggleMuteAllMediaTabs(): void {
  const mediaTabs = state.activeTabs.filter(isTabMediaCandidate);
  const targetIds = mediaTabs
    .filter((tab) => typeof tab.id === "number")
    .map((tab) => tab.id as number);

  if (targetIds.length === 0) return;

  const targetMuted = mediaTabs.some((tab) => !tab.mutedInfo?.muted);
  const sessionId = state.overlaySessionId;

  void sendRuntimeMessage<{
    success?: boolean;
    updated?: Array<{
      tabId?: number;
      success?: boolean;
      muted?: boolean;
      audible?: boolean;
    }>;
  }>({
    action: "muteAllMedia",
    tabIds: targetIds,
    muted: targetMuted,
  }).then((response) => {
    if (
      !response?.success ||
      !state.isOverlayVisible ||
      state.overlaySessionId !== sessionId
    ) {
      return;
    }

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
  });
}

export function setViewMode(mode: "active" | "recent"): void {
  state.viewMode = mode;
  if (state.domCache?.searchBox) {
    state.domCache.searchBox.placeholder =
      mode === "recent"
        ? "Search recently closed tabs..."
        : "Search tabs by title or URL...";
  }

  if (state.domCache?.sectionTitle) {
    state.domCache.sectionTitle.textContent = getActiveSectionTitle();
  }

  syncAllToolbars();

  if (state.domCache?.tabHint) {
    state.domCache.tabHint.classList.toggle("hidden", mode === "recent");
  }
}

export function createGroup(tabId: number): void {
  if (!tabId || typeof tabId !== "number") return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage({ action: "createGroup", tabId }).then((response) => {
    if (
      response?.success &&
      state.isOverlayVisible &&
      state.overlaySessionId === sessionId
    ) {
      closeOverlay();
    }
  });
}

export function switchToActive(): void {
  if (state.viewMode === "active") return;
  state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
  state.currentTabs = state.activeTabs;
  state.filteredTabs = getFilteredActiveTabs("");
  setViewMode("active");

  state.selectedIndex = 0;
  if (state.domCache.grid) {
    state.domCache.grid.classList.remove("recent-mode", "search-mode");
    state.domCache.grid.scrollTop = 0;
  }
  renderTabs(state.filteredTabs);
  if (state.domCache.searchBox) {
    state.domCache.searchBox.value = "";
    state.domCache.searchBox.focus();
  }
}

export async function switchToRecent(): Promise<void> {
  if (state.viewMode === "recent") return;
  state.selectedTabIds.clear();
  state.selectionAnchorTabId = null;
  setViewMode("recent");

  const sessionId = state.overlaySessionId;
  const res = await sendRuntimeMessage<{
    success?: boolean;
    items?: Array<{
      kind?: "tab" | "window";
      sessionId?: string;
      closedAt?: number;
      title?: string;
      url?: string;
      favIconUrl?: string;
    }>;
  }>({ action: "getRecentlyClosed", maxResults: 100 });

  if (
    !state.isOverlayVisible ||
    state.overlaySessionId !== sessionId ||
    (state.viewMode as "active" | "recent") !== "recent"
  ) {
    return;
  }

  const items = res?.success && Array.isArray(res.items) ? res.items : [];
  state.recentItems = items.map((it, idx) => ({
    id: undefined,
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
  renderTabs(state.filteredTabs);
  state.domCache.searchBox?.focus();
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

// ============================================================================
// MULTI-SELECT & BULK TAB ACTIONS
// ============================================================================

function syncMultiSelectCardClasses(): void {
  const grid = state.domCache.grid;
  if (!grid) {
    syncBulkToolbar();
    return;
  }
  const hasAny = state.selectedTabIds.size > 0;
  grid.classList.toggle("has-multi-select", hasAny);

  const cards = grid.querySelectorAll(".tab-card[data-tab-id]");
  cards.forEach((el) => {
    const card = el as HTMLElement;
    const id = Number.parseInt(card.dataset.tabId || "", 10);
    const isChecked = !Number.isNaN(id) && state.selectedTabIds.has(id);
    card.classList.toggle("is-multi-selected", isChecked);
    if (hasAny) {
      card.setAttribute("aria-checked", String(isChecked));
    } else {
      card.removeAttribute("aria-checked");
    }
    const selectBtn = card.querySelector(".tab-select-badge") as HTMLElement | null;
    if (selectBtn) {
      selectBtn.setAttribute("aria-pressed", String(isChecked));
      selectBtn.title = isChecked
        ? "Deselect tab"
        : "Select tab (Space / Ctrl+Click)";
    }
  });
  syncBulkToolbar();
}

export function clearMultiSelection(): void {
  if (state.selectedTabIds.size === 0 && state.selectionAnchorTabId === null) {
    return;
  }
  state.selectedTabIds.clear();
  state.selectionAnchorTabId = null;
  syncMultiSelectCardClasses();
}

export function isSelectableTab(tab: Tab | undefined | null): tab is Tab & { id: number } {
  return Boolean(
    tab &&
      typeof tab.id === "number" &&
      tab.id > 0 &&
      !tab.sessionId &&
      !tab.isWebSearch &&
      !tab.source,
  );
}

export function toggleTabSelection(tabId: number): void {
  if (state.viewMode !== "active" || state.history.active || state.webSearch.active) {
    return;
  }
  if (!Number.isInteger(tabId) || tabId <= 0) return;

  if (state.selectedTabIds.has(tabId)) {
    state.selectedTabIds.delete(tabId);
  } else {
    state.selectedTabIds.add(tabId);
  }
  state.selectionAnchorTabId = tabId;
  syncMultiSelectCardClasses();
}

export function selectRangeToTab(
  targetTabId: number,
  options: { fallbackAnchorTabId?: number | null; additive?: boolean } = {},
): void {
  if (state.viewMode !== "active" || state.history.active || state.webSearch.active) {
    return;
  }
  const anchor =
    state.selectionAnchorTabId ??
    options.fallbackAnchorTabId ??
    state.filteredTabs[state.selectedIndex]?.id ??
    targetTabId;
  const rangeIds = getRangeTabIds(state.filteredTabs, anchor, targetTabId);
  if (rangeIds.length === 0) return;

  if (!options.additive) {
    state.selectedTabIds.clear();
  }
  for (const id of rangeIds) {
    state.selectedTabIds.add(id);
  }
  state.selectionAnchorTabId = anchor;
  syncMultiSelectCardClasses();
}

export function selectAllVisibleTabs(): void {
  if (state.viewMode !== "active" || state.history.active || state.webSearch.active) {
    return;
  }
  for (const tab of state.filteredTabs) {
    if (isSelectableTab(tab)) {
      state.selectedTabIds.add(tab.id);
    }
  }
  syncMultiSelectCardClasses();
}

export function getSelectedBulkTabIds(): number[] {
  const existing = new Set<number>();
  for (const tab of state.allTabs) {
    if (isSelectableTab(tab)) existing.add(tab.id);
  }
  return Array.from(state.selectedTabIds).filter((id) => existing.has(id));
}

export function closeSelectedTabs(): void {
  const ids = getSelectedBulkTabIds();
  if (ids.length === 0) return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<{
    success?: boolean;
    closedTabIds?: number[];
    missingTabIds?: number[];
    error?: string;
  }>({ action: "closeTabs", tabIds: ids }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    if (!response?.success) {
      if (response?.error) showOverlayActionNotice(String(response.error));
      return;
    }

    const closedIds = Array.isArray(response.closedTabIds)
      ? response.closedTabIds.filter((id): id is number => typeof id === "number")
      : [];
    const missingIds = Array.isArray(response.missingTabIds)
      ? response.missingTabIds.filter((id): id is number => typeof id === "number")
      : [];
    const removedIds = Array.from(new Set([...closedIds, ...missingIds]));
    removeTabsFromAllLists(removedIds);
    state.selectedTabIds.clear();
    state.selectionAnchorTabId = null;

    const query = state.domCache.searchBox?.value?.trim() || "";
    state.filteredTabs = getFilteredActiveTabs(query);
    syncFilteredViewAfterTabRemoval();
    if (closedIds.length > 0) {
      showOverlayActionNotice(
        `Closed ${closedIds.length} ${closedIds.length === 1 ? "tab" : "tabs"}.`,
        { durationMs: 2600 },
      );
    }
    state.domCache.searchBox?.focus();
  });
}

export function groupSelectedTabs(): void {
  const ids = getSelectedBulkTabIds();
  if (ids.length === 0) return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<{
    success?: boolean;
    groupId?: number;
    groupIds?: number[];
    error?: string;
  }>({ action: "groupTabs", tabIds: ids }).then(async (response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    if (!response?.success) {
      if (response?.error) showOverlayActionNotice(String(response.error));
      return;
    }

    const getRes = await sendRuntimeMessage<{
      success?: boolean;
      tabs?: Tab[];
      groups?: typeof state.groups;
      currentWindowId?: number;
      windows?: typeof state.windows;
    }>({
      action: "getTabsForFlow",
      windowId: state.currentWindowId ?? undefined,
    });

    if (
      !state.isOverlayVisible ||
      state.overlaySessionId !== sessionId ||
      !getRes?.success ||
      !Array.isArray(getRes.tabs)
    ) {
      return;
    }

    state.allTabs = getRes.tabs;
    state.groups = getRes.groups || [];
    if (typeof getRes.currentWindowId === "number") {
      state.currentWindowId = getRes.currentWindowId;
    }
    if (Array.isArray(getRes.windows)) {
      state.windows = getRes.windows;
    }
    state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
    state.currentTabs = state.activeTabs;
    state.selectedTabIds.clear();
    state.selectionAnchorTabId = null;

    const query = state.domCache.searchBox?.value?.trim() || "";
    state.filteredTabs = getFilteredActiveTabs(query);
    renderTabs(state.filteredTabs);
    syncAllToolbars();
    showOverlayActionNotice(
      `Grouped ${ids.length} ${ids.length === 1 ? "tab" : "tabs"}.`,
      { durationMs: 2600 },
    );
    state.domCache.searchBox?.focus();
  });
}

export function togglePinSelectedTabs(): void {
  const ids = getSelectedBulkTabIds();
  if (ids.length === 0) return;

  const selectedTabs = state.allTabs.filter(
    (tab) => typeof tab.id === "number" && ids.includes(tab.id),
  );
  const allPinned = selectedTabs.length > 0 && selectedTabs.every((t) => Boolean(t.pinned));
  const targetPinned = !allPinned;
  const sessionId = state.overlaySessionId;

  void sendRuntimeMessage<{
    success?: boolean;
    updated?: Array<{ tabId?: number; success?: boolean; pinned?: boolean; index?: number }>;
    error?: string;
  }>({ action: "setTabsPinned", tabIds: ids, pinned: targetPinned }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    if (!response?.success) {
      if (response?.error) showOverlayActionNotice(String(response.error));
      return;
    }

    const updated = Array.isArray(response.updated) ? response.updated : [];
    let count = 0;
    for (const entry of updated) {
      if (!entry?.success || typeof entry.tabId !== "number") continue;
      count++;
      updateTrackedTabState(entry.tabId, (tab) => {
        tab.pinned = Boolean(entry.pinned);
        if (typeof entry.index === "number") tab.index = entry.index;
      });
    }

    state.allTabs = sortTabsPinnedFirst(state.allTabs);
    state.activeTabs = getScopedTabs(state.allTabs, state.windowScope);
    state.currentTabs = state.activeTabs;
    const query = state.domCache.searchBox?.value?.trim() || "";
    state.filteredTabs = getFilteredActiveTabs(query);
    state.selectedTabIds.clear();
    state.selectionAnchorTabId = null;
    renderTabs(state.filteredTabs);
    syncAllToolbars();
    if (count > 0) {
      showOverlayActionNotice(
        `${targetPinned ? "Pinned" : "Unpinned"} ${count} ${count === 1 ? "tab" : "tabs"}.`,
        { durationMs: 2600 },
      );
    }
    state.domCache.searchBox?.focus();
  });
}

export function toggleMuteSelectedTabs(): void {
  const ids = getSelectedBulkTabIds();
  if (ids.length === 0) return;

  const selectedTabs = state.allTabs.filter(
    (tab) => typeof tab.id === "number" && ids.includes(tab.id),
  );
  const allMuted =
    selectedTabs.length > 0 && selectedTabs.every((t) => Boolean(t.mutedInfo?.muted));
  const targetMuted = !allMuted;
  const sessionId = state.overlaySessionId;

  void sendRuntimeMessage<{
    success?: boolean;
    updated?: Array<{
      tabId?: number;
      success?: boolean;
      muted?: boolean;
      audible?: boolean;
    }>;
    error?: string;
  }>({ action: "setTabsMuted", tabIds: ids, muted: targetMuted }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    if (!response?.success) {
      if (response?.error) showOverlayActionNotice(String(response.error));
      return;
    }

    const updated = Array.isArray(response.updated) ? response.updated : [];
    let count = 0;
    for (const entry of updated) {
      if (!entry?.success || typeof entry.tabId !== "number") continue;
      count++;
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
    state.selectedTabIds.clear();
    state.selectionAnchorTabId = null;
    syncMultiSelectCardClasses();
    if (count > 0) {
      showOverlayActionNotice(
        `${targetMuted ? "Muted" : "Unmuted"} ${count} ${count === 1 ? "tab" : "tabs"}.`,
        { durationMs: 2600 },
      );
    }
    state.domCache.searchBox?.focus();
  });
}

export function moveSelectedTabsToNewWindow(): void {
  const ids = getSelectedBulkTabIds();
  if (ids.length === 0) return;

  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<{
    success?: boolean;
    windowId?: number;
    movedTabIds?: number[];
    error?: string;
  }>({ action: "moveTabsToNewWindow", tabIds: ids }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    if (!response?.success) {
      if (response?.error) showOverlayActionNotice(String(response.error));
      return;
    }
    closeOverlay();
  });
}

// ============================================================================
// TAB SLEEPING / DISCARDING
// ============================================================================

function applyDiscardedTabsResponse(
  response:
    | {
        success?: boolean;
        discardedTabIds?: number[];
        skippedCount?: number;
        error?: string;
      }
    | null
    | undefined,
): void {
  if (!response?.success) {
    if (response?.error) showOverlayActionNotice(String(response.error));
    return;
  }

  const discardedIds = Array.isArray(response.discardedTabIds)
    ? response.discardedTabIds.filter((id): id is number => typeof id === "number")
    : [];
  const discardedSet = new Set(discardedIds);

  if (discardedSet.size > 0) {
    for (const id of discardedSet) {
      updateTrackedTabState(id, (tab) => {
        tab.discarded = true;
        tab.isPlaying = false;
        tab.audible = false;
      });
    }
    renderTabs(state.filteredTabs);
    syncAllToolbars();
    showOverlayActionNotice(
      discardedSet.size === 1
        ? "Tab put to sleep to free memory."
        : `Put ${discardedSet.size} tabs to sleep to free memory.`,
      { durationMs: 3200 },
    );
  } else {
    showOverlayActionNotice("No eligible background tabs could be put to sleep.", {
      durationMs: 2800,
    });
  }
}

export function discardTab(tabId: number): void {
  if (!tabId || typeof tabId !== "number") return;
  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<{
    success?: boolean;
    discardedTabIds?: number[];
    skippedCount?: number;
    error?: string;
  }>({ action: "discardTabs", tabIds: [tabId] }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    applyDiscardedTabsResponse(response);
  });
}

export function sleepInactiveTabs(): void {
  const ids = getSleepableInactiveTabIds(state.activeTabs, state.activeTabId);
  if (ids.length === 0) {
    showOverlayActionNotice("No inactive tabs to sleep.", { durationMs: 2600 });
    return;
  }
  const sessionId = state.overlaySessionId;
  void sendRuntimeMessage<{
    success?: boolean;
    discardedTabIds?: number[];
    skippedCount?: number;
    error?: string;
  }>({ action: "discardTabs", tabIds: ids }).then((response) => {
    if (!state.isOverlayVisible || state.overlaySessionId !== sessionId) return;
    applyDiscardedTabsResponse(response);
  });
}
