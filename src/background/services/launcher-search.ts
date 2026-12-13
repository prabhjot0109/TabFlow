import type { Tab } from "../../shared/types.ts";
import { hasBookmarksAccess } from "../../shared/launcher-access.ts";
import { matchTabFields } from "../../content/input/tab-filter.ts";

export interface BookmarkNodeLike {
  id?: string;
  title?: string;
  url?: string;
  dateAdded?: number;
  children?: BookmarkNodeLike[];
}

export interface FlattenedBookmark {
  title: string;
  url: string;
  folderPath?: string;
  dateAdded: number;
}

export interface BookmarkSearchResponse {
  enabled: boolean;
  results: Tab[];
}

let cachedBookmarks: FlattenedBookmark[] | null = null;
let cacheListenersRegistered = false;

export function isNavigableBookmarkUrl(url: string | undefined): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "file:" ||
      parsed.protocol === "chrome:" ||
      parsed.protocol === "edge:"
    );
  } catch {
    return false;
  }
}

export function flattenBookmarkTree(
  nodes: BookmarkNodeLike[],
  parentSegments: string[] = [],
): FlattenedBookmark[] {
  const flattened: FlattenedBookmark[] = [];

  for (const node of nodes) {
    if (!node) continue;

    if (isNavigableBookmarkUrl(node.url)) {
      const url = node.url.trim();
      const folderPath =
        parentSegments.length > 0 ? parentSegments.join(" / ") : undefined;
      flattened.push({
        title: node.title?.trim() || url,
        url,
        folderPath,
        dateAdded: typeof node.dateAdded === "number" ? node.dateAdded : 0,
      });
      continue;
    }

    if (Array.isArray(node.children) && node.children.length > 0) {
      const label = node.title?.trim();
      // Skip the synthetic root node ("0") or empty folder titles.
      const nextSegments =
        node.id === "0" || !label ? parentSegments : [...parentSegments, label];
      flattened.push(...flattenBookmarkTree(node.children, nextSegments));
    }
  }

  return flattened;
}

export function rankBookmarkResults(
  bookmarks: FlattenedBookmark[],
  query: string,
  limit = 30,
): Tab[] {
  const trimmedQuery = query.trim();
  const maxItems = Math.max(1, limit);

  const byUrl = new Map<string, FlattenedBookmark>();
  for (const item of bookmarks) {
    if (!isNavigableBookmarkUrl(item.url)) continue;
    const url = item.url.trim();
    const existing = byUrl.get(url);
    if (!existing || item.dateAdded > existing.dateAdded) {
      byUrl.set(url, { ...item, url });
    }
  }

  const deduped = Array.from(byUrl.values());

  if (!trimmedQuery) {
    deduped.sort((a, b) => b.dateAdded - a.dateAdded);
    return deduped.slice(0, maxItems).map((entry) => ({
      title: entry.title,
      url: entry.url,
      source: "bookmark",
      folderPath: entry.folderPath,
      lastAccessed: entry.dateAdded,
    }));
  }

  const scored: Array<{ entry: FlattenedBookmark; score: number }> = [];
  for (const entry of deduped) {
    const match = matchTabFields(
      [
        { text: entry.title, weight: 8 },
        { text: entry.url, weight: 2 },
        { text: entry.folderPath, weight: 0 },
      ],
      trimmedQuery,
    );
    if (!match.match) continue;
    scored.push({ entry, score: match.score });
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    return b.entry.dateAdded - a.entry.dateAdded;
  });

  return scored.slice(0, maxItems).map(({ entry }) => ({
    title: entry.title,
    url: entry.url,
    source: "bookmark",
    folderPath: entry.folderPath,
    lastAccessed: entry.dateAdded,
  }));
}

export function invalidateBookmarkCache(): void {
  cachedBookmarks = null;
}

function ensureBookmarkCacheListeners(): void {
  if (cacheListenersRegistered || typeof chrome === "undefined" || !chrome.bookmarks) {
    return;
  }
  cacheListenersRegistered = true;
  const invalidate = () => {
    cachedBookmarks = null;
  };
  chrome.bookmarks.onCreated?.addListener(invalidate);
  chrome.bookmarks.onRemoved?.addListener(invalidate);
  chrome.bookmarks.onChanged?.addListener(invalidate);
  chrome.bookmarks.onMoved?.addListener(invalidate);
}

async function getAllFlattenedBookmarks(): Promise<FlattenedBookmark[]> {
  ensureBookmarkCacheListeners();
  if (cachedBookmarks) {
    return cachedBookmarks;
  }
  const tree = await chrome.bookmarks.getTree().catch(() => []);
  cachedBookmarks = flattenBookmarkTree(tree);
  return cachedBookmarks;
}

export async function searchBookmarks(
  query: string,
  limit = 30,
): Promise<BookmarkSearchResponse> {
  const granted = await hasBookmarksAccess();
  if (!granted) {
    cachedBookmarks = null;
    return {
      enabled: false,
      results: [],
    };
  }

  const maxItems = Math.max(1, Math.min(limit, 60));
  const bookmarks = await getAllFlattenedBookmarks();

  return {
    enabled: true,
    results: rankBookmarkResults(bookmarks, query, maxItems),
  };
}
