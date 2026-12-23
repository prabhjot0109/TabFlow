import assert from "node:assert/strict";
import test from "node:test";

import {
  cycleWindowScope,
  filterActiveTabs,
  getInitialSelectedIndex,
  getScopedTabs,
  isCrossWindowTab,
  isCurrentActiveTab,
  isTabMediaCandidate,
  shouldShowWindowToggle,
  sortTabsPinnedFirst,
} from "../src/content/input/tab-filter.ts";
import { getGroupColor, withAlpha } from "../src/shared/colors.ts";

const windows = [
  { id: 10, label: "Current Window", shortLabel: "Win 1", isCurrent: true, tabCount: 2 },
  { id: 20, label: "Window 2", shortLabel: "Win 2", isCurrent: false, tabCount: 2 },
];

const sampleTabs = [
  {
    id: 1,
    windowId: 10,
    windowLabel: "Win 1",
    title: "GitHub Dashboard",
    url: "https://github.com/dashboard",
    groupId: -1,
  },
  {
    id: 2,
    windowId: 10,
    windowLabel: "Win 1",
    title: "YouTube Music",
    url: "https://music.youtube.com",
    hasMedia: true,
    isPlaying: true,
    groupId: 100,
  },
  {
    id: 3,
    windowId: 20,
    windowLabel: "Win 2",
    title: "Figma Design System",
    url: "https://figma.com/file/abc",
    groupId: -1,
  },
  {
    id: 4,
    windowId: 20,
    windowLabel: "Win 2",
    title: "GitHub Pull Requests",
    url: "https://github.com/pulls",
    mutedInfo: { muted: true },
    groupId: 200,
  },
];

test("getScopedTabs returns all tabs for all and isolates per windowId", () => {
  assert.deepEqual(
    getScopedTabs(sampleTabs, "all").map((t) => t.id),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    getScopedTabs(sampleTabs, 10).map((t) => t.id),
    [1, 2],
  );
  assert.deepEqual(
    getScopedTabs(sampleTabs, 20).map((t) => t.id),
    [3, 4],
  );
});

test("cycleWindowScope cycles All -> 1 -> 2 -> All", () => {
  assert.equal(cycleWindowScope(windows, "all"), 10);
  assert.equal(cycleWindowScope(windows, 10), 20);
  assert.equal(cycleWindowScope(windows, 20), "all");
  assert.equal(cycleWindowScope([windows[0]], "all"), "all");
});

test("filterActiveTabs defaults to searching all windows and isolates search when a specific window is selected", () => {
  const allSearch = filterActiveTabs({
    allTabs: sampleTabs,
    windowScope: "all",
    selectedGroupId: null,
    mediaFilterActive: false,
    query: "github",
  });
  assert.deepEqual(
    allSearch.map((t) => t.id),
    [1, 4],
  );

  // When switched to window 1 (id 10), only window 1 tabs are visible & searchable
  const win1Search = filterActiveTabs({
    allTabs: sampleTabs,
    windowScope: 10,
    selectedGroupId: null,
    mediaFilterActive: false,
    query: "figma",
  });
  assert.deepEqual(win1Search, []);

  // When switched to window 2 (id 20), window 2 tabs are visible & searchable
  const win2Search = filterActiveTabs({
    allTabs: sampleTabs,
    windowScope: 20,
    selectedGroupId: null,
    mediaFilterActive: false,
    query: "figma",
  });
  assert.deepEqual(
    win2Search.map((t) => t.id),
    [3],
  );
});

