import { state, type Group, type Tab, type WindowInfo } from "../state";
import { closeOverlay } from "../actions";
import { applyThemeAttribute, subscribeThemePreference } from "../../shared/theme";
import { quickSwitchViewMode, type LayoutViewMode } from "../../shared/view-mode";
import { sendRuntimeMessage } from "../../shared/runtime-message";
import { releaseTabPayloadState } from "../memory";
import * as focus from "../input/focus";
import { getInitialSelectedIndex } from "../input/tab-filter";
import {
  isAltKeyEvent,
  shouldCommitBecauseAltReleasedBeforeShow,
  shouldCommitOnQuickSwitchKeyDown,
  shouldCommitOnQuickSwitchKeyUp,
  shouldCommitOnQuickSwitchPointer,
  shouldObserveAltDownFromKeyEvent,
  shouldObserveAltUpFromKeyUp,
} from "../input/quick-switch-alt";
import { createCommandIcon } from "./icons";
import { applyPanelStyleContract, syncPanelDensity } from "./panel-layout";
import {
  buildCardContextMaps,
  countGridColumns,
  createTabCard,
  invalidateGridColumnCache,
  setupIntersectionObserver,
} from "./rendering";
import {
  createFocusGuard,
  createKbd,
  createTopLayerOverlay,
  ensureShadowRoot,
  hideOverlayFromTopLayer,
  showOverlayInTopLayer,
} from "./shadow-host";

const QUICK_SWITCH_MIN_DISPLAY_MS = 100;
const QUICK_SWITCH_INITIAL_BATCH = 36;
const QUICK_SWITCH_CHUNK_SIZE = 40;

let quickSwitchOverlay: HTMLElement | null = null;
let quickSwitchGrid: HTMLElement | null = null;
let quickSwitchCards: HTMLElement[] = [];
let quickSwitchLastSelectedIndex = -1;
let unsubscribeQuickSwitchTheme: (() => void) | null = null;
let unsubscribeQuickSwitchViewMode: (() => void) | null = null;

// Timestamp when the quick switch overlay became ready for Alt-release switching.
let quickSwitchReadyTime = 0;
let quickSwitchAltTrackingInstalled = false;
let quickSwitchAltHeld = false;
let quickSwitchSawAltModifier = false;
let quickSwitchAltReleasedBeforeShow = false;
let quickSwitchAltReleasedAt = 0;
let quickSwitchCommitTimer: ReturnType<typeof setTimeout> | null = null;
let quickSwitchCommitScheduled = false;
let quickSwitchInvokedViaAlt = true;
let quickSwitchRenderFrame: number | null = null;
let quickSwitchCloseHandler: ((commitPromise?: Promise<void>) => void) | null =
  null;

export function setQuickSwitchCloseHandler(
  handler: ((commitPromise?: Promise<void>) => void) | null,
): void {
  quickSwitchCloseHandler = handler;
}

export function noteQuickSwitchInvocationStarting(): void {
  // Clear any unrelated earlier Alt release (e.g. Alt+Left or Alt+Tab) before
  // this Quick Switch invocation opens, so only a release during open counts.
  quickSwitchAltReleasedBeforeShow = false;
  quickSwitchAltReleasedAt = 0;
}

function noteQuickSwitchAltDown(): void {
  quickSwitchAltHeld = true;
  quickSwitchSawAltModifier = true;
  quickSwitchAltReleasedBeforeShow = false;
}

function noteQuickSwitchAltUp(): void {
  quickSwitchAltHeld = false;
  quickSwitchAltReleasedAt = Date.now();
  if (!state.isQuickSwitchVisible) {
    quickSwitchAltReleasedBeforeShow = true;
  }
}

function handleQuickSwitchAltTrackDown(e: KeyboardEvent): void {
  if (shouldObserveAltDownFromKeyEvent(e)) {
    noteQuickSwitchAltDown();
  } else if (quickSwitchAltHeld && e.altKey === false) {
    noteQuickSwitchAltUp();
  }
}

function handleQuickSwitchAltTrackUp(e: KeyboardEvent): void {
  if (shouldObserveAltUpFromKeyUp(e, quickSwitchAltHeld)) {
    noteQuickSwitchAltUp();
  } else if (e.altKey === true) {
    noteQuickSwitchAltDown();
  }
}

