import { state } from "../state";
import { SHADOW_CSS, SHADOW_HOST_ID } from "./styles";
import * as focus from "../input/focus";

const activeShadowRoots = new WeakSet<ShadowRoot>();
let overlayCloseHandler: (() => void) | null = null;

export function setOverlayCloseHandler(handler: (() => void) | null): void {
  overlayCloseHandler = handler;
}

export function notifyOverlayClosed(): void {
  overlayCloseHandler?.();
}

export function createKbd(text: string): HTMLElement {
  const kbd = document.createElement("kbd");
  kbd.textContent = text;
  return kbd;
}

export function createFocusGuard(onFocus: () => void): HTMLElement {
  const guard = document.createElement("span");
  guard.className = "tab-flow-focus-guard";
  guard.tabIndex = 0;
  guard.setAttribute("aria-hidden", "true");
  guard.addEventListener("focus", onFocus);
  return guard;
}

export function createTopLayerOverlay(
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

function getFullscreenContainer(): HTMLElement | null {
  const d = document as Document & { webkitFullscreenElement?: Element | null };
  const fsEl = (document.fullscreenElement ||
    d.webkitFullscreenElement) as HTMLElement | null;
  if (!fsEl) return null;

  // Appending to a <video> element is unreliable for overlay rendering.
  if (fsEl.tagName === "VIDEO") {
    return (fsEl.parentElement as HTMLElement | null) || null;
  }
  return fsEl;
}

export function ensureHostMountedAbovePage(): void {
  if (!state.host) return;

  const fullscreenContainer = getFullscreenContainer();
  const mountTarget =
    fullscreenContainer || document.documentElement || document.body;
  if (!mountTarget) return;

  try {
    // Only move when the target actually changed (entering/leaving fullscreen).
    // Re-appending an element that is already in place re-inserts the whole
    // shadow tree for nothing, and would close an open modal <dialog>.
    if (state.host.parentNode !== mountTarget) {
      mountTarget.appendChild(state.host);
    }
  } catch {
    // Ignore mount errors on restricted DOM states.
  }
}

export function showOverlayInTopLayer(overlay: HTMLElement | null): void {
  if (!(overlay instanceof HTMLDialogElement)) return;

  ensureHostMountedAbovePage();

  if (!overlay.open) {
    try {
      overlay.showModal();
    } catch {
      overlay.setAttribute("open", "");
    }
  }

  overlay.style.visibility = "visible";
  overlay.style.pointerEvents = "auto";
}

export function hideOverlayFromTopLayer(overlay: HTMLElement | null): void {
  if (!(overlay instanceof HTMLDialogElement)) return;

  overlay.style.visibility = "hidden";
  overlay.style.pointerEvents = "none";

  if (overlay.open) {
    overlay.close();
  } else {
    overlay.removeAttribute("open");
  }
}

function installShadowEventGuards(shadowRoot: ShadowRoot): void {
  if (activeShadowRoots.has(shadowRoot)) return;
  activeShadowRoots.add(shadowRoot);

  const stopBubbleToPage = (e: Event) => {
    if (!state.isOverlayVisible && !state.isQuickSwitchVisible) return;
    if (!focus.isEventFromOurExtension(e)) return;

    // Prevent site-level listeners from seeing extension input.
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === "function") {
      e.stopImmediatePropagation();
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

export function ensureShadowRoot(): ShadowRoot | null {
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
        // Complete isolation from host page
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

    installShadowEventGuards(state.shadowRoot);
    return state.shadowRoot;
  } catch (error) {
    console.error("[Tab Flow] Failed to initialize shadow root:", error);
    return null;
  }
}
