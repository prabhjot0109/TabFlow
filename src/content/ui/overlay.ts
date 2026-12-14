import { state, type Group, type Tab, type WindowInfo } from "../state";
import { SHADOW_CSS, SHADOW_HOST_ID } from "./styles";
import {
  closeDuplicateTabs,
  closeOverlay,
  closeShortcutsPopover,
  enterCommandMode,
  executeCommandById,
  getCachedLayoutViewMode,
  hideOverlayNotice,
  pauseAllMediaTabs,
  refreshShortcutsPopoverList,
  setLayoutViewMode,
  setViewMode,
  setWindowScope,
  syncCommandModeChrome,
  syncDuplicatesToolbar,
  syncGroupsToolbar,
  syncMediaToolbar,
  syncWindowToolbar,
  toggleDuplicatesFilter,
  toggleGroupFilter,
  toggleMediaFilter,
  toggleMuteAllMediaTabs,
  toggleShortcutsPopover,
} from "../actions";
import type { CommandId } from "../input/commands";
import { getScopedTabs } from "../input/tab-filter";
import {
  applyPanelStyleContract,
  syncPanelDensity,
} from "./panel-layout";
import {
  applyThemeAttribute,
  resolveEffectiveTheme,
  subscribeThemePreference,
  toggleThemePreference,
} from "../../shared/theme";
import { createSmartSearchHandler } from "../input/search";
import {
  handleSearchKeydown,
  handleGridClick,
  handleKeyDown,
  handleKeyUp,
} from "../input/keyboard";
import {
  buildCardContextMaps,
  countGridColumns,
  createCommandIcon,
  createTabCard,
  invalidateGridColumnCache,
  renderTabsStandard,
  renderTabsVirtual,
  setupIntersectionObserver,
  shouldUseVirtualRendering,
} from "./rendering";
import { releaseTabPayloadState } from "../memory";
import * as focus from "../input/focus";
import {
  QUICK_SWITCH_UNTRACKED_ALT_COMMIT_MS,
  QUICK_SWITCH_UNTRACKED_ALT_CYCLE_COMMIT_MS,
  isAltKeyEvent,
  shouldCommitBecauseAltReleasedBeforeShow,
  shouldCommitOnQuickSwitchKeyDown,
  shouldCommitOnQuickSwitchKeyUp,
  shouldCommitOnQuickSwitchPointer,
  shouldObserveAltDownFromKeyEvent,
  shouldObserveAltUpFromKeyUp,
  shouldStartUntrackedAltAutoCommit,
} from "../input/quick-switch-alt";

const DEBUG_LOGGING = false;
const log = (...args: unknown[]) => {
  if (DEBUG_LOGGING) {
    console.log(...args);
  }
};

const SVG_NS = "http://www.w3.org/2000/svg";

function createSvgElement(tag: string): SVGElement {
  return document.createElementNS(SVG_NS, tag);
}

function createGridIcon(): SVGSVGElement {
  const svg = createSvgElement("svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const rects = [
    { x: "3", y: "3" },
    { x: "14", y: "3" },
    { x: "3", y: "14" },
    { x: "14", y: "14" },
  ];

  rects.forEach(({ x, y }) => {
    const rect = createSvgElement("rect");
    rect.setAttribute("x", x);
    rect.setAttribute("y", y);
    rect.setAttribute("width", "7");
    rect.setAttribute("height", "7");
    rect.setAttribute("rx", "1.5");
    svg.appendChild(rect);
  });

  return svg;
}

function createListIcon(): SVGSVGElement {
  const svg = createSvgElement("svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const elements = [
    { tag: "line", attrs: { x1: "8", y1: "6", x2: "21", y2: "6" } },
    { tag: "line", attrs: { x1: "8", y1: "12", x2: "21", y2: "12" } },
    { tag: "line", attrs: { x1: "8", y1: "18", x2: "21", y2: "18" } },
    { tag: "line", attrs: { x1: "3", y1: "6", x2: "3.01", y2: "6" } },
    { tag: "line", attrs: { x1: "3", y1: "12", x2: "3.01", y2: "12" } },
    { tag: "line", attrs: { x1: "3", y1: "18", x2: "3.01", y2: "18" } }
  ];

  elements.forEach(({ tag, attrs }) => {
    const el = createSvgElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
      el.setAttribute(key, val);
    }
    svg.appendChild(el);
  });

  return svg;
}

