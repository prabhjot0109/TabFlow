// ============================================================================
// MEDIA TRACKER SERVICE
// Tracks per-frame media state for tabs (even when paused, muted, or in iframes)
// ============================================================================

export interface MediaStateReport {
  hasMedia?: boolean;
  isPlaying?: boolean;
  canPrev?: boolean;
  canNext?: boolean;
  mediaTitle?: string;
}

interface FrameMediaState {
  hasMedia: boolean;
  isPlaying: boolean;
  canPrev: boolean;
  canNext: boolean;
  mediaTitle?: string;
}

interface TabMediaSummary {
  hasMedia: boolean;
  isPlaying: boolean;
  canPrev: boolean;
  canNext: boolean;
  mediaTitle?: string;
}

export const AUDIBLE_SIGNAL_FRAME_ID = -1;

// Map<tabId, Map<frameId, FrameMediaState>>
const tabFrameStates = new Map<number, Map<number, FrameMediaState>>();

type PersistedMediaEntry = [number, Array<[number, FrameMediaState]>];

function saveMediaState(): void {
  try {
    const entries: PersistedMediaEntry[] = [];
    for (const [tabId, frames] of tabFrameStates.entries()) {
      entries.push([tabId, Array.from(frames.entries())]);
    }
    chrome.storage.session.set({ tabMediaFrames: entries });
  } catch {
    // Session storage might fail in non-extension test environments
  }
}

export async function loadTabsWithMedia(): Promise<void> {
  try {
    const data = await chrome.storage.session.get(["tabMediaFrames"]);
    if (Array.isArray(data.tabMediaFrames)) {
      for (const entry of data.tabMediaFrames as PersistedMediaEntry[]) {
        if (!Array.isArray(entry) || typeof entry[0] !== "number" || !Array.isArray(entry[1])) {
          continue;
        }
        const frameMap = new Map<number, FrameMediaState>();
        for (const [frameId, frameState] of entry[1]) {
          if (typeof frameId === "number" && frameState && typeof frameState === "object") {
            frameMap.set(frameId, {
              hasMedia: Boolean(frameState.hasMedia),
              isPlaying: Boolean(frameState.isPlaying),
              canPrev: Boolean(frameState.canPrev),
              canNext: Boolean(frameState.canNext),
              mediaTitle:
                typeof frameState.mediaTitle === "string" && frameState.mediaTitle.trim()
                  ? frameState.mediaTitle.trim()
                  : undefined,
            });
          }
        }
        if (frameMap.size > 0) {
          tabFrameStates.set(entry[0], frameMap);
        }
      }
    }
  } catch {
    // Ignore
  }
}

function summarizeTab(tabId: number): TabMediaSummary {
  const frames = tabFrameStates.get(tabId);
  if (!frames || frames.size === 0) {
    return { hasMedia: false, isPlaying: false, canPrev: false, canNext: false };
  }

  let hasMediaFlag = false;
  let isPlayingFlag = false;
  let canPrevFlag = false;
  let canNextFlag = false;
  let playingTitle: string | undefined;
  let fallbackTitle: string | undefined;

  for (const frame of frames.values()) {
    if (frame.hasMedia) hasMediaFlag = true;
    if (frame.isPlaying) isPlayingFlag = true;
    if (frame.canPrev) canPrevFlag = true;
    if (frame.canNext) canNextFlag = true;
    if (frame.mediaTitle) {
      if (frame.isPlaying && !playingTitle) {
        playingTitle = frame.mediaTitle;
      } else if (!fallbackTitle) {
        fallbackTitle = frame.mediaTitle;
      }
    }
  }

  return {
    hasMedia: hasMediaFlag || isPlayingFlag,
    isPlaying: isPlayingFlag,
    canPrev: canPrevFlag,
    canNext: canNextFlag,
    mediaTitle: playingTitle ?? fallbackTitle,
  };
}

export function getTabMediaSummary(tabId: number): TabMediaSummary {
  return summarizeTab(tabId);
}

export function hasMedia(tabId: number): boolean {
  return summarizeTab(tabId).hasMedia;
}

export function isMediaPlaying(tabId: number): boolean {
  return summarizeTab(tabId).isPlaying;
}

export function canPreviousTrack(tabId: number): boolean {
  return summarizeTab(tabId).canPrev;
}

export function canNextTrack(tabId: number): boolean {
  return summarizeTab(tabId).canNext;
}

export function getMediaTitle(tabId: number): string | undefined {
  return summarizeTab(tabId).mediaTitle;
}

export function addMediaTab(tabId: number, frameId = 0): void {
  reportMediaState(tabId, { hasMedia: true }, frameId);
}