function handleQuickSwitchAltTrackBlur(): void {
  if (!state.isQuickSwitchVisible) {
    quickSwitchAltHeld = false;
  }
}

function handleQuickSwitchAltTrackVisibility(): void {
  if (document.hidden && !state.isQuickSwitchVisible) {
    quickSwitchAltHeld = false;
  }
}

export function installQuickSwitchAltTracking(): void {
  if (quickSwitchAltTrackingInstalled) return;
  quickSwitchAltTrackingInstalled = true;
  window.addEventListener("keydown", handleQuickSwitchAltTrackDown, true);
  window.addEventListener("keyup", handleQuickSwitchAltTrackUp, true);
  window.addEventListener("blur", handleQuickSwitchAltTrackBlur, true);
  document.addEventListener(
    "visibilitychange",
    handleQuickSwitchAltTrackVisibility,
    true,
  );
}

function clearQuickSwitchCommitTimer(): void {
  if (quickSwitchCommitTimer) {
    clearTimeout(quickSwitchCommitTimer);
    quickSwitchCommitTimer = null;
  }
  quickSwitchCommitScheduled = false;
}

function scheduleQuickSwitchCommit(): void {
  if (!state.isQuickSwitchVisible || quickSwitchCommitScheduled) return;

  const elapsed = Date.now() - quickSwitchReadyTime;
  if (elapsed < QUICK_SWITCH_MIN_DISPLAY_MS) {
    quickSwitchCommitScheduled = true;
    quickSwitchCommitTimer = setTimeout(() => {
      quickSwitchCommitTimer = null;
      quickSwitchCommitScheduled = false;
      if (state.isQuickSwitchVisible) {
        switchToQuickSwitchSelected();
      }
    }, QUICK_SWITCH_MIN_DISPLAY_MS - elapsed);
    return;
  }

  switchToQuickSwitchSelected();
}

function handleQuickSwitchPointerMove(e: PointerEvent): void {
  if (!state.isQuickSwitchVisible) return;

  if (e.altKey) {
    noteQuickSwitchAltDown();
    return;
  }
  if (shouldCommitOnQuickSwitchPointer(e, quickSwitchSawAltModifier)) {
    scheduleQuickSwitchCommit();
  }
}

function updateQuickSwitchViewUI(mode: LayoutViewMode = quickSwitchViewMode.get()): void {
  if (!quickSwitchOverlay || !quickSwitchGrid) return;

  quickSwitchGrid.classList.toggle("list-view", mode === "list");
  invalidateGridColumnCache(quickSwitchGrid);

  const gridBtn = quickSwitchOverlay.querySelector('[data-view="grid"]');
  const listBtn = quickSwitchOverlay.querySelector('[data-view="list"]');
  if (gridBtn) {
    gridBtn.classList.toggle("active", mode === "grid");
    gridBtn.setAttribute("aria-pressed", String(mode === "grid"));
  }
  if (listBtn) {
    listBtn.classList.toggle("active", mode === "list");
    listBtn.setAttribute("aria-pressed", String(mode === "list"));
  }

  // Cards bake in whether they carry a screenshot or a favicon tile, so rebuild
  // when the layout changes while Quick Switch is visible.
  if (state.isQuickSwitchVisible && state.quickSwitchTabs.length > 0) {
    renderQuickSwitchTabs(state.quickSwitchTabs);
  }
}

