import assert from "node:assert/strict";
import test from "node:test";

import { releaseTabPayloadState } from "../src/content/memory.ts";

test("releaseTabPayloadState clears tab arrays that can retain screenshots", () => {
  const screenshot = "data:image/jpeg;base64," + "x".repeat(2048);
  const state = {
    allTabs: [{ id: 1, screenshot }, { id: 2, windowId: 20, screenshot }],
    currentTabs: [{ id: 1, screenshot }],
    activeTabs: [{ id: 1, screenshot }],
    filteredTabs: [{ id: 1, screenshot }],
    quickSwitchTabs: [{ id: 1, screenshot }],
    recentItems: [{ sessionId: "abc" }],
    groups: [{ id: 1, title: "Work", color: "blue" }],
    windows: [{ id: 10, label: "Current Window", shortLabel: "Win 1", isCurrent: true, tabCount: 1 }],
    currentWindowId: 10,
    activeTabId: 1,
    windowScope: 20,
    selectedIndex: 4,
    history: {
      active: true,
      backEls: [{}],
      forwardEls: [{}],
      column: "forward",
      index: 2,
    },
    webSearch: {
      active: true,
    },
    launcherSearch: {
      active: true,
      mode: "prefix",
      query: "docs",
      enabled: true,
      loading: true,
      requestSeq: 3,
      results: [{ title: "Docs", url: "https://example.com", source: "bookmark" }],
    },
    shortcutsOpen: true,
    shortcutsCommands: [{ id: "create-group" }],
    shortcutsSelectedIndex: 3,
    commandMode: {
      active: true,
      targetTabId: 1,
      commands: [{ id: "duplicate-tab" }],
      selectedIndex: 2,
    },
  };

  releaseTabPayloadState(state);

  assert.deepEqual(state.allTabs, []);
  assert.deepEqual(state.currentTabs, []);
  assert.deepEqual(state.activeTabs, []);
  assert.deepEqual(state.filteredTabs, []);
  assert.deepEqual(state.quickSwitchTabs, []);
  assert.deepEqual(state.recentItems, []);
  assert.deepEqual(state.groups, []);
  assert.deepEqual(state.windows, []);
  assert.equal(state.currentWindowId, null);
  assert.equal(state.activeTabId, null);
  assert.equal(state.windowScope, "all");
  assert.equal(state.selectedIndex, 0);
  assert.equal(state.history.active, false);
  assert.deepEqual(state.history.backEls, []);
  assert.deepEqual(state.history.forwardEls, []);
  assert.equal(state.history.column, "back");
  assert.equal(state.history.index, 0);
  assert.equal(state.webSearch.active, false);
  assert.equal(state.launcherSearch.active, false);
  assert.equal(state.launcherSearch.mode, "fallback");
  assert.equal(state.launcherSearch.query, "");
  assert.equal(state.launcherSearch.enabled, null);
  assert.equal(state.launcherSearch.loading, false);
  assert.deepEqual(state.launcherSearch.results, []);
  assert.equal(state.shortcutsOpen, false);
  assert.deepEqual(state.shortcutsCommands, []);
  assert.equal(state.shortcutsSelectedIndex, 0);
  assert.equal(state.commandMode.active, false);
  assert.equal(state.commandMode.targetTabId, null);
  assert.deepEqual(state.commandMode.commands, []);
  assert.equal(state.commandMode.selectedIndex, 0);
});