export function reportMediaState(
  tabId: number,
  state: MediaStateReport,
  frameId = 0,
): void {
  let frames = tabFrameStates.get(tabId);
  const existing = frames?.get(frameId);

  // For real DOM/hook frames (frameId >= 0), allow `hasMedia: false` to clear a
  // frame (e.g. a short detached notification sound ended), while
  // `AUDIBLE_SIGNAL_FRAME_ID` (`tabs.onUpdated` audible=false) keeps `hasMedia`
  // sticky so paused tabs keep their controls.
  const resolvedHasMedia =
    frameId === AUDIBLE_SIGNAL_FRAME_ID
      ? Boolean(existing?.hasMedia || state.hasMedia || state.isPlaying)
      : typeof state.hasMedia === "boolean"
        ? state.hasMedia
        : Boolean(existing?.hasMedia || state.isPlaying);

  const resolvedIsPlaying =
    typeof state.isPlaying === "boolean"
      ? state.isPlaying
      : Boolean(existing?.isPlaying);

  const resolvedCanPrev =
    typeof state.canPrev === "boolean"
      ? state.canPrev
      : Boolean(existing?.canPrev);

  const resolvedCanNext =
    typeof state.canNext === "boolean"
      ? state.canNext
      : Boolean(existing?.canNext);

  const resolvedTitle =
    typeof state.mediaTitle === "string"
      ? state.mediaTitle.trim() || undefined
      : existing?.mediaTitle;

  const next: FrameMediaState = {
    hasMedia: resolvedHasMedia || resolvedIsPlaying,
    isPlaying: resolvedIsPlaying,
    canPrev: resolvedCanPrev,
    canNext: resolvedCanNext,
    mediaTitle: resolvedTitle,
  };

  if (
    !next.hasMedia &&
    !next.isPlaying &&
    !next.canPrev &&
    !next.canNext &&
    !next.mediaTitle
  ) {
    if (frames?.delete(frameId)) {
      if (frames.size === 0) {
        tabFrameStates.delete(tabId);
      }
      saveMediaState();
    }
    return;
  }

  if (
    existing &&
    existing.hasMedia === next.hasMedia &&
    existing.isPlaying === next.isPlaying &&
    existing.canPrev === next.canPrev &&
    existing.canNext === next.canNext &&
    existing.mediaTitle === next.mediaTitle
  ) {
    return;
  }

  if (!frames) {
    frames = new Map<number, FrameMediaState>();
    tabFrameStates.set(tabId, frames);
  }
  frames.set(frameId, next);
  saveMediaState();
}

export function reportAudibleChange(
  tabId: number,
  audible: boolean,
  isMuted: boolean,
): void {
  if (audible) {
    reportMediaState(
      tabId,
      { hasMedia: true, isPlaying: true },
      AUDIBLE_SIGNAL_FRAME_ID,
    );
    return;
  }

  // When a tab is muted in Chrome, `audible` flips false even while media
  // keeps playing silently. Preserve playback state unless the tab is unmuted.
  if (isMuted) {
    reportMediaState(tabId, { hasMedia: true }, AUDIBLE_SIGNAL_FRAME_ID);
    return;
  }

  reportMediaState(
    tabId,
    { hasMedia: false, isPlaying: false },
    AUDIBLE_SIGNAL_FRAME_ID,
  );
}

export function hasRealFrameReport(tabId: number): boolean {
  const frames = tabFrameStates.get(tabId);
  if (!frames) return false;
  for (const frameId of frames.keys()) {
    if (frameId >= 0) return true;
  }
  return false;
}

export function removeMediaTab(tabId: number): void {
  if (tabFrameStates.delete(tabId)) {
    saveMediaState();
  }
}

// Query currently audible and muted tabs on startup
export async function initializeAudibleTabs(): Promise<void> {
  try {
    const allTabs = await chrome.tabs.query({});
    for (const tab of allTabs) {
      if (!tab.id) continue;
      if (tab.audible) {
        reportMediaState(
          tab.id,
          { hasMedia: true, isPlaying: true },
          AUDIBLE_SIGNAL_FRAME_ID,
        );
      } else if (tab.mutedInfo?.muted) {
        reportMediaState(
          tab.id,
          { hasMedia: true },
          AUDIBLE_SIGNAL_FRAME_ID,
        );
      }
    }
    if (tabFrameStates.size > 0) {
      console.log(`[MEDIA] Initialized ${tabFrameStates.size} tabs with media`);
    }
  } catch (e) {
    console.debug("[MEDIA] Error initializing audible tabs:", e);
  }
}
