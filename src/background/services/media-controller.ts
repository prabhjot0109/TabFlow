import * as mediaTracker from "./media-tracker";

export type MediaCommand =
  | "togglePlayPause"
  | "play"
  | "pause"
  | "next"
  | "previous";

export interface TabMediaSnapshot {
  hasMedia: boolean;
  isPlaying: boolean;
  canPrev: boolean;
  canNext: boolean;
  mediaTitle?: string;
}

export interface MediaCommandResult {
  success: boolean;
  hasMedia: boolean;
  playing: boolean;
  canPrev: boolean;
  canNext: boolean;
  mediaTitle?: string;
  needsHostAccess?: boolean;
  error?: string;
}

interface MainBridgeResponse extends TabMediaSnapshot {
  success: boolean;
  error?: string;
}

// Self-contained MAIN-world function serialized by chrome.scripting.executeScript.
// Must NOT reference any module-level imports or external variables.
function runMainWorldMediaBridge(
  mode: "install" | "probe" | "command",
  command: MediaCommand | null,
  tabAudible: boolean,
): Promise<MainBridgeResponse> | MainBridgeResponse {
  const BRIDGE_KEY = Symbol.for("__tabFlowMediaBridge");
  const win = window as unknown as Record<symbol, unknown>;

  type ActionHandler = (details: MediaSessionActionDetails) => void;
  interface MediaBridge {
    getState: (audibleHint: boolean) => TabMediaSnapshot;
    executeCommand: (
      cmd: MediaCommand,
      audibleHint: boolean,
    ) => Promise<MainBridgeResponse>;
  }

  let bridge = win[BRIDGE_KEY] as MediaBridge | undefined;

  if (!bridge) {
    const trackedMediaRefs = new Set<WeakRef<HTMLMediaElement>>();
    const trackedMediaSet = new WeakSet<HTMLMediaElement>();
    const trackedAudioCtxRefs = new Set<WeakRef<AudioContext>>();
    const trackedAudioCtxSet = new WeakSet<AudioContext>();
    const suspendedContexts = new WeakSet<AudioContext>();
    const actionHandlers = new Map<MediaSessionAction, ActionHandler>();
    let lastPausedRefs: Array<WeakRef<HTMLMediaElement>> = [];
    let lastActionUsedMediaSession = false;
    let notifyTimer: number | null = null;
    let lastNotifiedKey = "";

    const isElementValidSource = (el: HTMLMediaElement): boolean => {
      try {
        if (el.currentSrc || el.src || el.srcObject || el.readyState > 0) {
          return true;
        }
        return el.querySelector("source") !== null;
      } catch {
        return false;
      }
    };

    const isShortEndedDetachedSfx = (el: HTMLMediaElement): boolean => {
      try {
        return (
          !el.isConnected &&
          el.ended &&
          Number.isFinite(el.duration) &&
          el.duration > 0 &&
          el.duration < 5
        );
      } catch {
        return false;
      }
    };

    const isElementPlaying = (el: HTMLMediaElement): boolean => {
      try {
        return !el.paused && !el.ended && isElementValidSource(el);
      } catch {
        return false;
      }
    };

    const collectDomMedia = (): HTMLMediaElement[] => {
      const found: HTMLMediaElement[] = [];
      const visitedRoots = new Set<Node>();

      const walk = (root: Document | ShadowRoot) => {
        if (!root || visitedRoots.has(root)) return;
        visitedRoots.add(root);

        try {
          const mediaEls = root.querySelectorAll("video, audio");
          for (let i = 0; i < mediaEls.length; i++) {
            found.push(mediaEls[i] as HTMLMediaElement);
          }

          const elements = root.querySelectorAll("*");
          for (let i = 0; i < elements.length; i++) {
            const sr = (elements[i] as HTMLElement).shadowRoot;
            if (sr) walk(sr);
          }
        } catch {
          // Ignore inaccessible roots
        }
      };

      if (typeof document !== "undefined") {
        walk(document);
      }
      return found;
    };

    const getAllMediaElements = (): HTMLMediaElement[] => {
      const result: HTMLMediaElement[] = [];
      const seen = new Set<HTMLMediaElement>();

      const domEls = collectDomMedia();
      for (let i = 0; i < domEls.length; i++) {
        const el = domEls[i];
        if (!seen.has(el) && isElementValidSource(el)) {
          seen.add(el);
          result.push(el);
        }
      }

      for (const ref of Array.from(trackedMediaRefs)) {
        const el = ref.deref();
        if (!el) {
          trackedMediaRefs.delete(ref);
          continue;
        }
        if (
          !seen.has(el) &&
          isElementValidSource(el) &&
          !isShortEndedDetachedSfx(el)
        ) {
          seen.add(el);
          result.push(el);
        }
      }

      return result;
    };

    const getActiveAudioContexts = (): AudioContext[] => {
      const list: AudioContext[] = [];
      for (const ref of Array.from(trackedAudioCtxRefs)) {
        const ctx = ref.deref();
        if (!ctx || ctx.state === "closed") {
          trackedAudioCtxRefs.delete(ref);
          continue;
        }
        list.push(ctx);
      }
      return list;
    };

    const getMediaTitle = (): string | undefined => {
      try {
        const meta = navigator.mediaSession?.metadata;
        if (meta?.title) {
          const title = meta.title.trim();
          const artist = meta.artist ? meta.artist.trim() : "";
          if (title) {
            return artist ? title + " — " + artist : title;
          }
        }
      } catch {
        // Ignore
      }
      return undefined;
    };

    const getState = (audibleHint: boolean): TabMediaSnapshot => {
      const elements = getAllMediaElements();
      const anyElementPlaying = elements.some(isElementPlaying);
      const msPlayback =
        typeof navigator !== "undefined" && navigator.mediaSession
          ? navigator.mediaSession.playbackState
          : "none";
      const hasMsPlayPause =
        actionHandlers.has("play") ||
        actionHandlers.has("pause") ||
        msPlayback === "playing" ||
        msPlayback === "paused";
      const canPrev = actionHandlers.has("previoustrack");
      const canNext = actionHandlers.has("nexttrack");

      const contexts = getActiveAudioContexts();
      const hasSuspendedCtx = contexts.some((c) => suspendedContexts.has(c));
      const hasRunningAudibleCtx =
        audibleHint && contexts.some((c) => c.state === "running");

      const isPlaying =
        anyElementPlaying ||
        msPlayback === "playing" ||
        hasRunningAudibleCtx ||
        (audibleHint && !hasMsPlayPause && elements.length === 0);

      const hasMedia =
        elements.length > 0 ||
        hasMsPlayPause ||
        canPrev ||
        canNext ||
        hasSuspendedCtx ||
        hasRunningAudibleCtx ||
        audibleHint;

      return {
        hasMedia,
        isPlaying,
        canPrev,
        canNext,
        mediaTitle: getMediaTitle(),
      };
    };

    const notifyObserverSoon = () => {
      if (notifyTimer !== null) {
        clearTimeout(notifyTimer);
      }
      notifyTimer = window.setTimeout(() => {
        notifyTimer = null;
        try {
          const snapshot = getState(false);
          const key = JSON.stringify(snapshot);
          if (key === lastNotifiedKey) return;
          lastNotifiedKey = key;
          window.dispatchEvent(
            new CustomEvent("__tabFlowMediaState", { detail: snapshot }),
          );
        } catch {
          // Ignore dispatch errors
        }
      }, 60);
    };

    const trackMediaElement = (el: unknown) => {
      if (!(el instanceof HTMLMediaElement)) return;
      if (trackedMediaSet.has(el)) return;
      trackedMediaSet.add(el);
      trackedMediaRefs.add(new WeakRef(el));
      try {
        el.addEventListener("play", notifyObserverSoon);
        el.addEventListener("playing", notifyObserverSoon);
        el.addEventListener("pause", notifyObserverSoon);
        el.addEventListener("ended", notifyObserverSoon);
      } catch {
        // Ignore
      }
    };

    // Wrap HTMLMediaElement.prototype.play & pause to capture detached Audio()
    // and closed Shadow DOM players.
    try {
      const origPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function patchedPlay(
        this: HTMLMediaElement,
        ...args: []
      ) {
        trackMediaElement(this);
        notifyObserverSoon();
        return origPlay.apply(this, args);
      };

      const origPause = HTMLMediaElement.prototype.pause;
      HTMLMediaElement.prototype.pause = function patchedPause(
        this: HTMLMediaElement,
        ...args: []
      ) {
        trackMediaElement(this);
        notifyObserverSoon();
        return origPause.apply(this, args);
      };
    } catch {
      // Ignore prototype patching failures on locked environments
    }

    // Wrap window.Audio constructor via Proxy so instanceof Audio stays intact.
    try {
      if (typeof window.Audio === "function") {
        const OrigAudio = window.Audio;
        window.Audio = new Proxy(OrigAudio, {
          construct(target, args, newTarget) {
            const el = Reflect.construct(target, args, newTarget);
            trackMediaElement(el);
            return el;
          },
        });
      }
    } catch {
      // Ignore
    }

    // Wrap MediaSession.prototype.setActionHandler to capture play/pause/prev/next.
    try {
      if (
        typeof MediaSession !== "undefined" &&
        MediaSession.prototype &&
        typeof MediaSession.prototype.setActionHandler === "function"
      ) {
        const origSetActionHandler = MediaSession.prototype.setActionHandler;
        MediaSession.prototype.setActionHandler =
          function patchedSetActionHandler(
            this: MediaSession,
            action: MediaSessionAction,
            handler: ActionHandler | null,
          ) {
            if (typeof handler === "function") {
              actionHandlers.set(action, handler);
            } else {
              actionHandlers.delete(action);
            }
            notifyObserverSoon();
            return origSetActionHandler.call(this, action, handler);
          };
      }
    } catch {
      // Ignore
    }

    // Wrap AudioContext / webkitAudioContext to control Web Audio API sound.
    const wrapAudioContext = (prop: "AudioContext" | "webkitAudioContext") => {
      try {
        const w = window as unknown as Record<string, unknown>;
        const Ctor = w[prop];
        if (typeof Ctor !== "function") return;
        w[prop] = new Proxy(Ctor as new (...args: unknown[]) => AudioContext, {
          construct(target, args, newTarget) {
            const ctx = Reflect.construct(
              target,
              args,
              newTarget,
            ) as AudioContext;
            if (ctx && !trackedAudioCtxSet.has(ctx)) {
              trackedAudioCtxSet.add(ctx);
              trackedAudioCtxRefs.add(new WeakRef(ctx));
            }
            return ctx;
          },
        });
      } catch {
        // Ignore
      }
    };
    wrapAudioContext("AudioContext");
    wrapAudioContext("webkitAudioContext");

    const pickBestPlayableElement = (
      elements: HTMLMediaElement[],
    ): HTMLMediaElement | null => {
      const pausedTargets: HTMLMediaElement[] = [];
      for (let i = 0; i < lastPausedRefs.length; i++) {
        const el = lastPausedRefs[i].deref();
        if (el && isElementValidSource(el) && !isShortEndedDetachedSfx(el)) {
          pausedTargets.push(el);
        }
      }
      if (pausedTargets.length > 0) {
        return pausedTargets[0];
      }

      let best: HTMLMediaElement | null = null;
      let bestScore = -Infinity;

      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (!isElementValidSource(el) || isShortEndedDetachedSfx(el)) continue;

        let score = 0;
        if (!el.muted) score += 100;
        if (!el.loop) score += 50;
        if (el.readyState > 0) score += 30;
        if (
          (Number.isFinite(el.duration) && el.duration >= 5) ||
          el.duration === Infinity
        ) {
          score += 20;
        }
        if (el.currentTime > 0) score += 15;
        if (el.tagName === "AUDIO") {
          score += 10;
        } else {
          try {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) score += 15;
          } catch {
            // Ignore layout check failure
          }
        }

        if (score > bestScore) {
          bestScore = score;
          best = el;
        }
      }

      return best;
    };

    const waitMs = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms));

    const executeCommand = async (
      cmd: MediaCommand,
      audibleHint: boolean,
    ): Promise<MainBridgeResponse> => {
      if (cmd === "next" || cmd === "previous") {
        const actionName: MediaSessionAction =
          cmd === "next" ? "nexttrack" : "previoustrack";
        const handler = actionHandlers.get(actionName);
        if (!handler) {
          const state = getState(audibleHint);
          return Object.assign({}, state, {
            success: false,
            error: "Track skip is not supported by this page",
          });
        }
        try {
          handler({ action: actionName });
          await waitMs(80);
          const state = getState(audibleHint);
          notifyObserverSoon();
          return Object.assign({}, state, { success: true });
        } catch (err) {
          const state = getState(audibleHint);
          return Object.assign({}, state, {
            success: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      const elements = getAllMediaElements();
      const playingEls = elements.filter(isElementPlaying);
      const msState =
        typeof navigator !== "undefined" && navigator.mediaSession
          ? navigator.mediaSession.playbackState
          : "none";
      const contexts = getActiveAudioContexts();
      const runningContexts = contexts.filter((c) => c.state === "running");
      const suspendedList = contexts.filter((c) => suspendedContexts.has(c));

      const currentlyPlaying =
        playingEls.length > 0 ||
        msState === "playing" ||
        (audibleHint && runningContexts.length > 0);

      const targetAction: "play" | "pause" =
        cmd === "togglePlayPause"
          ? currentlyPlaying
            ? "pause"
            : "play"
          : cmd;

      if (targetAction === "pause") {
        let acted = false;
        const pauseHandler = actionHandlers.get("pause");
        if (pauseHandler && (playingEls.length > 0 || msState === "playing")) {
          try {
            pauseHandler({ action: "pause" });
            lastActionUsedMediaSession = true;
            acted = true;
            await waitMs(60);
          } catch {
            // Fall through to direct element pause
          }
        }

        const stillPlayingEls = getAllMediaElements().filter(isElementPlaying);
        if (stillPlayingEls.length > 0) {
          lastPausedRefs = stillPlayingEls.map((el) => new WeakRef(el));
          for (let i = 0; i < stillPlayingEls.length; i++) {
            try {
              stillPlayingEls[i].pause();
              acted = true;
            } catch {
              // Ignore individual pause errors
            }
          }
        } else if (playingEls.length > 0) {
          lastPausedRefs = playingEls.map((el) => new WeakRef(el));
        }

        if (!acted && audibleHint && runningContexts.length > 0) {
          await Promise.allSettled(
            runningContexts.map((ctx) => {
              suspendedContexts.add(ctx);
              return ctx.suspend();
            }),
          );
          acted = true;
        }

        const finalState = getState(false);
        notifyObserverSoon();

        if (!acted && !finalState.hasMedia) {
          return Object.assign({}, finalState, {
            success: false,
            error: "No controllable media found in this frame",
          });
        }
        return Object.assign({}, finalState, { success: acted });
      }

      // targetAction === "play"
      let acted = false;

      if (
        suspendedList.length > 0 &&
        elements.length === 0 &&
        !actionHandlers.has("play")
      ) {
        await Promise.allSettled(
          suspendedList.map((ctx) => {
            suspendedContexts.delete(ctx);
            return ctx.resume();
          }),
        );
        acted = true;
        const resumedState = getState(true);
        notifyObserverSoon();
        return Object.assign({}, resumedState, { success: true });
      }

      const playHandler = actionHandlers.get("play");
      if (playHandler) {
        try {
          playHandler({ action: "play" });
          lastActionUsedMediaSession = true;
          acted = true;
          await waitMs(60);
        } catch {
          // Fall through to direct element play
        }
      }

      const afterMsElements = getAllMediaElements();
      if (!afterMsElements.some(isElementPlaying)) {
        const candidate = pickBestPlayableElement(afterMsElements);
        if (candidate) {
          try {
            await candidate.play();
            acted = true;
          } catch {
            // Try remaining elements if primary candidate was blocked
            for (let i = 0; i < afterMsElements.length; i++) {
              const alt = afterMsElements[i];
              if (alt === candidate) continue;
              try {
                await alt.play();
                acted = true;
                break;
              } catch {
                // Ignore individual failure
              }
            }
          }
        }
      }

      if (suspendedList.length > 0 && !acted) {
        await Promise.allSettled(
          suspendedList.map((ctx) => {
            suspendedContexts.delete(ctx);
            return ctx.resume();
          }),
        );
        acted = true;
      }

      const finalState = getState(acted);
      notifyObserverSoon();

      if (!finalState.hasMedia) {
        return Object.assign({}, finalState, {
          success: false,
          error: "No controllable media found in this frame",
        });
      }

      return finalState.isPlaying || acted
        ? Object.assign({}, finalState, { success: true })
        : Object.assign({}, finalState, {
            success: false,
            error: "Playback was blocked by the page or browser",
          });
    };

    bridge = { getState, executeCommand };
    win[BRIDGE_KEY] = bridge;
  }

  if (mode === "install") {
    return Object.assign({}, bridge.getState(tabAudible), { success: true });
  }
  if (mode === "probe") {
    return Object.assign({}, bridge.getState(tabAudible), { success: true });
  }
  if (mode === "command" && command) {
    return bridge.executeCommand(command, tabAudible);
  }

  return Object.assign({}, bridge.getState(tabAudible), { success: false });
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isProtectedInjectionError(message: string): boolean {
  return (
    message.includes("cannot be scripted") ||
    message.includes("Cannot access a chrome://") ||
    message.includes("Cannot access a chrome-extension://") ||
    (message.includes("Cannot access") && message.includes("URL"))
  );
}

function isMissingHostPermissionError(message: string): boolean {
  return (
    message.includes("Extension manifest must request permission") ||
    message.includes("Cannot access contents of the page") ||
    message.includes("permission")
  );
}

export async function installMediaHookInTab(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: "MAIN",
      injectImmediately: true,
      func: runMainWorldMediaBridge,
      args: ["install", null, false],
    });
    return true;
  } catch {
    return false;
  }
}