function createSunIcon(): SVGSVGElement {
  const svg = createSvgElement("svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const circle = createSvgElement("circle");
  circle.setAttribute("cx", "12");
  circle.setAttribute("cy", "12");
  circle.setAttribute("r", "4");
  svg.appendChild(circle);

  const rays = [
    ["12", "2", "12", "4"],
    ["12", "20", "12", "22"],
    ["4.93", "4.93", "6.34", "6.34"],
    ["17.66", "17.66", "19.07", "19.07"],
    ["2", "12", "4", "12"],
    ["20", "12", "22", "12"],
    ["6.34", "17.66", "4.93", "19.07"],
    ["19.07", "4.93", "17.66", "6.34"],
  ];
  for (const [x1, y1, x2, y2] of rays) {
    const line = createSvgElement("line");
    line.setAttribute("x1", x1);
    line.setAttribute("y1", y1);
    line.setAttribute("x2", x2);
    line.setAttribute("y2", y2);
    svg.appendChild(line);
  }
  return svg;
}

function createMoonIcon(): SVGSVGElement {
  const svg = createSvgElement("svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const path = createSvgElement("path");
  path.setAttribute("d", "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z");
  svg.appendChild(path);
  return svg;
}

function syncThemeToggleButton(btn: HTMLButtonElement | null | undefined): void {
  if (!btn) return;
  const effective = resolveEffectiveTheme();
  const isDark = effective === "dark";
  const label = isDark ? "Switch to Light Theme" : "Switch to Dark Theme";
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-pressed", String(!isDark));
  btn.replaceChildren(isDark ? createSunIcon() : createMoonIcon());
}

function createKbd(text: string): HTMLElement {
  const kbd = document.createElement("kbd");
  kbd.textContent = text;
  return kbd;
}

function createFocusGuard(onFocus: () => void): HTMLElement {
  const guard = document.createElement("span");
  guard.className = "tab-flow-focus-guard";
  guard.tabIndex = 0;
  guard.setAttribute("aria-hidden", "true");
  guard.addEventListener("focus", onFocus);
  return guard;
}

function createTopLayerOverlay(
  id: string,
  className: string,
  onCancel: () => void,
): HTMLDialogElement {
  const overlay = document.createElement("dialog");
  overlay.id = id;
  overlay.className = className;
  overlay.style.visibility = "hidden";
  overlay.style.pointerEvents = "none";
  overlay.addEventListener("cancel", (event) => {
    event.preventDefault();
    onCancel();
  });
  return overlay;
}

function showOverlayInTopLayer(overlay: HTMLElement | null): void {
  if (!(overlay instanceof HTMLDialogElement)) return;

  ensureHostMountedAbovePage();

  if (!overlay.open) {
    try {
      overlay.showModal();
    } catch (error) {
      log("[Tab Flow] Failed to enter top layer, using layered fallback:", error);
      overlay.setAttribute("open", "");
    }
  }

  overlay.style.visibility = "visible";
  overlay.style.pointerEvents = "auto";
}

function hideOverlayFromTopLayer(overlay: HTMLElement | null): void {
  if (!(overlay instanceof HTMLDialogElement)) return;

  overlay.style.visibility = "hidden";
  overlay.style.pointerEvents = "none";

  if (overlay.open) {
    overlay.close();
  } else {
    overlay.removeAttribute("open");
  }
}

// Track initialized shadow roots
const activeShadowRoots = new WeakSet<ShadowRoot>();

function installShadowEventGuards(shadowRoot: ShadowRoot) {
  if (activeShadowRoots.has(shadowRoot)) return;
  activeShadowRoots.add(shadowRoot);

  const stopBubbleToPage = (e: Event) => {
    if (!state.isOverlayVisible) return;
    if (!focus.isEventFromOurExtension(e as any)) return;

    // Prevent site-level listeners from seeing extension input.
    e.stopPropagation();
    if (typeof (e as any).stopImmediatePropagation === "function") {
      (e as any).stopImmediatePropagation();
    }
  };

  // Stop keyboard + input events from escaping the shadow boundary.
  const eventTypes = [
    "keydown",
    "keyup",
    "keypress",
    "beforeinput",
    "input",
    "textInput",
    "compositionstart",
    "compositionupdate",
    "compositionend",
    "click",
    "mousedown",
    "mouseup",
    "pointerdown",
    "pointerup",
    "contextmenu",
  ];

  for (const type of eventTypes) {
    shadowRoot.addEventListener(type, stopBubbleToPage);
  }
}

function getFullscreenContainer(): HTMLElement | null {
  const d: any = document as any;
  const fsEl = (document.fullscreenElement ||
    d.webkitFullscreenElement) as HTMLElement | null;
  if (!fsEl) return null;

  // Appending to a <video> element is unreliable for overlay rendering.
  if (fsEl.tagName === "VIDEO") {
    return (fsEl.parentElement as HTMLElement | null) || null;
  }
  return fsEl;
}

function ensureHostMountedAbovePage() {
  if (!state.host) return;

  const fullscreenContainer = getFullscreenContainer();
  const mountTarget =
    fullscreenContainer || document.documentElement || document.body;
  if (!mountTarget) return;

  try {
    // Only move when the target actually changed (entering/leaving fullscreen).
    // Re-appending an element that is already in place re-inserts the whole
    // shadow tree for nothing, and would close an open modal <dialog>.
    // Stacking is handled by z-index plus the dialog top layer, not order.
    if (state.host.parentNode !== mountTarget) {
      mountTarget.appendChild(state.host);
    }
  } catch {
    // Ignore.
  }
}

export function ensureShadowRoot() {
  try {
    if (!state.host || !state.host.isConnected) {
      state.shadowRoot = null;
      state.styleElement = null;
      const existingHost = document.getElementById(SHADOW_HOST_ID);
      if (existingHost) {
        state.host = existingHost;
      } else {
        const host = document.createElement("tab-flow-mount");
        host.id = SHADOW_HOST_ID;
        // CRITICAL: Complete isolation from host page
        host.style.cssText = `
        all: initial !important;
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        width: 0 !important;
        height: 0 !important;
        min-width: 0 !important;
        min-height: 0 !important;
        max-width: 0 !important;
        max-height: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        overflow: visible !important;
        z-index: 2147483647 !important;
        pointer-events: auto !important;
        display: block !important;
        visibility: visible !important;
        opacity: 1 !important;
        contain: layout style !important;
        isolation: isolate !important;
      `;
        // Mount as high as possible; when fullscreen is active we re-mount into the fullscreen container.
        (document.documentElement || document.body).appendChild(host);
        state.host = host;
      }
    }

    ensureHostMountedAbovePage();

    if (!state.shadowRoot) {
      if (state.host.shadowRoot) {
        state.shadowRoot = state.host.shadowRoot;
        // Clear stale DOM/styles left over from a previous extension load so
        // old stylesheet rules never bleed into the freshly injected UI.
        state.shadowRoot.textContent = "";
      } else {
        state.shadowRoot = state.host.attachShadow({ mode: "open" });
      }
    }
    if (!state.styleElement || !state.shadowRoot.contains(state.styleElement)) {
      const style = document.createElement("style");
      style.textContent = SHADOW_CSS;
      state.shadowRoot.appendChild(style);
      state.styleElement = style;
    }

    // Ensure we never leak events to the page while open.
    installShadowEventGuards(state.shadowRoot);
    return state.shadowRoot;
  } catch (error) {
    console.error("[Tab Flow] Failed to initialize shadow root:", error);
    return null;
  }
}

export function createOverlay() {
  if (state.overlay) return;

  const shadowRoot = ensureShadowRoot();
  if (!shadowRoot) {
    return;
  }

  // Create overlay container
  const overlay = createTopLayerOverlay(
    "visual-tab-flow-overlay",
    "tab-flow-overlay",
    closeOverlay,
  );

  // Create backdrop
  const backdrop = document.createElement("div");
  backdrop.className = "tab-flow-backdrop";
  overlay.appendChild(backdrop);

  // Create main container
  const container = document.createElement("div");
  container.className = "tab-flow-container";
  container.setAttribute("role", "dialog");
  container.setAttribute("aria-modal", "true");
  applyPanelStyleContract(overlay, container);

  // Search + actions row
  const searchRow = document.createElement("div");
  searchRow.className = "tab-flow-search-row";

  // Search wrapper and box
  const searchWrap = document.createElement("div");
  searchWrap.className = "tab-flow-search-wrap";

  const searchBox = document.createElement("input");
  searchBox.type = "text";
  searchBox.className = "tab-flow-search";
  searchBox.placeholder = "Search tabs by title or URL...";
  searchBox.autocomplete = "off";
  searchBox.setAttribute("aria-label", "Search tabs");
  // Ties the input to the listbox it drives, so aria-activedescendant set on
  // this input resolves against the grid's options.
  searchBox.setAttribute("aria-controls", "tab-flow-grid");

  // Clean magnifying glass search icon (Spotlight style)
  const searchIcon = document.createElement("div");
  searchIcon.className = "search-icon";
  const initialSearchSvg = createCommandIcon("search");
  initialSearchSvg.setAttribute("width", "20");
  initialSearchSvg.setAttribute("height", "20");
  searchIcon.appendChild(initialSearchSvg);

  // Tab hint on right side of search bar (Raycast style)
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

  // Section header: view title + tab groups only (when groups are open)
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

  // Use globally cached view mode (loaded from chrome.storage at extension init)
  const currentView = getCachedLayoutViewMode();

  // Grid container with virtual scrolling support
  const grid = document.createElement("div");
  grid.className = `tab-flow-grid ${currentView === "list" ? "list-view" : ""}`;
  grid.id = "tab-flow-grid";
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Open tabs");
  container.appendChild(grid);

  // Actionable notice bar (hidden unless an error/permission hint is shown)
  const noticeBar = document.createElement("div");
  noticeBar.className = "tab-flow-notice hidden";
  noticeBar.setAttribute("role", "status");
  noticeBar.setAttribute("aria-live", "polite");
  container.appendChild(noticeBar);

  // Bottom action & status bar: Window / Media controls on left, Grid/List + ? on right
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
  gridViewBtn.className = `view-toggle-btn ${currentView === "grid" ? "active" : ""
    }`;
  gridViewBtn.dataset.view = "grid";
  gridViewBtn.title = "Grid View";
  gridViewBtn.setAttribute("aria-label", "Grid view");
  gridViewBtn.setAttribute("aria-pressed", String(currentView === "grid"));
  gridViewBtn.appendChild(createGridIcon());

  const listViewBtn = document.createElement("button");
  listViewBtn.type = "button";
  listViewBtn.className = `view-toggle-btn ${currentView === "list" ? "active" : ""
    }`;
  listViewBtn.dataset.view = "list";
  listViewBtn.title = "List View";
  listViewBtn.setAttribute("aria-label", "List view");
  listViewBtn.setAttribute("aria-pressed", String(currentView === "list"));
  listViewBtn.appendChild(createListIcon());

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

  footerRight.appendChild(commandPaletteBtn);
  footerRight.appendChild(themeToggleBtn);
  footerRight.appendChild(viewToggle);

  footerBar.appendChild(footerLeft);
  footerBar.appendChild(footerRight);
  container.appendChild(footerBar);

  // Lightweight shortcut cheat-sheet popover (? key or footer button)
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

  // Event listeners with improved debounce/throttle strategy
  // Use different strategies for small vs large tab sets
  searchBox.addEventListener("input", createSmartSearchHandler());
  searchBox.addEventListener("keydown", handleSearchKeydown);
  backdrop.addEventListener("click", closeOverlay);

  // Event delegation for tab clicks (single listener)
  grid.addEventListener("click", handleGridClick);

  // Tab group filter pills (click to filter, mouse wheel to scroll horizontally)
  groupsBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".group-filter-btn"
    ) as HTMLButtonElement | null;
    if (!btn) return;
    const groupId = Number.parseInt(btn.dataset.groupId || "", 10);
    if (!Number.isNaN(groupId)) {
      toggleGroupFilter(groupId);
    }
  });

  groupsBar.addEventListener(
    "wheel",
    (e) => {
      if (groupsBar.scrollWidth <= groupsBar.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        groupsBar.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );

  // Window scope selector (All | 1 | 2 | ...) with horizontal wheel scroll
  windowBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".window-scope-btn"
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

  windowBar.addEventListener(
    "wheel",
    (e) => {
      const pills = windowBar.querySelector(".window-pills") as HTMLElement | null;
      if (!pills || pills.scrollWidth <= pills.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        pills.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );

  // Media toolbar actions (Media filter, Pause all, Mute/Unmute all)
  mediaBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".media-toolbar-btn"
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

  // Duplicates toolbar actions (toggle duplicate filter or close duplicate tabs)
  duplicatesBar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      "button[data-action]"
    ) as HTMLButtonElement | null;
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "toggle-duplicates-filter") {
      toggleDuplicatesFilter();
    } else if (action === "close-duplicates") {
      closeDuplicateTabs();
    }
  });

  // View toggle click handlers
  viewToggle.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".view-toggle-btn"
    ) as HTMLButtonElement;
    if (!btn) return;

    const view = btn.dataset.view as "grid" | "list";
    if (!view) return;

    setLayoutViewMode(view);
  });

  // Circular Light / Dark theme toggle
  themeToggleBtn.addEventListener("click", () => {
    toggleThemePreference();
    searchBox.focus();
  });

  subscribeThemePreference((pref) => {
    applyThemeAttribute(overlay, pref);
    syncThemeToggleButton(themeToggleBtn);
  });

  // Footer "? Shortcuts" button & popover interactions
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

  // Cache DOM references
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
    noticeBar,
    commandPaletteBtn,
    shortcutsScrim,
    shortcutsPopover,
    shortcutsList: null,
    shortcutsSearch: null,
  };

  shadowRoot.appendChild(overlay);

  log("[PERF] Overlay created with GPU acceleration and event delegation");
}