test("filterActiveTabs respects group and media filters inside the selected window scope", () => {
  const allMedia = filterActiveTabs({
    allTabs: sampleTabs,
    windowScope: "all",
    selectedGroupId: null,
    mediaFilterActive: true,
    query: "",
  });
  assert.deepEqual(
    allMedia.map((t) => t.id),
    [2, 4],
  );

  const win1Media = filterActiveTabs({
    allTabs: sampleTabs,
    windowScope: 10,
    selectedGroupId: null,
    mediaFilterActive: true,
    query: "",
  });
  assert.deepEqual(
    win1Media.map((t) => t.id),
    [2],
  );

  const win2Group = filterActiveTabs({
    allTabs: sampleTabs,
    windowScope: 20,
    selectedGroupId: 200,
    mediaFilterActive: false,
    query: "",
  });
  assert.deepEqual(
    win2Group.map((t) => t.id),
    [4],
  );
});

test("shouldShowWindowToggle only shows when multiple windows are open in active mode", () => {
  assert.equal(
    shouldShowWindowToggle({
      windows: [windows[0]],
      viewMode: "active",
      historyActive: false,
      webSearchActive: false,
    }),
    false,
  );

  assert.equal(
    shouldShowWindowToggle({
      windows,
      viewMode: "active",
      historyActive: false,
      webSearchActive: false,
    }),
    true,
  );

  assert.equal(
    shouldShowWindowToggle({
      windows,
      viewMode: "recent",
      historyActive: false,
      webSearchActive: false,
    }),
    false,
  );

  assert.equal(
    shouldShowWindowToggle({
      windows,
      viewMode: "active",
      historyActive: true,
      webSearchActive: false,
    }),
    false,
  );
});

test("isTabMediaCandidate and isCrossWindowTab detect media and cross-window tabs", () => {
  assert.equal(isTabMediaCandidate(sampleTabs[0]), false);
  assert.equal(isTabMediaCandidate(sampleTabs[1]), true);
  assert.equal(isTabMediaCandidate(sampleTabs[3]), true);

  assert.equal(isCrossWindowTab(sampleTabs[0], 10), false);
  assert.equal(isCrossWindowTab(sampleTabs[2], 10), true);
  assert.equal(isCrossWindowTab(sampleTabs[2], null), false);
});

test("sortTabsPinnedFirst keeps pinned tabs first in strip order regardless of lastAccessed", () => {
  const tabs = [
    { id: 1, pinned: false, index: 2, lastAccessed: 9000 },
    { id: 2, pinned: true, index: 1, lastAccessed: 1000 },
    { id: 3, pinned: false, index: 3, lastAccessed: 7000 },
    { id: 4, pinned: true, index: 0, lastAccessed: 500 },
  ];

  const sorted = sortTabsPinnedFirst(tabs);
  assert.deepEqual(
    sorted.map((t) => t.id),
    [4, 2, 1, 3],
  );
});

test("getInitialSelectedIndex selects second tab when current tab is first", () => {
  assert.equal(getInitialSelectedIndex([{ id: 10 }, { id: 20 }], 10), 1);
  assert.equal(getInitialSelectedIndex([{ id: 10 }, { id: 20 }], 20), 0);
  assert.equal(getInitialSelectedIndex([{ id: 10 }], 10), 0);
  assert.equal(getInitialSelectedIndex([], 10), 0);
});

test("isCurrentActiveTab marks only the activeTabId when known in multi-window lists", () => {
  const win1Active = { id: 1, active: true };
  const win2Active = { id: 3, active: true };
  const inactive = { id: 2, active: false };

  assert.equal(isCurrentActiveTab(win1Active, 1), true);
  assert.equal(isCurrentActiveTab(win2Active, 1), false);
  assert.equal(isCurrentActiveTab(inactive, 1), false);

  // Fallback when activeTabId is unknown
  assert.equal(isCurrentActiveTab(win1Active, null), true);
  assert.equal(isCurrentActiveTab(inactive, null), false);
});

test("getGroupColor and withAlpha resolve Chrome group colors", () => {
  assert.equal(getGroupColor("blue"), "#8ab4f8");
  assert.equal(withAlpha("#8ab4f8", "26"), "#8ab4f826");
  assert.equal(withAlpha("rebeccapurple", "26"), "rebeccapurple");
});