function createQuickSwitchOverlay(): void {
  if (
    quickSwitchOverlay &&
    quickSwitchOverlay.isConnected &&
    state.shadowRoot?.contains(quickSwitchOverlay)
  ) {
    return;
  }

  unsubscribeQuickSwitchTheme?.();
  unsubscribeQuickSwitchTheme = null;
  unsubscribeQuickSwitchViewMode?.();
  unsubscribeQuickSwitchViewMode = null;

  const shadowRoot = ensureShadowRoot();
  if (!shadowRoot) return;

  const currentView = quickSwitchViewMode.get();

  const overlay = createTopLayerOverlay(
    "quick-switch-overlay",
    "tab-flow-overlay quick-switch-mode",
    closeQuickSwitch,
  );

  const backdrop = document.createElement("div");
  backdrop.className = "tab-flow-backdrop";
  overlay.appendChild(backdrop);

  const container = document.createElement("div");
  container.className = "tab-flow-container quick-switch-container";
  container.setAttribute("role", "dialog");
  container.setAttribute("aria-modal", "true");
  applyPanelStyleContract(overlay, container);

  const sectionHeader = document.createElement("div");
  sectionHeader.className = "tab-flow-section-header";

  const sectionTitle = document.createElement("span");
  sectionTitle.className = "tab-flow-section-title";
  sectionTitle.textContent = "Switch Tabs";
  sectionTitle.id = "quick-switch-title";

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

  sectionHeader.appendChild(sectionTitle);
  sectionHeader.appendChild(viewToggle);
  container.appendChild(sectionHeader);

  const grid = document.createElement("div");
  grid.className = `tab-flow-grid quick-switch-grid ${currentView === "list" ? "list-view" : ""}`;
  grid.id = "quick-switch-grid";
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Quick switch tabs");
  grid.tabIndex = 0;
  container.appendChild(grid);

  const helpText = document.createElement("div");
  helpText.className = "tab-flow-help";
  helpText.id = "quick-switch-help";
  helpText.setAttribute("aria-live", "polite");
  helpText.setAttribute("aria-atomic", "true");
  const quickSwitchHelp = [
    { keys: ["Alt+Q"], action: "Cycle" },
    { keys: ["Tab"], action: "Next" },
    { keys: ["Shift+Tab"], action: "Prev" },
    { keys: ["Del"], action: "Close" },
    { keys: ["Alt"], action: "Release to Switch" },
    { keys: ["Esc"], action: "Cancel" },
  ];
  quickSwitchHelp.forEach((item) => {
    const span = document.createElement("span");
    item.keys.forEach((key) => {
      span.appendChild(createKbd(key));
      span.appendChild(document.createTextNode(" "));
    });
    span.appendChild(document.createTextNode(item.action));
    helpText.appendChild(span);
  });
  container.appendChild(helpText);

  container.setAttribute("aria-labelledby", sectionTitle.id);
  container.setAttribute("aria-describedby", helpText.id);
  const focusStart = createFocusGuard(() => grid.focus());
  const focusEnd = createFocusGuard(() => grid.focus());
  container.prepend(focusStart);
  container.appendChild(focusEnd);

  overlay.appendChild(container);

  viewToggle.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".view-toggle-btn",
    ) as HTMLButtonElement | null;
    if (!btn) return;
    const view = btn.dataset.view as LayoutViewMode | undefined;
    if (view === "grid" || view === "list") {
      quickSwitchViewMode.set(view);
    }
  });

  grid.addEventListener("click", (e) => {
    const card = (e.target as HTMLElement).closest(".tab-card") as HTMLElement | null;
    if (!card) return;
    const tabId = Number(card.dataset.tabId);
    if (Number.isFinite(tabId) && tabId > 0) {
      commitQuickSwitchTab(tabId);
    }
  });
  backdrop.addEventListener("click", closeQuickSwitch);

  quickSwitchOverlay = overlay;
  quickSwitchGrid = grid;
  unsubscribeQuickSwitchTheme = subscribeThemePreference((pref) => {
    applyThemeAttribute(overlay, pref);
  });
  unsubscribeQuickSwitchViewMode = quickSwitchViewMode.subscribe((mode) => {
    updateQuickSwitchViewUI(mode);
  });

  shadowRoot.appendChild(overlay);
}

function cancelQuickSwitchRenderFrame(): void {
  if (quickSwitchRenderFrame !== null) {
    cancelAnimationFrame(quickSwitchRenderFrame);
    quickSwitchRenderFrame = null;
  }
}

function appendQuickSwitchCardRange(
  tabs: Tab[],
  startIndex: number,
  endIndex: number,
): void {
  if (!quickSwitchGrid || startIndex >= endIndex) return;

  const fragment = document.createDocumentFragment();
  const listView = quickSwitchViewMode.get() === "list";
  const maps = buildCardContextMaps();

  for (let index = startIndex; index < endIndex; index++) {
    const tab = tabs[index];
    const card = createTabCard(tab, index, {
      listView,
      showControls: false,
      markCurrent: true,
      urlDisplay: "hostname",
      ...maps,
    });

    fragment.appendChild(card);
    quickSwitchCards.push(card);
  }

  quickSwitchGrid.appendChild(fragment);
}

