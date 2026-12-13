import assert from "node:assert/strict";
import test from "node:test";

import {
  filterActiveTabs,
  findDuplicateTabs,
} from "../src/content/input/tab-filter.ts";

test("findDuplicateTabs returns zero duplicates for unique URLs and ignores non-tab or empty entries", () => {
  const tabs = [
    { id: 1, title: "PR 1", url: "https://github.com/org/repo/pull/1", lastAccessed: 300 },
    { id: 2, title: "PR 2", url: "https://github.com/org/repo/pull/2", lastAccessed: 200 },
    { id: 3, title: "Blank A", url: "", lastAccessed: 150 },
    { id: 4, title: "Blank B", url: "", lastAccessed: 100 },
    { id: 5, title: "Recent", url: "https://github.com/org/repo/pull/1", sessionId: "s1" },
    { id: 6, title: "Search", url: "https://github.com/org/repo/pull/1", isWebSearch: true },
  ];

  const summary = findDuplicateTabs(tabs);
  assert.equal(summary.duplicateCount, 0);
  assert.equal(summary.duplicateGroupCount, 0);
  assert.deepEqual(summary.duplicateTabIds, []);
  assert.equal(summary.duplicateGroupTabIds.size, 0);
});

test("findDuplicateTabs closes 2 of 3 exact-URL tabs while keeping the most recently accessed tab", () => {
  const tabs = [
    { id: 11, title: "PR older", url: "https://github.com/org/repo/pull/42", lastAccessed: 1000 },
    { id: 12, title: "PR newest", url: "https://github.com/org/repo/pull/42", lastAccessed: 3000 },
    { id: 13, title: "PR middle", url: "https://github.com/org/repo/pull/42", lastAccessed: 2000 },
  ];

  const summary = findDuplicateTabs(tabs);
  assert.equal(summary.duplicateCount, 2);
  assert.equal(summary.duplicateGroupCount, 1);
  assert.deepEqual(summary.duplicateTabIds.sort((a, b) => a - b), [11, 13]);
  assert.equal(summary.duplicateGroupTabIds.has(12), true);

  const remaining = tabs.filter((t) => !summary.duplicateTabIds.includes(t.id));
  assert.deepEqual(remaining.map((t) => t.id), [12]);
  assert.equal(findDuplicateTabs(remaining).duplicateCount, 0);
});

test("findDuplicateTabs prefers activeTabId and earlier recency order on tied lastAccessed", () => {
  const tabs = [
    { id: 21, title: "Copy A", url: "https://docs.example.com/guide", lastAccessed: 5000 },
    { id: 22, title: "Copy B", url: "https://docs.example.com/guide", lastAccessed: 5000 },
    { id: 23, title: "Copy C", url: "https://docs.example.com/guide", lastAccessed: 5000 },
  ];

  const summaryWithActive = findDuplicateTabs(tabs, 22);
  assert.deepEqual(summaryWithActive.duplicateTabIds.sort((a, b) => a - b), [21, 23]);

  const summaryWithoutActive = findDuplicateTabs(tabs, null);
  assert.deepEqual(summaryWithoutActive.duplicateTabIds.sort((a, b) => a - b), [22, 23]);
});

test("findDuplicateTabs always preserves the active/current tab even if another duplicate has a newer lastAccessed", () => {
  const tabs = [
    { id: 31, title: "Active Current", url: "https://app.example.com", lastAccessed: 1000, active: true },
    { id: 32, title: "Unused Newer Copy", url: "https://app.example.com", lastAccessed: 9000, active: false },
    { id: 33, title: "Oldest Copy", url: "https://app.example.com", lastAccessed: 500, active: false },
  ];

  // Even though tab 32 has a newer lastAccessed, activeTabId 31 is preserved.
  const summaryById = findDuplicateTabs(tabs, 31);
  assert.deepEqual(summaryById.duplicateTabIds.sort((a, b) => a - b), [32, 33]);

  // Even if activeTabId is omitted, tab.active=true is preserved over newer inactive copies.
  const summaryByFlag = findDuplicateTabs(tabs, null);
  assert.deepEqual(summaryByFlag.duplicateTabIds.sort((a, b) => a - b), [32, 33]);
});

test("findDuplicateTabs prefers pinned duplicates over newer unpinned copies when none are active", () => {
  const tabs = [
    { id: 41, title: "Pinned", url: "https://mail.example.com", lastAccessed: 1000, pinned: true },
    { id: 42, title: "Unpinned Newer", url: "https://mail.example.com", lastAccessed: 5000, pinned: false },
  ];

  const summary = findDuplicateTabs(tabs, null);
  assert.deepEqual(summary.duplicateTabIds, [42]);
});

test("findDuplicateTabs uses exact URL matching and aggregates multiple duplicate groups", () => {
  const tabs = [
    { id: 1, url: "https://www.google.com/search?q=tab+flow", lastAccessed: 500 },
    { id: 2, url: "https://www.google.com/search?q=tab+flow", lastAccessed: 400 },
    { id: 3, url: "https://www.google.com/search?q=other", lastAccessed: 450 },
    { id: 4, url: "https://github.com/pulls#top", lastAccessed: 300 },
    { id: 5, url: "https://github.com/pulls#bottom", lastAccessed: 350 },
    { id: 6, url: "https://github.com/pulls#top", lastAccessed: 200 },
  ];

  const summary = findDuplicateTabs(tabs);
  assert.equal(summary.duplicateGroupCount, 2);
  assert.equal(summary.duplicateCount, 2);
  assert.deepEqual(summary.duplicateTabIds.sort((a, b) => a - b), [2, 6]);
});

test("filterActiveTabs with duplicatesFilterActive isolates duplicate groups and respects windowScope", () => {
  const tabs = [
    { id: 1, windowId: 10, title: "PR New", url: "https://github.com/pr/9", lastAccessed: 900 },
    { id: 2, windowId: 10, title: "Unique", url: "https://example.com", lastAccessed: 800 },
    { id: 3, windowId: 20, title: "PR Old", url: "https://github.com/pr/9", lastAccessed: 700 },
    { id: 4, windowId: 10, title: "Doc A", url: "https://docs.dev/a", lastAccessed: 600 },
    { id: 5, windowId: 10, title: "Doc A Copy", url: "https://docs.dev/a", lastAccessed: 500 },
  ];

  const allDupes = filterActiveTabs({
    allTabs: tabs,
    windowScope: "all",
    selectedGroupId: null,
    mediaFilterActive: false,
    duplicatesFilterActive: true,
    query: "",
  });
  assert.deepEqual(
    allDupes.map((t) => t.id),
    [1, 3, 4, 5],
  );

  // In window 10 alone, PR 9 has only 1 copy, so only Doc A (4, 5) is duplicated.
  const win10Dupes = filterActiveTabs({
    allTabs: tabs,
    windowScope: 10,
    selectedGroupId: null,
    mediaFilterActive: false,
    duplicatesFilterActive: true,
    query: "",
  });
  assert.deepEqual(
    win10Dupes.map((t) => t.id),
    [4, 5],
  );
});