export function showTabFlow(
  tabs: Tab[],
  activeTabId: number | null | undefined,
  groups: Group[] = [],
  windowContext: {
    currentWindowId?: number | null;
    windows?: WindowInfo[];
  } = {},
) {
  log(`[Tab Flow] Opening with ${tabs.length} tabs and ${groups.length} groups`);

  // Capture fullscreen element before showing overlay
  const d: any = document as any;
  state.lastFullscreenElement =
    (document.fullscreenElement as HTMLElement | null) ||
    (d.webkitFullscreenElement as HTMLElement | null) ||
    null;

  if (state.isOverlayVisible && !state.isClosing) return;

  // showQuickSwitch closes this overlay; do the reverse here so the two can
  // never be on screen together. Both are modal <dialog>s in the same shadow
  // root, and Quick Switch's Alt-release listener stays armed on document —
  // releasing Alt would switch tabs out from under the Tab Flow UI.
  if (state.isQuickSwitchVisible) {
    closeQuickSwitch();
  }

  // Cancel any pending close
  if (state.closeTimeout) {
    clearTimeout(state.closeTimeout);
    state.closeTimeout = null;
  }
  state.isClosing = false;
  state.isOverlayVisible = true;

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
  state.shortcutsOpen = false;
  state.commandMode.active = false;
  state.commandMode.targetTabId = null;
  state.commandMode.commands = [];
  state.commandMode.selectedIndex = 0;

  createOverlay();
  closeShortcutsPopover({ restoreFocus: false });
  syncCommandModeChrome(false, null);
  hideOverlayNotice();

  if (!state.overlay) {
    state.isOverlayVisible = false;
    return;
  }

  const overlayEl = state.overlay;

  // Ensure host is mounted above page and inside fullscreen container when needed.
  ensureHostMountedAbovePage();

  showOverlayInTopLayer(overlayEl);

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
  syncWindowToolbar();
  syncGroupsToolbar();
  syncMediaToolbar();
  syncDuplicatesToolbar();

  // Clear any leftover mode styling from prior session
  if (state.domCache?.grid) {
    state.domCache.grid.classList.remove("search-mode");
    state.domCache.grid.classList.remove("recent-mode");
  }

  // Start selection at the second tab (most recently used that isn't current)
  // This mimics Alt+Tab behavior where pressing the shortcut once shows the previous tab
  const activeIndex = state.filteredTabs.findIndex(
    (tab: Tab) => tab.id === activeTabId,
  );
  if (state.filteredTabs.length > 1 && activeIndex === 0) {
    // Current tab is first (most recent), select the second one
    state.selectedIndex = 1;
  } else if (activeIndex > 0) {
    // Current tab is not first, select the first one (most recent)
    state.selectedIndex = 0;
  } else {
    state.selectedIndex = 0;
  }

  // Determine rendering strategy based on tab count
  if (shouldUseVirtualRendering(state.filteredTabs.length)) {
    log(
      "[PERF] Using virtual scrolling for",
      state.filteredTabs.length,
      "tabs"
    );
    renderTabsVirtual(state.filteredTabs);
  } else {
    renderTabsStandard(state.filteredTabs);
  }

  // Make visible immediately to allow focus and event trapping
  overlayEl.style.visibility = "visible";
  overlayEl.style.pointerEvents = "auto";
  state.isOverlayVisible = true;

  // Blur page and focus search immediately
  focus.lockPageInteraction();
  focus.blurPageElements();
  if (state.domCache.searchBox) {
    state.domCache.searchBox.value = "";
    state.domCache.searchBox.focus();
  }

  // Scroll to top by default
  if (state.domCache.grid) {
    state.domCache.grid.scrollTop = 0;
  }

  // Add keyboard listeners in capture phase so they still work even if
  // we stop bubbling out of the shadow DOM to prevent site shortcuts.
  document.addEventListener("keydown", handleKeyDown, true);
  document.addEventListener("keyup", handleKeyUp, true);

  // Aggressive Focus Enforcement: Prevent page from stealing focus or receiving keys
  // Using capture phase (true) to intercept events before they reach page elements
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

  // Block composition events
  document.addEventListener(
    "compositionstart",
    focus.handleGlobalComposition,
    true
  );
  document.addEventListener(
    "compositionupdate",
    focus.handleGlobalComposition,
    true
  );
  document.addEventListener(
    "compositionend",
    focus.handleGlobalComposition,
    true
  );

}