function ensureQuickSwitchCardsRenderedUpTo(targetIndex: number): void {
  const tabs = state.quickSwitchTabs;
  if (!quickSwitchGrid || !tabs || quickSwitchCards.length >= tabs.length) return;
  if (targetIndex < quickSwitchCards.length) return;

  const targetEnd = Math.min(tabs.length, targetIndex + 1);
  appendQuickSwitchCardRange(tabs, quickSwitchCards.length, targetEnd);
  if (quickSwitchCards.length >= tabs.length) {
    cancelQuickSwitchRenderFrame();
  }
}

function renderQuickSwitchTabs(tabs: Tab[]): void {
  if (!quickSwitchGrid) return;

  cancelQuickSwitchRenderFrame();
  const grid = quickSwitchGrid;
  grid.textContent = "";
  quickSwitchCards = [];
  quickSwitchLastSelectedIndex = -1;

  const initialCount = Math.min(
    tabs.length,
    Math.max(QUICK_SWITCH_INITIAL_BATCH, state.selectedIndex + 12),
  );
  appendQuickSwitchCardRange(tabs, 0, initialCount);

  syncPanelDensity(
    grid.closest(".tab-flow-container") as HTMLElement | null,
    grid,
    tabs.length,
  );
  setupIntersectionObserver(grid);
  updateQuickSwitchSelection(true);

  if (initialCount < tabs.length) {
    const scheduleNextChunk = () => {
      quickSwitchRenderFrame = requestAnimationFrame(() => {
        quickSwitchRenderFrame = null;
        if (!state.isQuickSwitchVisible || state.quickSwitchTabs !== tabs) {
          return;
        }
        const start = quickSwitchCards.length;
        if (start >= tabs.length) return;
        const end = Math.min(tabs.length, start + QUICK_SWITCH_CHUNK_SIZE);
        appendQuickSwitchCardRange(tabs, start, end);
        if (end < tabs.length) {
          scheduleNextChunk();
        }
      });
    };
    scheduleNextChunk();
  }
}

function clearQuickSwitchRenderedTabs(): void {
  cancelQuickSwitchRenderFrame();
  if (quickSwitchGrid) {
    quickSwitchGrid.textContent = "";
  }
  quickSwitchCards = [];
  quickSwitchLastSelectedIndex = -1;
}

function applyQuickSwitchSelection(index: number, selected: boolean): void {
  const card = quickSwitchCards[index];
  if (!card) return;
  card.classList.toggle("selected", selected);
  card.setAttribute("aria-selected", selected ? "true" : "false");
}

export function updateQuickSwitchSelection(forceRefresh = false): void {
  if (!quickSwitchGrid) return;

  const selectedIndex = state.selectedIndex;
  ensureQuickSwitchCardsRenderedUpTo(selectedIndex);
  if (quickSwitchCards.length === 0) return;

  if (selectedIndex < 0 || selectedIndex >= quickSwitchCards.length) return;

  if (forceRefresh) {
    quickSwitchCards.forEach((card, index) => {
      const isSelected = index === selectedIndex;
      card.classList.toggle("selected", isSelected);
      card.setAttribute("aria-selected", isSelected ? "true" : "false");
    });
  } else if (quickSwitchLastSelectedIndex !== selectedIndex) {
    applyQuickSwitchSelection(quickSwitchLastSelectedIndex, false);
    applyQuickSwitchSelection(selectedIndex, true);
  }

  const selectedCard = quickSwitchCards[selectedIndex];
  selectedCard?.scrollIntoView({ block: "nearest", behavior: "auto" });
  quickSwitchLastSelectedIndex = selectedIndex;
}

export function advanceQuickSwitchSelection(step: number): void {
  if (!state.quickSwitchTabs || state.quickSwitchTabs.length === 0) return;

  const total = state.quickSwitchTabs.length;
  state.selectedIndex = (state.selectedIndex + step + total) % total;
  updateQuickSwitchSelection();
}

function advanceQuickSwitchSelectionDown(): void {
  if (!state.quickSwitchTabs || state.quickSwitchTabs.length === 0) return;

  const total = state.quickSwitchTabs.length;
  if (state.selectedIndex < 0) {
    state.selectedIndex = 0;
    updateQuickSwitchSelection();
    return;
  }
  const columnCount = getQuickSwitchColumnCount();
  let newIndex = state.selectedIndex + columnCount;
  if (newIndex >= total) {
    newIndex = state.selectedIndex % columnCount;
  }
  state.selectedIndex = newIndex;
  updateQuickSwitchSelection();
}

