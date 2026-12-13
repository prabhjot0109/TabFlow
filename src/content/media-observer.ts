// ============================================================================
// LIGHTWEIGHT PER-FRAME MEDIA OBSERVER (ISOLATED world)
// Dynamically registered only when the user enables full site access.
// Zero-message overhead on pages without media.
// ============================================================================

export interface FrameMediaPayload {
  hasMedia: boolean;
  isPlaying: boolean;
  canPrev?: boolean;
  canNext?: boolean;
  mediaTitle?: string;
}

function isMediaElementValid(el: HTMLMediaElement): boolean {
  try {
    if (el.currentSrc || el.src || el.srcObject || el.readyState > 0) {
      return true;
    }
    return el.querySelector("source") !== null;
  } catch {
    return false;
  }
}

function collectDomMediaElements(): HTMLMediaElement[] {
  const found: HTMLMediaElement[] = [];
  const visitedRoots = new Set<Node>();

  const walk = (root: Document | ShadowRoot) => {
    if (!root || visitedRoots.has(root)) return;
    visitedRoots.add(root);

    try {
      const els = root.querySelectorAll("video, audio");
      for (let i = 0; i < els.length; i++) {
        found.push(els[i] as HTMLMediaElement);
      }

      const all = root.querySelectorAll("*");
      for (let i = 0; i < all.length; i++) {
        const sr = (all[i] as HTMLElement).shadowRoot;
        if (sr) walk(sr);
      }
    } catch {
      // Ignore
    }
  };

  if (typeof document !== "undefined") {
    walk(document);
  }
  return found;
}

export function installMediaObserver(): void {
  const FLAG = "__tabFlowMediaObserverLoaded";
  const scope = window as unknown as Record<string, boolean | undefined>;
  if (scope[FLAG]) return;
  scope[FLAG] = true;

  let lastReportedKey = "";
  let latestMainState: FrameMediaPayload | null = null;
  let scanTimer: ReturnType<typeof setTimeout> | null = null;

  const sendReport = (payload: FrameMediaPayload) => {
    const key = JSON.stringify(payload);
    // Do not wake the service worker on pages that have never had media.
    if (!payload.hasMedia && !lastReportedKey) return;
    if (key === lastReportedKey) return;
    lastReportedKey = key;

    try {
      chrome.runtime.sendMessage(
        {
          action: "reportMediaPresence",
          hasMedia: payload.hasMedia,
          isPlaying: payload.isPlaying,
          canPrev: payload.canPrev,
          canNext: payload.canNext,
          mediaTitle: payload.mediaTitle,
        },
        () => {
          if (chrome.runtime.lastError) {
            // Ignore service worker wakeup/disconnect errors
          }
        },
      );
    } catch {
      // Ignore
    }
  };

  const scanAndReport = () => {
    try {
      const elements = collectDomMediaElements().filter(isMediaElementValid);
      const domHasMedia = elements.length > 0;
      const domIsPlaying = elements.some(
        (el) => !el.paused && !el.ended && isMediaElementValid(el),
      );

      const mainHasMedia = Boolean(latestMainState?.hasMedia);
      const mainIsPlaying = Boolean(latestMainState?.isPlaying);

      sendReport({
        hasMedia: domHasMedia || mainHasMedia,
        isPlaying: domIsPlaying || mainIsPlaying,
        canPrev: Boolean(latestMainState?.canPrev),
        canNext: Boolean(latestMainState?.canNext),
        mediaTitle: latestMainState?.mediaTitle,
      });
    } catch {
      // Ignore
    }
  };

  const scheduleScan = () => {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scanAndReport();
    }, 50);
  };

  window.addEventListener("__tabFlowMediaState", (event: Event) => {
    const detail = (event as CustomEvent<FrameMediaPayload>).detail;
    if (!detail || typeof detail !== "object") return;
    latestMainState = {
      hasMedia: Boolean(detail.hasMedia),
      isPlaying: Boolean(detail.isPlaying),
      canPrev: Boolean(detail.canPrev),
      canNext: Boolean(detail.canNext),
      mediaTitle: detail.mediaTitle,
    };
    scanAndReport();
  });

  try {
    const events = ["play", "playing", "pause", "ended", "emptied", "loadedmetadata"];
    for (const evt of events) {
      document.addEventListener(evt, scheduleScan, true);
    }
  } catch {
    // Ignore
  }

  const runInitialScan = () => {
    if ("requestIdleCallback" in window) {
      (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback(
        scanAndReport,
        { timeout: 1500 },
      );
    } else {
      setTimeout(scanAndReport, 500);
    }
  };

  if (document.readyState === "complete") {
    runInitialScan();
  } else {
    window.addEventListener("load", runInitialScan, { once: true });
  }
}

installMediaObserver();