// ============================================================================
// QUICK SWITCH OVERLAY (Alt+Q - Alt+Tab style)
// ============================================================================

let quickSwitchOverlay: HTMLElement | null = null;
let quickSwitchGrid: HTMLElement | null = null;
let cachedQuickSwitchViewMode: "grid" | "list" = "grid"; // Default to grid
let quickSwitchCards: HTMLElement[] = [];
let quickSwitchLastSelectedIndex = -1;

// Timestamp when the quick switch overlay became ready for Alt-release switching.
// This prevents premature switches when Alt is released during initial render.
let quickSwitchReadyTime = 0;
const QUICK_SWITCH_MIN_DISPLAY_MS = 100;
let quickSwitchAltTrackingInstalled = false;
let quickSwitchAltHeld = false;
let quickSwitchSawAltModifier = false;
let quickSwitchAltReleasedBeforeShow = false;
let quickSwitchAltReleasedAt = 0;
let quickSwitchCommitTimer: ReturnType<typeof setTimeout> | null = null;
let quickSwitchCommitScheduled = false;
let quickSwitchUntrackedAltTimer: ReturnType<typeof setTimeout> | null = null;
let quickSwitchInvokedViaAlt = true;
let quickSwitchRenderFrame: number | null = null;
let quickSwitchCloseHandler: ((commitPromise?: Promise<void>) => void) | null =
  null;
