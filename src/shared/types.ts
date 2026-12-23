// ============================================================================
// Shared Types - Single source of truth for all Tab Flow interfaces
// Used by: content script overlay, flow popup, quick-switch popup
// ============================================================================

export interface WindowInfo {
  id: number;
  label: string;
  shortLabel: string;
  isCurrent: boolean;
  incognito?: boolean;
  tabCount: number;
}

export interface Tab {
  id?: number;
  windowId?: number;
  windowLabel?: string;
  title?: string;
  url?: string;
  favIconUrl?: string;
  screenshot?: string | null;
  sessionId?: string;
  pinned?: boolean;
  active?: boolean;
  discarded?: boolean;
  audible?: boolean;
  hasMedia?: boolean;
  isPlaying?: boolean;
  canPrev?: boolean;
  canNext?: boolean;
  mediaTitle?: string;
  mutedInfo?: chrome.tabs.MutedInfo;
  groupId?: number;
  isWebSearch?: boolean;
  searchQuery?: string;
  source?: "bookmark";
  folderPath?: string;
  isRecent?: boolean;
  closedAt?: number;
  sessionKind?: "tab" | "window";
  index?: number;
  lastAccessed?: number;
}

export interface Group {
  id: number;
  title?: string;
  color: string;
  windowId?: number;
}
