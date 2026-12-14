import { state } from "../state";
import { getGroupColor, withAlpha } from "../../shared/colors";
import { postRuntimeMessage } from "../../shared/runtime-message";
import {
  findDuplicateTabs,
  isTabMediaCandidate,
  shouldShowWindowToggle,
} from "../input/tab-filter";
import { createCloseIcon } from "./icons";
import { getEffectivePlaybackState } from "./rendering";

let noticeTimeout: ReturnType<typeof setTimeout> | null = null;
let isClosingDuplicates = false;

export function isClosingDuplicatesInProgress(): boolean {
  return isClosingDuplicates;
}

export function setClosingDuplicatesInProgress(value: boolean): void {
  isClosingDuplicates = value;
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
  options: {
    showSettingsAction?: boolean;
    durationMs?: number;
    onOpenSettings?: () => void;
  } = {},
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
      postRuntimeMessage({ action: "openOptionsPage" });
      options.onOpenSettings?.();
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

function isPrimaryTabToolbarVisible(): boolean {
  return (
    !state.commandMode.active &&
    state.viewMode === "active" &&
    !state.history.active &&
    !state.webSearch.active &&
    !state.launcherSearch.active
  );
}

export function syncGroupsToolbar(): void {
  const groupsBar = state.domCache.groupsBar;
  if (!groupsBar) return;

  if (!isPrimaryTabToolbarVisible()) {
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

  if (!isPrimaryTabToolbarVisible()) {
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

  if (!isPrimaryTabToolbarVisible()) {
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

export function syncAllToolbars(): void {
  syncWindowToolbar();
  syncGroupsToolbar();
  syncMediaToolbar();
  syncDuplicatesToolbar();
}
