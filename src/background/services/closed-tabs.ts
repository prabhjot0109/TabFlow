export interface RecentClosedItem {
  kind: "tab" | "window";
  sessionId?: string;
  closedAt: number;
  title: string;
  url: string;
  favIconUrl: string;
}

export interface LiveTabSnapshot {
  title: string;
  url: string;
  favIconUrl?: string;
}

const SESSION_CLOSED_TABS_KEY = "tabFlowSessionClosedTabs";
const MAX_TRACKED_CLOSED_TABS = 100;

const liveTabs = new Map<number, LiveTabSnapshot>();
let liveTabsInitialized = false;
let trackedClosedCache: RecentClosedItem[] | null = null;
let closedTabsMutationQueue: Promise<void> = Promise.resolve();

function enqueueClosedTabsMutation(task: () => Promise<void>): Promise<void> {
  const run = closedTabsMutationQueue.then(task, task);
  closedTabsMutationQueue = run.catch(() => {});
  return run;
}

export function isTrackableClosedUrl(url: string | undefined): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "file:"
    );
  } catch {
    return false;
  }
}

export function extractSessionClosedItems(
  sessions: chrome.sessions.Session[],
): RecentClosedItem[] {
  const items: RecentClosedItem[] = [];

  for (const s of sessions) {
    const closedAt =
      typeof s.lastModified === "number" && s.lastModified > 0
        ? s.lastModified * 1000
        : 0;

    if (s.tab) {
      items.push({
        kind: "tab",
        sessionId: s.tab.sessionId,
        closedAt,
        title: s.tab.title || s.tab.url || "Untitled",
        url: s.tab.url || "",
        favIconUrl: s.tab.favIconUrl || "",
      });
    } else if (s.window && Array.isArray(s.window.tabs) && s.window.tabs.length > 0) {
      for (const t of s.window.tabs) {
        items.push({
          kind: "tab",
          sessionId: t.sessionId || s.window.sessionId,
          closedAt,
          title: t.title || t.url || "Untitled",
          url: t.url || "",
          favIconUrl: t.favIconUrl || "",
        });
      }
    } else if (s.window && s.window.sessionId) {
      items.push({
        kind: "window",
        sessionId: s.window.sessionId,
        closedAt,
        title: "Closed Window",
        url: "",
        favIconUrl: "",
      });
    }
  }

  items.sort((a, b) => b.closedAt - a.closedAt);
  return items;
}

export function upsertTrackedClosedTab(
  existing: RecentClosedItem[],
  entry: RecentClosedItem,
  maxItems = MAX_TRACKED_CLOSED_TABS,
): RecentClosedItem[] {
  if (!isTrackableClosedUrl(entry.url)) return existing;
  const normalizedUrl = entry.url.trim();
  const filtered = existing.filter((item) => item.url !== normalizedUrl);
  return [{ ...entry, url: normalizedUrl }, ...filtered].slice(0, maxItems);
}

export function mergeRecentlyClosedItems(
  sessionItems: RecentClosedItem[],
  trackedItems: RecentClosedItem[],
  limit = MAX_TRACKED_CLOSED_TABS,
): RecentClosedItem[] {
  const maxItems = Math.max(1, limit);
  const merged: RecentClosedItem[] = [];
  const seenUrls = new Set<string>();
  const seenSessions = new Set<string>();

  for (const item of sessionItems) {
    if (item.sessionId && seenSessions.has(item.sessionId) && !item.url) {
      continue;
    }
    if (item.url) {
      const normalized = item.url.trim();
      if (seenUrls.has(normalized)) continue;
      seenUrls.add(normalized);
    }
    if (item.sessionId) {
      seenSessions.add(item.sessionId);
    }
    merged.push(item);
    if (merged.length >= maxItems) return merged;
  }

  const sortedTracked = [...trackedItems].sort(
    (a, b) => b.closedAt - a.closedAt,
  );
  for (const item of sortedTracked) {
    if (!item.url) continue;
    const normalized = item.url.trim();
    if (seenUrls.has(normalized)) continue;
    seenUrls.add(normalized);
    merged.push({ ...item, url: normalized });
    if (merged.length >= maxItems) break;
  }

  return merged;
}

async function readTrackedClosedTabs(): Promise<RecentClosedItem[]> {
  if (trackedClosedCache) return trackedClosedCache;
  try {
    const stored = await chrome.storage.session.get([SESSION_CLOSED_TABS_KEY]);
    const raw = stored?.[SESSION_CLOSED_TABS_KEY];
    trackedClosedCache = Array.isArray(raw) ? (raw as RecentClosedItem[]) : [];
  } catch {
    trackedClosedCache = [];
  }
  return trackedClosedCache;
}

async function writeTrackedClosedTabs(items: RecentClosedItem[]): Promise<void> {
  trackedClosedCache = items;
  try {
    await chrome.storage.session.set({ [SESSION_CLOSED_TABS_KEY]: items });
  } catch {
    // Ignore storage errors.
  }
}

export function recordLiveTab(tab: chrome.tabs.Tab): void {
  if (typeof tab.id !== "number") return;
  const url = tab.url || tab.pendingUrl;
  if (!isTrackableClosedUrl(url)) return;
  liveTabs.set(tab.id, {
    title: tab.title?.trim() || url,
    url: url.trim(),
    favIconUrl: tab.favIconUrl,
  });
}

export async function initClosedTabsTracker(): Promise<void> {
  if (!liveTabsInitialized && typeof chrome !== "undefined" && chrome.tabs) {
    liveTabsInitialized = true;
    try {
      const tabs = await chrome.tabs.query({});
      for (const tab of tabs) {
        recordLiveTab(tab);
      }
    } catch {
      // Ignore startup query failure.
    }
  }
  await readTrackedClosedTabs();
}

export async function recordClosedTabById(tabId: number): Promise<void> {
  const snapshot = liveTabs.get(tabId);
  liveTabs.delete(tabId);
  if (!snapshot || !isTrackableClosedUrl(snapshot.url)) return;

  await enqueueClosedTabsMutation(async () => {
    const existing = await readTrackedClosedTabs();
    const next = upsertTrackedClosedTab(existing, {
      kind: "tab",
      closedAt: Date.now(),
      title: snapshot.title || snapshot.url,
      url: snapshot.url,
      favIconUrl: snapshot.favIconUrl || "",
    });
    await writeTrackedClosedTabs(next);
  });
}

export async function removeTrackedClosedTab(url: string): Promise<void> {
  const normalized = url.trim();
  if (!normalized) return;

  await enqueueClosedTabsMutation(async () => {
    const existing = await readTrackedClosedTabs();
    const next = existing.filter((item) => item.url !== normalized);
    if (next.length !== existing.length) {
      await writeTrackedClosedTabs(next);
    }
  });
}

export async function getRecentlyClosedItems(
  maxResults = MAX_TRACKED_CLOSED_TABS,
): Promise<RecentClosedItem[]> {
  const limit = Math.max(1, Math.min(maxResults, MAX_TRACKED_CLOSED_TABS));
  const [sessions, tracked] = await Promise.all([
    chrome.sessions.getRecentlyClosed({ maxResults: 25 }).catch(() => []),
    readTrackedClosedTabs(),
  ]);
  const sessionItems = extractSessionClosedItems(sessions);
  return mergeRecentlyClosedItems(sessionItems, tracked, limit);
}