let overlayCloseHandler: (() => void) | null = null;

export function setOverlayCloseHandler(handler: (() => void) | null) {
  overlayCloseHandler = handler;
}

export function notifyOverlayClosed() {
  overlayCloseHandler?.();
}

export function setQuickSwitchCloseHandler(
  handler: ((commitPromise?: Promise<void>) => void) | null,
) {
  quickSwitchCloseHandler = handler;
}

export function noteQuickSwitchInvocationStarting() {
  // Clear any unrelated earlier Alt release (e.g. Alt+Left or Alt+Tab) before
  // this Quick Switch invocation opens, so only a release during open counts.
  quickSwitchAltReleasedBeforeShow = false;
  quickSwitchAltReleasedAt = 0;
}

function clearQuickSwitchUntrackedAltTimer() {
  if (quickSwitchUntrackedAltTimer) {
    clearTimeout(quickSwitchUntrackedAltTimer);
    quickSwitchUntrackedAltTimer = null;
  }
}

function scheduleQuickSwitchUntrackedAltCommit(delayMs: number) {
  clearQuickSwitchUntrackedAltTimer();
  if (
    !state.isQuickSwitchVisible ||
    !quickSwitchInvokedViaAlt ||
    quickSwitchAltHeld
  ) {
    return;
  }

  quickSwitchUntrackedAltTimer = setTimeout(() => {
    quickSwitchUntrackedAltTimer = null;
    if (state.isQuickSwitchVisible && !quickSwitchAltHeld) {
      scheduleQuickSwitchCommit();
    }
  }, delayMs);
}

function noteQuickSwitchAltDown() {
  quickSwitchAltHeld = true;
  quickSwitchSawAltModifier = true;
  quickSwitchAltReleasedBeforeShow = false;
  clearQuickSwitchUntrackedAltTimer();
}

function noteQuickSwitchAltUp() {
  quickSwitchAltHeld = false;
  quickSwitchAltReleasedAt = Date.now();
  if (!state.isQuickSwitchVisible) {
    quickSwitchAltReleasedBeforeShow = true;
  }
}

function handleQuickSwitchAltTrackDown(e: KeyboardEvent) {
  if (shouldObserveAltDownFromKeyEvent(e)) {
    noteQuickSwitchAltDown();
  } else if (quickSwitchAltHeld && e.altKey === false) {
    noteQuickSwitchAltUp();
  }
}

function handleQuickSwitchAltTrackUp(e: KeyboardEvent) {
  if (shouldObserveAltUpFromKeyUp(e, quickSwitchAltHeld)) {
    noteQuickSwitchAltUp();
  } else if (e.altKey === true) {
    noteQuickSwitchAltDown();
  }
}

function handleQuickSwitchAltTrackBlur() {
  if (!state.isQuickSwitchVisible) {
    quickSwitchAltHeld = false;
  }
}

function handleQuickSwitchAltTrackVisibility() {
  if (document.hidden && !state.isQuickSwitchVisible) {
    quickSwitchAltHeld = false;
  }
}