function advanceQuickSwitchSelectionUp(): void {
  if (!state.quickSwitchTabs || state.quickSwitchTabs.length === 0) return;

  const total = state.quickSwitchTabs.length;
  if (state.selectedIndex < 0) {
    state.selectedIndex = total - 1;
    updateQuickSwitchSelection();
    return;
  }
  const columnCount = getQuickSwitchColumnCount();
  let newIndex = state.selectedIndex - columnCount;
  if (newIndex < 0) {
    const remainder = state.selectedIndex % columnCount;
    let lastRowIndex = remainder;
    while (lastRowIndex + columnCount < total) {
      lastRowIndex += columnCount;
    }
    newIndex = lastRowIndex;
  }
  state.selectedIndex = newIndex;
  updateQuickSwitchSelection();
}

function getQuickSwitchColumnCount(): number {
  return countGridColumns(
    quickSwitchGrid,
    quickSwitchViewMode.get() === "list" ||
      Boolean(quickSwitchGrid?.classList.contains("list-view")),
  );
}

function closeQuickSwitchInternal(commitPromise?: Promise<void>): void {
  if (!state.isQuickSwitchVisible) return;

  state.isQuickSwitchVisible = false;
  focus.unlockPageInteraction();

  if (state.intersectionObserver) {
    state.intersectionObserver.disconnect();
    state.intersectionObserver = null;
  }

  clearQuickSwitchRenderedTabs();
  releaseTabPayloadState(state);
  quickSwitchReadyTime = 0;
  quickSwitchAltHeld = false;
  quickSwitchSawAltModifier = false;
  quickSwitchAltReleasedBeforeShow = false;
  quickSwitchInvokedViaAlt = true;
  clearQuickSwitchCommitTimer();

  if (quickSwitchOverlay) {
    hideOverlayFromTopLayer(quickSwitchOverlay);
  }

  window.removeEventListener("keydown", handleQuickSwitchKeyDown, true);
  window.removeEventListener("keyup", handleQuickSwitchKeyUp, true);
  window.removeEventListener("pointermove", handleQuickSwitchPointerMove, true);

  quickSwitchCloseHandler?.(commitPromise);
}

export function closeQuickSwitch(): void {
  closeQuickSwitchInternal();
}

const QUICK_SWITCH_ARROW_HANDLERS: Record<string, () => void> = {
  ArrowDown: advanceQuickSwitchSelectionDown,
  ArrowUp: advanceQuickSwitchSelectionUp,
  ArrowRight: () => advanceQuickSwitchSelection(1),
  ArrowLeft: () => advanceQuickSwitchSelection(-1),
};

function closeSelectedQuickSwitchTab(): void {
  const index = state.selectedIndex;
  const tab =
    state.quickSwitchTabs.length > 0 && index >= 0
      ? state.quickSwitchTabs[index]
      : undefined;
  const tabId = tab?.id;
  if (typeof tabId !== "number") return;

  void sendRuntimeMessage({ action: "closeTab", tabId });

  const remaining = state.quickSwitchTabs.filter((item) => item.id !== tabId);
  if (remaining.length === 0) {
    closeQuickSwitch();
    return;
  }

  state.quickSwitchTabs = remaining;
  state.selectedIndex = Math.min(index, remaining.length - 1);
  renderQuickSwitchTabs(remaining);
}

function handleQuickSwitchKeyDown(e: KeyboardEvent): void {
  if (!state.isQuickSwitchVisible) return;

  if (shouldObserveAltDownFromKeyEvent(e)) {
    noteQuickSwitchAltDown();
  } else if (shouldCommitOnQuickSwitchKeyDown(e, quickSwitchSawAltModifier)) {
    e.preventDefault();
    e.stopPropagation();
    scheduleQuickSwitchCommit();
    return;
  }

  if (e.defaultPrevented) return;

  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeQuickSwitch();
    return;
  }

  if (e.key === "Tab") {
    e.preventDefault();
    e.stopPropagation();
    advanceQuickSwitchSelection(e.shiftKey ? -1 : 1);
    return;
  }

  if (e.key === "Delete") {
    e.preventDefault();
    e.stopPropagation();
    closeSelectedQuickSwitchTab();
    return;
  }

  const arrowHandler = QUICK_SWITCH_ARROW_HANDLERS[e.key];
  if (arrowHandler) {
    e.preventDefault();
    e.stopPropagation();
    arrowHandler();
    return;
  }

  if (e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    switchToQuickSwitchSelected();
    return;
  }
}