export async function probeTabMedia(tabId: number): Promise<TabMediaSnapshot | null> {
  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const audibleHint = Boolean(tab?.audible);

    const results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: "MAIN",
      func: runMainWorldMediaBridge,
      args: ["probe", null, audibleHint],
    });

    if (!Array.isArray(results) || results.length === 0) {
      return null;
    }

    for (const entry of results) {
      const res = entry.result as MainBridgeResponse | undefined;
      if (!res || typeof res !== "object") continue;
      mediaTracker.reportMediaState(
        tabId,
        {
          hasMedia: res.hasMedia,
          isPlaying: res.isPlaying,
          canPrev: res.canPrev,
          canNext: res.canNext,
          mediaTitle: res.mediaTitle,
        },
        typeof entry.frameId === "number" ? entry.frameId : 0,
      );
    }

    return mediaTracker.getTabMediaSummary(tabId);
  } catch {
    return null;
  }
}

export async function executeTabMediaCommand(
  tabId: number,
  command: MediaCommand,
): Promise<MediaCommandResult> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const audibleHint = Boolean(tab?.audible);
  const mutedHint = Boolean(tab?.mutedInfo?.muted);

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: "MAIN",
      func: runMainWorldMediaBridge,
      args: ["command", command, audibleHint],
    });

    let anySuccess = false;
    let firstError: string | undefined;

    for (const entry of results) {
      const res = entry.result as MainBridgeResponse | undefined;
      if (!res || typeof res !== "object") continue;

      const frameId = typeof entry.frameId === "number" ? entry.frameId : 0;
      mediaTracker.reportMediaState(
        tabId,
        {
          hasMedia: res.hasMedia,
          isPlaying: res.isPlaying,
          canPrev: res.canPrev,
          canNext: res.canNext,
          mediaTitle: res.mediaTitle,
        },
        frameId,
      );

      if (res.success) {
        anySuccess = true;
      } else if (res.error && !firstError) {
        firstError = res.error;
      }
    }

    const summary = mediaTracker.getTabMediaSummary(tabId);

    if (anySuccess) {
      return {
        success: true,
        hasMedia: summary.hasMedia,
        playing: summary.isPlaying,
        canPrev: summary.canPrev,
        canNext: summary.canNext,
        mediaTitle: summary.mediaTitle,
      };
    }

    if (audibleHint && !summary.hasMedia) {
      return {
        success: false,
        hasMedia: true,
        playing: true,
        canPrev: summary.canPrev,
        canNext: summary.canNext,
        mediaTitle: summary.mediaTitle,
        error:
          "This audio started before Tab Flow attached. Reload the tab once or use Mute.",
      };
    }

    return {
      success: false,
      hasMedia: summary.hasMedia || mutedHint,
      playing: summary.isPlaying,
      canPrev: summary.canPrev,
      canNext: summary.canNext,
      mediaTitle: summary.mediaTitle,
      error:
        firstError ||
        "No controllable media found in this tab. Reload the tab once if audio is playing.",
    };
  } catch (error: unknown) {
    const msg = getErrorMessage(error);
    if (isProtectedInjectionError(msg)) {
      return {
        success: false,
        hasMedia: audibleHint || mutedHint,
        playing: audibleHint,
        canPrev: false,
        canNext: false,
        error: "Chrome blocks playback control on browser system pages.",
      };
    }

    if (isMissingHostPermissionError(msg)) {
      return {
        success: false,
        hasMedia: audibleHint || mutedHint,
        playing: audibleHint,
        canPrev: false,
        canNext: false,
        needsHostAccess: true,
        error:
          "Enable full site access in Settings to control playback on other tabs.",
      };
    }

    return {
      success: false,
      hasMedia: audibleHint || mutedHint,
      playing: audibleHint,
      canPrev: false,
      canNext: false,
      error: msg,
    };
  }
}