export function installQuickSwitchAltTracking() {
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

function clearQuickSwitchCommitTimer() {
  if (quickSwitchCommitTimer) {
    clearTimeout(quickSwitchCommitTimer);
    quickSwitchCommitTimer = null;
  }
  quickSwitchCommitScheduled = false;
}

function scheduleQuickSwitchCommit() {
  if (!state.isQuickSwitchVisible || quickSwitchCommitScheduled) return;
  clearQuickSwitchUntrackedAltTimer();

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

function handleQuickSwitchPointerMove(e: PointerEvent) {
  if (!state.isQuickSwitchVisible) return;

  if (e.altKey) {
    noteQuickSwitchAltDown();
    return;
  }
  if (shouldCommitOnQuickSwitchPointer(e, quickSwitchSawAltModifier)) {
    scheduleQuickSwitchCommit();
  }
}

// Load quick switch view mode from chrome.storage once on script initialization
try {
  chrome.storage.local.get(["QuickSwitchViewMode"], (result) => {
    if (!chrome.runtime.lastError && result.QuickSwitchViewMode) {
      const mode = result.QuickSwitchViewMode as "grid" | "list";
      if (mode === "grid" || mode === "list") {
        cachedQuickSwitchViewMode = mode;
      }
    }
  });
} catch {
  // Ignore - use default
}

try {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    const updated = changes.QuickSwitchViewMode?.newValue as
      | "grid"
      | "list"
      | undefined;
    if (updated === "grid" || updated === "list") {
      cachedQuickSwitchViewMode = updated;
      updateQuickSwitchViewUI();
    }
  });
} catch {
  // Ignore - storage events may be unavailable in some contexts.
}

/** Update the quick switch UI to reflect current view mode */
function updateQuickSwitchViewUI() {
  if (!quickSwitchOverlay || !quickSwitchGrid) return;

  // Update grid class
  quickSwitchGrid.classList.toggle(
    "list-view",
    cachedQuickSwitchViewMode === "list"
  );
  invalidateGridColumnCache(quickSwitchGrid);

  // Update toggle buttons
  const gridBtn = quickSwitchOverlay.querySelector('[data-view="grid"]');
  const listBtn = quickSwitchOverlay.querySelector('[data-view="list"]');
  if (gridBtn) {
    gridBtn.classList.toggle("active", cachedQuickSwitchViewMode === "grid");
    gridBtn.setAttribute(
      "aria-pressed",
      String(cachedQuickSwitchViewMode === "grid")
    );
  }
  if (listBtn) {
    listBtn.classList.toggle("active", cachedQuickSwitchViewMode === "list");
    listBtn.setAttribute(
      "aria-pressed",
      String(cachedQuickSwitchViewMode === "list")
    );
  }

  // Rebuild for the new mode when this fires at the overlay while it is open
  // (a storage change from another tab or the options page).
  if (state.isQuickSwitchVisible && state.quickSwitchTabs.length > 0) {
    renderQuickSwitchTabs(state.quickSwitchTabs);
  }
}

function createQuickSwitchOverlay() {
  if (quickSwitchOverlay) return;

  const shadowRoot = ensureShadowRoot();
  if (!shadowRoot) return;

  // Create overlay container
  const overlay = createTopLayerOverlay(
    "quick-switch-overlay",
    "tab-flow-overlay quick-switch-mode",
    closeQuickSwitch,
  );

  // Create backdrop
  const backdrop = document.createElement("div");
  backdrop.className = "tab-flow-backdrop";
  overlay.appendChild(backdrop);

  // Create compact container
  const container = document.createElement("div");
  container.className = "tab-flow-container quick-switch-container";
  container.setAttribute("role", "dialog");
  container.setAttribute("aria-modal", "true");
  applyPanelStyleContract(overlay, container);

  // Section header with title and view toggle
  const sectionHeader = document.createElement("div");
  sectionHeader.className = "tab-flow-section-header";

  const sectionTitle = document.createElement("span");
  sectionTitle.className = "tab-flow-section-title";
  sectionTitle.textContent = "Switch Tabs";
  sectionTitle.id = "quick-switch-title";

  // View toggle
  const viewToggle = document.createElement("div");
  viewToggle.className = "tab-flow-view-toggle";

  const gridViewBtn = document.createElement("button");
  gridViewBtn.type = "button";
  gridViewBtn.className = `view-toggle-btn ${cachedQuickSwitchViewMode === "grid" ? "active" : ""
    }`;
  gridViewBtn.dataset.view = "grid";
  gridViewBtn.title = "Grid View";
  gridViewBtn.setAttribute("aria-label", "Grid view");
  gridViewBtn.setAttribute(
    "aria-pressed",
    String(cachedQuickSwitchViewMode === "grid")
  );
  gridViewBtn.appendChild(createGridIcon());

  const listViewBtn = document.createElement("button");
  listViewBtn.type = "button";
  listViewBtn.className = `view-toggle-btn ${cachedQuickSwitchViewMode === "list" ? "active" : ""
    }`;
  listViewBtn.dataset.view = "list";
  listViewBtn.title = "List View";
  listViewBtn.setAttribute("aria-label", "List view");
  listViewBtn.setAttribute(
    "aria-pressed",
    String(cachedQuickSwitchViewMode === "list")
  );
  listViewBtn.appendChild(createListIcon());

  viewToggle.appendChild(gridViewBtn);
  viewToggle.appendChild(listViewBtn);

  sectionHeader.appendChild(sectionTitle);
  sectionHeader.appendChild(viewToggle);
  container.appendChild(sectionHeader);

  // Grid container (starts with list view by default)
  const grid = document.createElement("div");
  grid.className = `tab-flow-grid quick-switch-grid ${cachedQuickSwitchViewMode === "list" ? "list-view" : ""
    }`;
  grid.id = "quick-switch-grid";
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Quick switch tabs");
  grid.tabIndex = 0;
  container.appendChild(grid);

  // Help text
  const helpText = document.createElement("div");
  helpText.className = "tab-flow-help";
  helpText.id = "quick-switch-help";
  helpText.setAttribute("aria-live", "polite");
  helpText.setAttribute("aria-atomic", "true");
  const quickSwitchHelp = [
    { keys: ["Alt+Q"], action: "Cycle" },
    { keys: ["↑↓"], action: "Navigate" },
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

  // View toggle click handlers
  viewToggle.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(
      ".view-toggle-btn"
    ) as HTMLButtonElement;
    if (!btn) return;

    const view = btn.dataset.view as "grid" | "list";
    if (!view) return;

    cachedQuickSwitchViewMode = view;

    // Persist to chrome.storage for global consistency
    try {
      chrome.storage.local.set({ QuickSwitchViewMode: view });
    } catch {
      // Ignore storage errors
    }

    // Update button states
    gridViewBtn.classList.toggle("active", view === "grid");
    listViewBtn.classList.toggle("active", view === "list");
    gridViewBtn.setAttribute("aria-pressed", String(view === "grid"));
    listViewBtn.setAttribute("aria-pressed", String(view === "list"));

    // Update grid class
    grid.classList.toggle("list-view", view === "list");
    invalidateGridColumnCache(grid);

    // Cards bake in whether they carry a screenshot or a favicon tile, so the
    // grid class alone is not enough — they have to be rebuilt for the new
    // mode. The main overlay's toggle already did this.
    renderQuickSwitchTabs(state.quickSwitchTabs);
  });

  // Click card (event delegation) or backdrop to close
  grid.addEventListener("click", (e) => {
    const card = (e.target as HTMLElement).closest(".tab-card") as HTMLElement | null;
    if (!card) return;
    const tabId = Number(card.dataset.tabId);
    if (Number.isFinite(tabId) && tabId > 0) {
      commitQuickSwitchTab(tabId);
    }
  });
  backdrop.addEventListener("click", closeQuickSwitch);

  // Store references
  quickSwitchOverlay = overlay;
  quickSwitchGrid = grid;
  subscribeThemePreference((pref) => {
    applyThemeAttribute(overlay, pref);
  });

  shadowRoot.appendChild(overlay);
}