function sendSwitchToTabMessage(tabId: number): Promise<void> {
  return sendRuntimeMessage({ action: "switchToTab", tabId }).then(() => undefined);
}

function commitQuickSwitchTab(tabId: number): void {
  clearQuickSwitchCommitTimer();
  closeQuickSwitchInternal(sendSwitchToTabMessage(tabId));
}

function switchToQuickSwitchSelected(): void {
  clearQuickSwitchCommitTimer();
  const tab =
    state.quickSwitchTabs.length > 0 && state.selectedIndex >= 0
      ? state.quickSwitchTabs[state.selectedIndex]
      : undefined;
  if (tab?.id) {
    commitQuickSwitchTab(tab.id);
    return;
  }
  closeQuickSwitch();
}

export function commitPendingQuickSwitchIfScheduled(): boolean {
  if (!state.isQuickSwitchVisible || !quickSwitchCommitScheduled) {
    return false;
  }
  switchToQuickSwitchSelected();
  return true;
}

function handleQuickSwitchKeyUp(e: KeyboardEvent): void {
  if (!state.isQuickSwitchVisible) return;

  if (!isAltKeyEvent(e) && e.altKey === true) {
    noteQuickSwitchAltDown();
  }

  if (!shouldCommitOnQuickSwitchKeyUp(e, quickSwitchSawAltModifier)) return;

  e.preventDefault();
  e.stopPropagation();
  scheduleQuickSwitchCommit();
}

export async function showQuickSwitch(
  tabs: Tab[],
  activeTabId: number | null | undefined,
  groups: Group[] = [],
  options: {
    invokedViaAltShortcut?: boolean;
    currentWindowId?: number | null;
    windows?: WindowInfo[];
  } = {},
): Promise<void> {
  installQuickSwitchAltTracking();

  if (state.isQuickSwitchVisible) return;

  if (state.isOverlayVisible) {
    closeOverlay();
  }

  createQuickSwitchOverlay();
  if (!quickSwitchOverlay) {
    return;
  }

  updateQuickSwitchViewUI();

  const resolvedCurrentWindowId =
    typeof options.currentWindowId === "number"
      ? options.currentWindowId
      : (tabs.find((tab) => tab.id === activeTabId)?.windowId ?? null);

  state.isQuickSwitchVisible = true;
  state.quickSwitchTabs = tabs;
  state.groups = groups;
  state.currentWindowId = resolvedCurrentWindowId;
  state.activeTabId = typeof activeTabId === "number" ? activeTabId : null;
  state.windows = Array.isArray(options.windows) ? options.windows : [];
  quickSwitchInvokedViaAlt = options.invokedViaAltShortcut ?? true;
  if (quickSwitchAltHeld) {
    quickSwitchSawAltModifier = true;
  }

  state.selectedIndex = getInitialSelectedIndex(tabs, activeTabId);

  showOverlayInTopLayer(quickSwitchOverlay);

  // Add keyboard listeners before rendering so Alt release is not missed on large tab sets.
  window.addEventListener("keydown", handleQuickSwitchKeyDown, true);
  window.addEventListener("keyup", handleQuickSwitchKeyUp, true);
  window.addEventListener("pointermove", handleQuickSwitchPointerMove, true);

  focus.lockPageInteraction();
  focus.blurPageElements();
  quickSwitchGrid?.focus();

  renderQuickSwitchTabs(tabs);
  quickSwitchReadyTime = Date.now();

  const hasRecentPreShowRelease = shouldCommitBecauseAltReleasedBeforeShow(
    quickSwitchAltReleasedBeforeShow,
    quickSwitchAltHeld,
    quickSwitchAltReleasedAt,
    Date.now(),
    undefined,
    quickSwitchInvokedViaAlt,
  );
  quickSwitchAltReleasedBeforeShow = false;

  if (hasRecentPreShowRelease) {
    scheduleQuickSwitchCommit();
  }
  // Never start a blind auto-commit timer when Alt wasn't observed before show:
  // on first press (freshly injected content script) or in the popup fallback,
  // Chrome consumes the initial Alt+Q keydown, so the user may still be holding
  // Alt to browse or cycle tabs. Commit happens on real Alt keyup, Enter, or click.
}
