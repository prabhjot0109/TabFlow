import assert from "node:assert/strict";
import test from "node:test";

import {
  filterActiveTabs,
  getRangeTabIds,
  getSleepableInactiveTabIds,
  isTabDiscardable,
} from "../src/content/input/tab-filter.ts";
import { buildCommands, filterCommands } from "../src/content/input/commands.ts";

test("filterActiveTabs fuzzy searches tab group names alongside title and URL", () => {
  const groups = [
    { id: 10, title: "Design Research" },
    { id: 20, title: "Backend API" },
  ];
  const tabs = [
    { id: 1, windowId: 1, title: "Color Contrast", url: "https://webaim.org", groupId: 10 },
    { id: 2, windowId: 1, title: "Postgres Docs", url: "https://www.postgresql.org", groupId: 20 },
    { id: 3, windowId: 1, title: "New Tab", url: "chrome://newtab/", groupId: -1 },
    { id: 4, windowId: 2, title: "Figma Notes", url: "https://figma.com", groupId: 10 },
  ];

  const byGroup = filterActiveTabs({
    allTabs: tabs,
    groups,
    windowScope: "all",
    selectedGroupId: null,
    mediaFilterActive: false,
    query: "research",
  });
  assert.deepEqual(
    byGroup.map((t) => t.id),
    [1, 4],
  );

  // Multi-word query combining group name and tab title
  const combined = filterActiveTabs({
    allTabs: tabs,
    groups,
    windowScope: "all",
    selectedGroupId: null,
    mediaFilterActive: false,
    query: "backend postgres",
  });
  assert.deepEqual(
    combined.map((t) => t.id),
    [2],
  );

  // Respects windowScope
  const scoped = filterActiveTabs({
    allTabs: tabs,
    groups,
    windowScope: 1,
    selectedGroupId: null,
    mediaFilterActive: false,
    query: "design",
  });
  assert.deepEqual(
    scoped.map((t) => t.id),
    [1],
  );
});

test("getRangeTabIds returns contiguous tab IDs forward and backward and falls back cleanly", () => {
  const tabs = [
    { id: 101 },
    { id: 102 },
    { id: 103 },
    { id: undefined },
    { id: 104 },
  ];

  assert.deepEqual(getRangeTabIds(tabs, 101, 103), [101, 102, 103]);
  assert.deepEqual(getRangeTabIds(tabs, 104, 102), [102, 103, 104]);
  assert.deepEqual(getRangeTabIds(tabs, null, 102), [102]);
  assert.deepEqual(getRangeTabIds(tabs, 999, 102), [102]);
  assert.deepEqual(getRangeTabIds(tabs, 101, 999), []);
});

test("isTabDiscardable and getSleepableInactiveTabIds exclude active, discarded, audible, non-tabs, and pinned (for batch)", () => {
  const tabs = [
    { id: 1, active: true, title: "Current" },
    { id: 2, active: false, discarded: false, title: "Background Idle" },
    { id: 3, active: false, discarded: true, title: "Already Sleeping" },
    { id: 4, active: false, audible: true, title: "Playing Audio" },
    { id: 5, active: false, pinned: true, title: "Pinned App" },
    { id: 6, active: false, sessionId: "s1", title: "Closed" },
    { id: 7, active: false, isWebSearch: true, title: "Search" },
    { id: 8, active: false, title: "Matches activeTabId" },
  ];

  assert.equal(isTabDiscardable(tabs[0], 8), false);
  assert.equal(isTabDiscardable(tabs[1], 8), true);
  assert.equal(isTabDiscardable(tabs[2], 8), false);
  assert.equal(isTabDiscardable(tabs[3], 8), false);
  // Single-tab discard allows sleeping an inactive, silent pinned tab
  assert.equal(isTabDiscardable(tabs[4], 8), true);
  assert.equal(isTabDiscardable(tabs[5], 8), false);
  assert.equal(isTabDiscardable(tabs[6], 8), false);
  assert.equal(isTabDiscardable(tabs[7], 8), false);

  // Batch sleep skips pinned tabs to avoid suspending Mail/Chat apps
  assert.deepEqual(getSleepableInactiveTabIds(tabs, 8), [2]);
});

test("buildCommands exposes discard-tab and sleep-inactive-tabs with accurate state and search keywords", () => {
  const activeTab = { id: 1, active: true, title: "Active", url: "https://a.test" };
  const idleTab = { id: 2, active: false, title: "Docs", url: "https://b.test" };
  const sleepingTab = { id: 3, active: false, discarded: true, title: "Old", url: "https://c.test" };

  const commands = buildCommands({
    targetTab: idleTab,
    activeTabs: [activeTab, idleTab, sleepingTab],
    groups: [],
    windows: [{ id: 1, label: "Current Window", shortLabel: "Win 1", isCurrent: true, tabCount: 3 }],
    windowScope: "all",
    activeTabId: 1,
    viewMode: "active",
    layoutViewMode: "grid",
    mediaFilterActive: false,
    duplicatesFilterActive: false,
    selectedGroupId: null,
    historyActive: false,
    webSearchActive: false,
  });

  const byId = new Map(commands.map((c) => [c.id, c]));
  assert.equal(byId.get("discard-tab")?.enabled, true);
  assert.equal(byId.get("discard-tab")?.title, "Discard / Sleep Tab");
  assert.equal(byId.get("sleep-inactive-tabs")?.enabled, true);
  assert.equal(byId.get("sleep-inactive-tabs")?.badge, "1 tab");

  const sleepMatches = filterCommands(commands, ">sleep");
  assert.ok(sleepMatches.some((c) => c.id === "discard-tab"));
  assert.ok(sleepMatches.some((c) => c.id === "sleep-inactive-tabs"));

  const ramMatches = filterCommands(commands, ">ram");
  assert.ok(ramMatches.some((c) => c.id === "sleep-inactive-tabs"));

  // When targeting an already-discarded tab
  const sleepingTargetCommands = buildCommands({
    targetTab: sleepingTab,
    activeTabs: [activeTab, sleepingTab],
    groups: [],
    windows: [],
    windowScope: "all",
    activeTabId: 1,
    viewMode: "active",
    layoutViewMode: "grid",
    mediaFilterActive: false,
    duplicatesFilterActive: false,
    selectedGroupId: null,
    historyActive: false,
    webSearchActive: false,
  });
  const sMap = new Map(sleepingTargetCommands.map((c) => [c.id, c]));
  assert.equal(sMap.get("discard-tab")?.enabled, false);
  assert.equal(sMap.get("discard-tab")?.title, "Tab Already Sleeping");
  assert.equal(sMap.get("sleep-inactive-tabs")?.enabled, false);
});