const QUICK_SWITCH_INITIAL_BATCH = 36;
const QUICK_SWITCH_CHUNK_SIZE = 40;

function cancelQuickSwitchRenderFrame() {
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
  const listView = cachedQuickSwitchViewMode === "list";
  const maps = buildCardContextMaps();

  for (let index = startIndex; index < endIndex; index++) {
    const tab = tabs[index];
    // Same card builder the main overlay uses. These two used to be separate
    // ~150-line implementations that drifted apart — the favicons in this grid
    // were fixed once already because of it.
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

function renderQuickSwitchTabs(tabs: Tab[]) {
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

function clearQuickSwitchRenderedTabs() {
  cancelQuickSwitchRenderFrame();
  if (quickSwitchGrid) {
    quickSwitchGrid.textContent = "";
  }
  quickSwitchCards = [];
  quickSwitchLastSelectedIndex = -1;
}

function applyQuickSwitchSelection(index: number, selected: boolean) {
  const card = quickSwitchCards[index];
  if (!card) return;
  card.classList.toggle("selected", selected);
  card.setAttribute("aria-selected", selected ? "true" : "false");
}

export function updateQuickSwitchSelection(forceRefresh = false) {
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

export function advanceQuickSwitchSelection(
  step: number,
  options: { fromShortcutCycle?: boolean } = {},
) {
  if (!state.quickSwitchTabs || state.quickSwitchTabs.length === 0) return;

  const total = state.quickSwitchTabs.length;
  state.selectedIndex = (state.selectedIndex + step + total) % total;
  updateQuickSwitchSelection();

  if (options.fromShortcutCycle && quickSwitchUntrackedAltTimer !== null) {
    scheduleQuickSwitchUntrackedAltCommit(
      QUICK_SWITCH_UNTRACKED_ALT_CYCLE_COMMIT_MS,
    );
  }
}

export function advanceQuickSwitchSelectionDown() {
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

export function advanceQuickSwitchSelectionUp() {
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
    cachedQuickSwitchViewMode === "list" ||
      Boolean(quickSwitchGrid?.classList.contains("list-view")),
  );
}

function closeQuickSwitchInternal(commitPromise?: Promise<void>) {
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
  clearQuickSwitchUntrackedAltTimer();

  if (quickSwitchOverlay) {
    hideOverlayFromTopLayer(quickSwitchOverlay);
  }

  // Remove keyboard listeners
  window.removeEventListener("keydown", handleQuickSwitchKeyDown, true);
  window.removeEventListener("keyup", handleQuickSwitchKeyUp, true);
  window.removeEventListener("pointermove", handleQuickSwitchPointerMove, true);

  quickSwitchCloseHandler?.(commitPromise);
}

export function closeQuickSwitch() {
  closeQuickSwitchInternal();
}

const QUICK_SWITCH_ARROW_HANDLERS: Record<string, () => void> = {
  ArrowDown: advanceQuickSwitchSelectionDown,
  ArrowUp: advanceQuickSwitchSelectionUp,
  ArrowRight: () => advanceQuickSwitchSelection(1),
  ArrowLeft: () => advanceQuickSwitchSelection(-1),
};

function handleQuickSwitchKeyDown(e: KeyboardEvent) {
  if (!state.isQuickSwitchVisible) return;

  if (shouldObserveAltDownFromKeyEvent(e)) {
    noteQuickSwitchAltDown();
  } else if (shouldCommitOnQuickSwitchKeyDown(e, quickSwitchSawAltModifier)) {
    clearQuickSwitchUntrackedAltTimer();
    e.preventDefault();
    e.stopPropagation();
    scheduleQuickSwitchCommit();
    return;
  }

  if (e.defaultPrevented) return;

  // Escape to cancel
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeQuickSwitch();
    return;
  }

  // Arrow navigation
  const arrowHandler = QUICK_SWITCH_ARROW_HANDLERS[e.key];
  if (arrowHandler) {
    clearQuickSwitchUntrackedAltTimer();
    e.preventDefault();
    e.stopPropagation();
    arrowHandler();
    return;
  }

  // Enter to switch
  if (e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    switchToQuickSwitchSelected();
    return;
  }
}

function sendSwitchToTabMessage(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ action: "switchToTab", tabId }, () => {
        if (chrome.runtime.lastError) {
          console.debug(
            "[Quick Switch] switchToTab message error:",
            chrome.runtime.lastError.message,
          );
        }
        resolve();
      });
    } catch {
      resolve();
    }
  });
}

