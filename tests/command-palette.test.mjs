import assert from "node:assert/strict";
import test from "node:test";

import {
  buildCommands,
  filterCommands,
  filterPopoverCommands,
  getCheatSheetSections,
} from "../src/content/input/commands.ts";

function makeBaseContext(overrides = {}) {
  const playingTab = {
    id: 1,
    windowId: 10,
    title: "Lo-Fi Beats — YouTube",
    url: "https://www.youtube.com/watch?v=123",
    hasMedia: true,
    isPlaying: true,
    canPrev: true,
    canNext: true,
    mutedInfo: { muted: false },
    groupId: 100,
    lastAccessed: 300,
  };
  const docsTab = {
    id: 2,
    windowId: 10,
    title: "TypeScript Docs",
    url: "https://www.typescriptlang.org/docs/",
    groupId: -1,
    lastAccessed: 200,
  };
  const dupTab = {
    id: 3,
    windowId: 20,
    title: "TypeScript Docs",
    url: "https://www.typescriptlang.org/docs/",
    groupId: -1,
    lastAccessed: 100,
  };

  return {
    targetTab: playingTab,
    activeTabs: [playingTab, docsTab, dupTab],
    groups: [{ id: 100, title: "Focus", color: "blue" }],
    windows: [
      { id: 10, label: "Current Window", shortLabel: "Win 1", isCurrent: true, tabCount: 2 },
      { id: 20, label: "Window 2", shortLabel: "Win 2", isCurrent: false, tabCount: 1 },
    ],
    windowScope: "all",
    activeTabId: 2,
    viewMode: "active",
    layoutViewMode: "grid",
    mediaFilterActive: false,
    duplicatesFilterActive: false,
    selectedGroupId: null,
    historyActive: false,
    webSearchActive: false,
    ...overrides,
  };
}

test("buildCommands reflects selected tab media state, duplicates, view mode, and dynamic groups", () => {
  const commands = buildCommands(makeBaseContext());
  const byId = new Map(commands.map((cmd) => [cmd.id, cmd]));

  assert.equal(byId.get("media-play-pause")?.title, "Pause Selected Tab");
  assert.equal(byId.get("media-mute-toggle")?.title, "Mute / Unmute Tab");
  assert.equal(byId.get("media-prev-track")?.enabled, true);
  assert.equal(byId.get("media-next-track")?.enabled, true);
  assert.equal(byId.get("pause-all-media")?.badge, "1 playing");
  assert.equal(byId.get("close-duplicates")?.enabled, true);
  assert.equal(byId.get("close-duplicates")?.badge, "1 to close");
  assert.equal(byId.get("toggle-view-mode")?.title, "Switch to List View");
  assert.equal(byId.get("toggle-pin")?.title, "Pin Selected Tab");
  assert.equal(byId.get("cycle-window-scope")?.enabled, true);
  assert.equal(byId.get("filter-group:100")?.title, "Filter Group: Focus");
  assert.equal(byId.get("filter-group:100")?.badge, "1 tab");
});

test("buildCommands disables tab-targeted actions when in recent mode and shows unmute when muted", () => {
  const mutedTarget = {
    id: 5,
    title: "Spotify",
    url: "https://open.spotify.com/",
    hasMedia: true,
    isPlaying: false,
    canPrev: false,
    canNext: false,
    pinned: true,
    mutedInfo: { muted: true },
  };

  const activeMuted = buildCommands(
    makeBaseContext({
      targetTab: mutedTarget,
      layoutViewMode: "list",
    }),
  );
  const activeMap = new Map(activeMuted.map((cmd) => [cmd.id, cmd]));
  assert.equal(activeMap.get("media-mute-toggle")?.title, "Unmute Selected Tab");
  assert.equal(activeMap.get("toggle-pin")?.title, "Unpin Selected Tab");
  assert.equal(activeMap.get("media-prev-track")?.enabled, false);
  assert.equal(activeMap.get("toggle-view-mode")?.title, "Switch to Grid View");

  const recentCommands = buildCommands(
    makeBaseContext({
      viewMode: "recent",
      targetTab: null,
    }),
  );
  const recentMap = new Map(recentCommands.map((cmd) => [cmd.id, cmd]));
  assert.equal(recentMap.get("duplicate-tab")?.enabled, false);
  assert.equal(recentMap.get("create-group")?.enabled, false);
  assert.equal(recentMap.get("toggle-recent")?.title, "Back to Opened Tabs");
});

