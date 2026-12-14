import { getCenteredPopupBounds } from "../../shared/panel";
import { postRuntimeMessage } from "../../shared/runtime-message";

export type PopupKind = "flow" | "quickSwitch";

interface PopupSlotConfig {
  pagePath: string;
  storageKey: string;
  cycleAction: string;
  label: string;
}

const POPUP_SLOTS: Record<PopupKind, PopupSlotConfig> = {
  flow: {
    pagePath: "src/flow/index.html",
    storageKey: "FlowTabData",
    cycleAction: "FlowPopupCycleNext",
    label: "Flow",
  },
  quickSwitch: {
    pagePath: "src/quick-switch/index.html",
    storageKey: "QuickSwitchTabData",
    cycleAction: "QuickSwitchPopupCycleNext",
    label: "Quick Switch",
  },
};

export class PopupWindowManager {
  private static instance: PopupWindowManager | null = null;
  private readonly windowIds: Record<PopupKind, number | null> = {
    flow: null,
    quickSwitch: null,
  };
  private readonly pendingOpens: Partial<Record<PopupKind, Promise<void>>> = {};
  private removedListenerRegistered = false;

  private constructor() {}

  static getInstance(): PopupWindowManager {
    if (!PopupWindowManager.instance) {
      PopupWindowManager.instance = new PopupWindowManager();
    }
    return PopupWindowManager.instance;
  }

  private ensureRemovedListener(): void {
    if (
      this.removedListenerRegistered ||
      typeof chrome === "undefined" ||
      !chrome.windows?.onRemoved
    ) {
      return;
    }
    this.removedListenerRegistered = true;
    chrome.windows.onRemoved.addListener((windowId: number) => {
      if (windowId === this.windowIds.flow) {
        this.windowIds.flow = null;
      }
      if (windowId === this.windowIds.quickSwitch) {
        this.windowIds.quickSwitch = null;
      }
    });
  }

  private getUrlPrefix(kind: PopupKind): string {
    return chrome.runtime.getURL(POPUP_SLOTS[kind].pagePath).split("?")[0];
  }

  private sendCycleMessage(kind: PopupKind): void {
    postRuntimeMessage({ action: POPUP_SLOTS[kind].cycleAction });
  }

  private async tryFocusAndCycleTrackedWindow(kind: PopupKind): Promise<boolean> {
    const trackedId = this.windowIds[kind];
    if (trackedId === null) return false;

    try {
      const existingWindow = await chrome.windows.get(trackedId);
      if (existingWindow) {
        await chrome.windows.update(trackedId, { focused: true });
        this.sendCycleMessage(kind);
        return true;
      }
    } catch {
      this.windowIds[kind] = null;
    }
    return false;
  }

  async cycleIfOpen(
    kind: PopupKind,
    commandTab?: chrome.tabs.Tab,
  ): Promise<boolean> {
    if (await this.tryFocusAndCycleTrackedWindow(kind)) {
      return true;
    }

    const urlPrefix = this.getUrlPrefix(kind);
    try {
      if (commandTab?.url?.startsWith(urlPrefix)) {
        const win =
          typeof commandTab.windowId === "number"
            ? await chrome.windows.get(commandTab.windowId).catch(() => null)
            : null;
        if (win?.type === "popup") {
          if (typeof win.id === "number") {
            this.windowIds[kind] = win.id;
            this.ensureRemovedListener();
          }
          this.sendCycleMessage(kind);
          return true;
        }
      } else if (!commandTab) {
        const currentWindow = await chrome.windows.getCurrent();
        if (currentWindow?.type === "popup" && typeof currentWindow.id === "number") {
          const [currentActiveTab] = await chrome.tabs.query({
            active: true,
            windowId: currentWindow.id,
          });
          if (currentActiveTab?.url?.startsWith(urlPrefix)) {
            this.windowIds[kind] = currentWindow.id;
            this.ensureRemovedListener();
            this.sendCycleMessage(kind);
            return true;
          }
        }
      }
    } catch {
      // Ignore detection errors and fall back to normal launch.
    }

    return false;
  }

  async openOrCycle(kind: PopupKind, payload: unknown): Promise<void> {
    const inFlight = this.pendingOpens[kind];
    if (inFlight) {
      await inFlight;
      if (await this.tryFocusAndCycleTrackedWindow(kind)) {
        return;
      }
    }

    const openTask = this.openOrCycleInternal(kind, payload).finally(() => {
      if (this.pendingOpens[kind] === openTask) {
        delete this.pendingOpens[kind];
      }
    });
    this.pendingOpens[kind] = openTask;
    await openTask;
  }

  private async openOrCycleInternal(kind: PopupKind, payload: unknown): Promise<void> {
    const slot = POPUP_SLOTS[kind];
    try {
      if (await this.tryFocusAndCycleTrackedWindow(kind)) {
        return;
      }

      await chrome.storage.session.set({
        [slot.storageKey]: payload,
      });

      const currentWindow = await chrome.windows.getCurrent();
      const popupBounds = getCenteredPopupBounds(currentWindow);

      this.ensureRemovedListener();
      const popupWindow = await chrome.windows.create({
        url: chrome.runtime.getURL(slot.pagePath),
        type: "popup",
        width: popupBounds.width,
        height: popupBounds.height,
        left: popupBounds.left,
        top: popupBounds.top,
        focused: true,
      });

      if (typeof popupWindow?.id === "number") {
        this.windowIds[kind] = popupWindow.id;
      }
    } catch (error) {
      console.error(`[POPUP] Failed to create ${slot.label} popup:`, error);
    }
  }
}

export const popupWindowManager = PopupWindowManager.getInstance();