function commitQuickSwitchTab(tabId: number) {
  clearQuickSwitchCommitTimer();
  clearQuickSwitchUntrackedAltTimer();
  closeQuickSwitchInternal(sendSwitchToTabMessage(tabId));
}

function switchToQuickSwitchSelected() {
  clearQuickSwitchCommitTimer();
  clearQuickSwitchUntrackedAltTimer();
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

function handleQuickSwitchKeyUp(e: KeyboardEvent) {
  if (!state.isQuickSwitchVisible) return;

  if (!isAltKeyEvent(e) && e.altKey === true) {
    noteQuickSwitchAltDown();
  }

  // Commit on Alt release, matching Windows Alt+Tab. Also commit when a later
  // keyup shows Alt is already up, which recovers a dropped Alt keyup.
  if (!shouldCommitOnQuickSwitchKeyUp(e, quickSwitchSawAltModifier)) return;

  e.preventDefault();
  e.stopPropagation();
  scheduleQuickSwitchCommit();
}

export async function showQuickSwitch(
  tabs: Tab[],
  activeTabId: number | null | undefined,
  groups: Group[] = [],
  options: { invokedViaAltShortcut?: boolean } = {},
) {
  log(`[Quick Switch] Opening with ${tabs.length} tabs and ${groups.length} groups`);

  installQuickSwitchAltTracking();

  if (state.isQuickSwitchVisible) return;

  // Close regular overlay if open
  if (state.isOverlayVisible) {
    closeOverlay();
  }

  createQuickSwitchOverlay();

  if (!quickSwitchOverlay) {
    return;
  }

  // Apply latest cached view mode immediately (kept in sync via storage events).
  updateQuickSwitchViewUI();

  state.isQuickSwitchVisible = true;
  state.quickSwitchTabs = tabs;
  state.groups = groups;
  quickSwitchInvokedViaAlt = options.invokedViaAltShortcut ?? true;
  if (quickSwitchAltHeld) {
    quickSwitchSawAltModifier = true;
  }

  // Start selection at the second tab (previous tab, like Alt+Tab)
  const activeIndex = tabs.findIndex((tab: Tab) => tab.id === activeTabId);
  if (tabs.length > 1 && activeIndex === 0) {
    state.selectedIndex = 1;
  } else if (activeIndex > 0) {
    state.selectedIndex = 0;
  } else {
    state.selectedIndex = 0;
  }

  // Show overlay
  showOverlayInTopLayer(quickSwitchOverlay);

  // Add keyboard listeners before rendering the tab list so Alt release is not
  // missed when many tabs make DOM work expensive.
  window.addEventListener("keydown", handleQuickSwitchKeyDown, true);
  window.addEventListener("keyup", handleQuickSwitchKeyUp, true);
  window.addEventListener("pointermove", handleQuickSwitchPointerMove, true);

  // Lock page interaction
  focus.lockPageInteraction();
  focus.blurPageElements();

  if (quickSwitchGrid) {
    // Setting focus to the grid ensures the keyup events continue to fire
    // even after document.body is marked inert.
    quickSwitchGrid.focus();
  }

  // Render tabs after the quick-switch commit listeners are active, then stamp
  // readyTime so slow renders don't bypass QUICK_SWITCH_MIN_DISPLAY_MS.
  renderQuickSwitchTabs(tabs);
  quickSwitchReadyTime = Date.now();

  // Alt may already have been released while the overlay was still opening.
  // The keyup happened before these listeners existed, so commit from the
  // tracked release instead of waiting for Enter.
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
  } else if (
    shouldStartUntrackedAltAutoCommit({
      invokedViaAltShortcut: quickSwitchInvokedViaAlt,
      altHeld: quickSwitchAltHeld,
      releasedBeforeShow: false,
    })
  ) {
    // Content script was just injected, focus was outside the page, or we are
    // in the popup fallback, so Alt down/up could not be observed before open.
    // Arm Alt recovery and commit shortly unless an Alt-held signal arrives.
    quickSwitchSawAltModifier = true;
    scheduleQuickSwitchUntrackedAltCommit(
      QUICK_SWITCH_UNTRACKED_ALT_COMMIT_MS,
    );
  }
}