test("filterCommands strips '>' prefix, matches titles/keywords/shortcuts, and ranks enabled commands first", () => {
  const commands = buildCommands(
    makeBaseContext({
      targetTab: {
        id: 2,
        title: "Docs",
        url: "https://example.com",
        canPrev: false,
        canNext: false,
      },
    }),
  );

  const allPalette = filterCommands(commands, ">");
  assert.ok(allPalette.every((cmd) => cmd.showInPalette));
  assert.equal(
    allPalette.some((cmd) => cmd.id === "quick-switch-ref"),
    false,
  );

  const dupMatches = filterCommands(commands, ">dup");
  assert.ok(dupMatches.length >= 2);
  assert.ok(dupMatches.some((cmd) => cmd.id === "duplicate-tab"));
  assert.ok(dupMatches.some((cmd) => cmd.id === "close-duplicates"));

  const shortcutMatch = filterCommands(commands, ">Alt+G");
  assert.equal(shortcutMatch[0]?.id, "create-group");

  const trackMatches = filterCommands(commands, ">track");
  assert.ok(trackMatches.some((cmd) => cmd.id === "media-prev-track"));

  // Enabled commands sort ahead of disabled ones when querying
  const muteMatches = filterCommands(commands, ">media");
  const firstDisabledIdx = muteMatches.findIndex((cmd) => !cmd.enabled);
  const lastEnabledIdx = muteMatches.reduce(
    (last, cmd, idx) => (cmd.enabled ? idx : last),
    -1,
  );
  if (firstDisabledIdx !== -1 && lastEnabledIdx !== -1) {
    assert.ok(lastEnabledIdx < firstDisabledIdx);
  }
});

test("getCheatSheetSections covers all power shortcuts across balanced left and right columns", () => {
  const commands = buildCommands(makeBaseContext());
  const sections = getCheatSheetSections(commands);

  assert.equal(sections.length, 4);
  const leftIds = sections
    .filter((s) => s.column === "left")
    .flatMap((s) => s.items.map((i) => i.id));
  const rightIds = sections
    .filter((s) => s.column === "right")
    .flatMap((s) => s.items.map((i) => i.id));

  assert.ok(leftIds.includes("create-group"));
  assert.ok(leftIds.includes("media-play-pause"));
  assert.ok(leftIds.includes("media-mute-toggle"));
  assert.ok(leftIds.includes("media-prev-track"));
  assert.ok(leftIds.includes("media-next-track"));

  assert.ok(rightIds.includes("open-command-mode"));
  assert.ok(rightIds.includes("open-history"));
  assert.ok(rightIds.includes("open-launcher-search"));
  assert.ok(rightIds.includes("toggle-recent"));
  assert.ok(rightIds.includes("open-shortcuts"));
});

test("filterPopoverCommands exposes searchable shortcuts and actions while excluding self-toggle", () => {
  const commands = buildCommands(makeBaseContext());

  const allPopover = filterPopoverCommands(commands, "");
  assert.equal(
    allPopover.some((cmd) => cmd.id === "open-shortcuts"),
    false,
  );
  assert.ok(allPopover.some((cmd) => cmd.id === "create-group"));
  assert.ok(allPopover.some((cmd) => cmd.id === "quick-switch-ref"));
  assert.ok(allPopover.some((cmd) => cmd.id === "close-duplicates"));

  const altMatches = filterPopoverCommands(commands, "Alt+M");
  assert.equal(altMatches[0]?.id, "media-mute-toggle");

  const dupMatches = filterPopoverCommands(commands, "duplicate");
  assert.ok(dupMatches.some((cmd) => cmd.id === "duplicate-tab"));
  assert.ok(dupMatches.some((cmd) => cmd.id === "close-duplicates"));

  const copyMatches = filterPopoverCommands(commands, "Alt+C");
  assert.equal(copyMatches[0]?.id, "copy-url");
  assert.equal(copyMatches[0]?.enabled, true);

  const recentUrlCommands = buildCommands(
    makeBaseContext({
      viewMode: "recent",
      targetTab: {
        sessionId: "s1",
        title: "Closed Tab",
        url: "https://example.org/page",
      },
    }),
  );
  const recentCopy = recentUrlCommands.find((cmd) => cmd.id === "copy-url");
  assert.equal(recentCopy?.enabled, true);

  const webSearchCommands = buildCommands(
    makeBaseContext({
      targetTab: {
        isWebSearch: true,
        title: "Search Web",
        url: "https://www.google.com/search?q=test",
      },
    }),
  );
  assert.equal(
    webSearchCommands.find((cmd) => cmd.id === "copy-url")?.enabled,
    false,
  );
});
