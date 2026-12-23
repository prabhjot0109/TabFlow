import type { Group, Tab, WindowInfo } from "../../shared/types.ts";
import { getGroupColor } from "../../shared/colors.ts";
import {
  findDuplicateTabs,
  fuzzyMatch,
  getSleepableInactiveTabIds,
  isTabDiscardable,
  isTabMediaCandidate,
  type WindowScope,
} from "./tab-filter.ts";

export type CommandCategory =
  | "selected-tab"
  | "media"
  | "views-modes"
  | "cleanup"
  | "navigation";

export type BuiltinCommandId =
  | "switch-tab"
  | "copy-url"
  | "duplicate-tab"
  | "toggle-pin"
  | "create-group"
  | "discard-tab"
  | "close-tab"
  | "media-play-pause"
  | "media-mute-toggle"
  | "media-prev-track"
  | "media-next-track"
  | "pause-all-media"
  | "mute-all-media"
  | "toggle-view-mode"
  | "toggle-recent"
  | "open-history"
  | "open-launcher-search"
  | "open-web-search"
  | "cycle-window-scope"
  | "toggle-media-filter"
  | "toggle-duplicates-filter"
  | "close-duplicates"
  | "sleep-inactive-tabs"
  | "clear-filters"
  | "open-shortcuts"
  | "open-command-mode"
  | "cycle-tab-flow"
  | "quick-switch-ref"
  | "arrow-nav-ref"
  | "open-settings";

export type CommandId = BuiltinCommandId | `filter-group:${number}`;

export type CommandIconName =
  | "arrow-right"
  | "copy"
  | "pin"
  | "folder-plus"
  | "close"
  | "play"
  | "pause"
  | "mute"
  | "unmute"
  | "prev"
  | "next"
  | "pause-all"
  | "grid"
  | "list"
  | "history"
  | "clock"
  | "search"
  | "window"
  | "filter"
  | "layers"
  | "sparkles"
  | "keyboard"
  | "terminal"
  | "settings"
  | "group"
  | "moon";

export interface CommandContext {
  targetTab: Tab | null;
  activeTabs: Tab[];
  groups: Group[];
  windows: WindowInfo[];
  windowScope: WindowScope;
  activeTabId: number | null;
  viewMode: "active" | "recent";
  layoutViewMode: "grid" | "list";
  mediaFilterActive: boolean;
  duplicatesFilterActive: boolean;
  selectedGroupId: number | null;
  historyActive: boolean;
  webSearchActive: boolean;
}

export interface ResolvedCommand {
  id: CommandId;
  category: CommandCategory;
  categoryLabel: string;
  cheatSheetGroup?: string;
  title: string;
  subtitle?: string;
  badge?: string;
  groupColor?: string;
  icon: CommandIconName;
  shortcut?: string[];
  keywords: string[];
  enabled: boolean;
  disabledReason?: string;
  showInPalette: boolean;
  showInCheatSheet: boolean;
  isReferenceOnly?: boolean;
  active?: boolean;
  danger?: boolean;
}

export interface CheatSheetSection {
  id: string;
  title: string;
  column: "left" | "right";
  items: ResolvedCommand[];
}

const CATEGORY_LABELS: Record<CommandCategory, string> = {
  "selected-tab": "Selected Tab",
  media: "Media Controls",
  "views-modes": "Views & Modes",
  cleanup: "Cleanup & Filters",
  navigation: "Tab Flow",
};

function getEffectivePlayback(tab: Tab | null): boolean {
  if (!tab) return false;
  return Boolean(tab.isPlaying ?? tab.audible);
}

export function buildCommands(context: CommandContext): ResolvedCommand[] {
  const target = context.targetTab;
  const hasRealTabTarget = Boolean(
    target &&
      typeof target.id === "number" &&
      target.id >= 0 &&
      !target.isWebSearch &&
      !target.sessionId,
  );
  const canActOnOpenTab = context.viewMode === "active" && hasRealTabTarget;
  const canCopyUrl = Boolean(
    target &&
      typeof target.url === "string" &&
      target.url.trim().length > 0 &&
      !target.isWebSearch,
  );

  const isTargetPlaying = getEffectivePlayback(target);
  const isTargetMuted = Boolean(target?.mutedInfo?.muted);
  const mediaTabs = context.activeTabs.filter(isTabMediaCandidate);
  const playingTabs = mediaTabs.filter((tab) => getEffectivePlayback(tab));
  const anyUnmuted = mediaTabs.some((tab) => !tab.mutedInfo?.muted);
  const duplicates = findDuplicateTabs(context.activeTabs, context.activeTabId);
  const canDiscardTarget =
    canActOnOpenTab && isTabDiscardable(target, context.activeTabId);
  const sleepableIds = getSleepableInactiveTabIds(
    context.activeTabs,
    context.activeTabId,
  );

  const hasAnyFilter =
    context.selectedGroupId !== null ||
    context.mediaFilterActive ||
    context.duplicatesFilterActive ||
    context.windowScope !== "all" ||
    context.historyActive ||
    context.webSearchActive;

  const commands: ResolvedCommand[] = [
    // Selected Tab
    {
      id: "switch-tab",
      category: "selected-tab",
      categoryLabel: CATEGORY_LABELS["selected-tab"],
      cheatSheetGroup: "selected-tab",
      title: "Switch to Selected Tab",
      subtitle: target?.title || undefined,
      icon: "arrow-right",
      shortcut: ["Enter"],
      keywords: ["focus", "open", "jump", "activate", "tab"],
      enabled: canActOnOpenTab,
      disabledReason: "Select an open tab",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "copy-url",
      category: "selected-tab",
      categoryLabel: CATEGORY_LABELS["selected-tab"],
      cheatSheetGroup: "selected-tab",
      title: "Copy Selected Tab URL",
      subtitle: target?.url || undefined,
      icon: "copy",
      shortcut: ["Alt", "C"],
      keywords: ["copy", "url", "link", "clipboard", "share"],
      enabled: canCopyUrl,
      disabledReason: "Select an item with a URL",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "duplicate-tab",
      category: "selected-tab",
      categoryLabel: CATEGORY_LABELS["selected-tab"],
      cheatSheetGroup: "selected-tab",
      title: "Duplicate Selected Tab",
      icon: "copy",
      shortcut: ["`"],
      keywords: ["clone", "copy", "duplicate", "backtick"],
      enabled: canActOnOpenTab,
      disabledReason: "Select an open tab",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "toggle-pin",
      category: "selected-tab",
      categoryLabel: CATEGORY_LABELS["selected-tab"],
      cheatSheetGroup: "selected-tab",
      title: target?.pinned ? "Unpin Selected Tab" : "Pin Selected Tab",
      icon: "pin",
      shortcut: ["Alt", "Shift", "P"],
      keywords: ["pin", "unpin", "lock", "keep"],
      enabled: canActOnOpenTab,
      disabledReason: "Select an open tab",
      active: Boolean(target?.pinned),
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "create-group",
      category: "selected-tab",
      categoryLabel: CATEGORY_LABELS["selected-tab"],
      cheatSheetGroup: "selected-tab",
      title: "New Tab Group from Tab",
      icon: "folder-plus",
      shortcut: ["Alt", "G"],
      keywords: ["group", "organize", "tab group", "folder"],
      enabled: canActOnOpenTab,
      disabledReason: "Select an open tab",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "discard-tab",
      category: "selected-tab",
      categoryLabel: CATEGORY_LABELS["selected-tab"],
      title: target?.discarded ? "Tab Already Sleeping" : "Discard / Sleep Tab",
      subtitle: "Unload from RAM to free memory",
      icon: "moon",
      keywords: ["sleep", "discard", "suspend", "freeze", "ram", "memory", "unload"],
      enabled: canDiscardTarget,
      disabledReason: target?.discarded
        ? "Tab is already sleeping"
        : target?.active || target?.id === context.activeTabId
          ? "Cannot sleep the active tab"
          : target?.audible
            ? "Cannot sleep a tab playing audio"
            : "Select an inactive open tab",
      showInPalette: true,
      showInCheatSheet: false,
    },
    {
      id: "close-tab",
      category: "selected-tab",
      categoryLabel: CATEGORY_LABELS["selected-tab"],
      cheatSheetGroup: "selected-tab",
      title: "Close Selected Tab",
      icon: "close",
      shortcut: ["Del"],
      keywords: ["remove", "delete", "kill", "close"],
      enabled: canActOnOpenTab,
      disabledReason: "Select an open tab",
      showInPalette: true,
      showInCheatSheet: true,
      danger: true,
    },

    // Media Controls
    {
      id: "media-play-pause",
      category: "media",
      categoryLabel: CATEGORY_LABELS.media,
      cheatSheetGroup: "media",
      title: isTargetPlaying ? "Pause Selected Tab" : "Play / Pause Media",
      subtitle: target?.mediaTitle || undefined,
      icon: isTargetPlaying ? "pause" : "play",
      shortcut: ["Alt", "P"],
      keywords: ["audio", "video", "youtube", "spotify", "music", "play", "pause"],
      enabled: canActOnOpenTab,
      disabledReason: "Select an open tab",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "media-mute-toggle",
      category: "media",
      categoryLabel: CATEGORY_LABELS.media,
      cheatSheetGroup: "media",
      title: isTargetMuted ? "Unmute Selected Tab" : "Mute / Unmute Tab",
      icon: isTargetMuted ? "unmute" : "mute",
      shortcut: ["Alt", "M"],
      keywords: ["sound", "silence", "volume", "mute", "unmute"],
      enabled: canActOnOpenTab,
      disabledReason: "Select an open tab",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "media-prev-track",
      category: "media",
      categoryLabel: CATEGORY_LABELS.media,
      cheatSheetGroup: "media",
      title: "Previous Media Track",
      icon: "prev",
      shortcut: ["Alt", "["],
      keywords: ["back", "rewind", "previous", "song", "track"],
      enabled: Boolean(canActOnOpenTab && target?.canPrev),
      disabledReason: "No previous track on selected tab",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "media-next-track",
      category: "media",
      categoryLabel: CATEGORY_LABELS.media,
      cheatSheetGroup: "media",
      title: "Next Media Track",
      icon: "next",
      shortcut: ["Alt", "]"],
      keywords: ["skip", "forward", "next", "song", "track"],
      enabled: Boolean(canActOnOpenTab && target?.canNext),
      disabledReason: "No next track on selected tab",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "pause-all-media",
      category: "media",
      categoryLabel: CATEGORY_LABELS.media,
      title: "Pause All Playing Tabs",
      badge: playingTabs.length > 0 ? `${playingTabs.length} playing` : undefined,
      icon: "pause-all",
      keywords: ["stop", "silence", "pause all", "media"],
      enabled: playingTabs.length > 0,
      disabledReason: "No tabs currently playing",
      showInPalette: true,
      showInCheatSheet: false,
    },
    {
      id: "mute-all-media",
      category: "media",
      categoryLabel: CATEGORY_LABELS.media,
      title: anyUnmuted ? "Mute All Media Tabs" : "Unmute All Media Tabs",
      badge: mediaTabs.length > 0 ? `${mediaTabs.length} media` : undefined,
      icon: anyUnmuted ? "mute" : "unmute",
      keywords: ["silence", "sound", "mute all", "unmute all", "audio"],
      enabled: mediaTabs.length > 0,
      disabledReason: "No active media tabs",
      showInPalette: true,
      showInCheatSheet: false,
    },

    // Views & Modes
    {
      id: "open-command-mode",
      category: "views-modes",
      categoryLabel: CATEGORY_LABELS["views-modes"],
      cheatSheetGroup: "modes",
      title: "Command Palette",
      subtitle: "Search & run any action",
      icon: "terminal",
      shortcut: [">"],
      keywords: ["command", "actions", "palette", "raycast"],
      enabled: true,
      showInPalette: false,
      showInCheatSheet: true,
    },
    {
      id: "open-history",
      category: "views-modes",
      categoryLabel: CATEGORY_LABELS["views-modes"],
      cheatSheetGroup: "modes",
      title: "Tab Back / Forward History",
      subtitle: "Jump through current tab navigation",
      icon: "history",
      shortcut: [";"],
      keywords: ["back", "forward", "navigation", "history", "semicolon"],
      enabled: true,
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "toggle-recent",
      category: "views-modes",
      categoryLabel: CATEGORY_LABELS["views-modes"],
      cheatSheetGroup: "modes",
      title:
        context.viewMode === "recent"
          ? "Back to Opened Tabs"
          : "Recently Closed Tabs",
      subtitle:
        context.viewMode === "recent"
          ? "Return to active open tabs"
          : "Restore a closed tab",
      icon: "clock",
      shortcut: ["."],
      keywords: ["closed", "restore", "reopen", "undo", "recent", "dot"],
      enabled: true,
      active: context.viewMode === "recent",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "open-launcher-search",
      category: "views-modes",
      categoryLabel: CATEGORY_LABELS["views-modes"],
      cheatSheetGroup: "modes",
      title: "Search Bookmarks",
      subtitle: "Type @ followed by your query (optional permission)",
      icon: "search",
      shortcut: ["@"],
      keywords: ["bookmarks", "launcher", "at", "saved", "folders"],
      enabled: context.viewMode === "active",
      disabledReason: "Available in opened tabs view",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "open-web-search",
      category: "views-modes",
      categoryLabel: CATEGORY_LABELS["views-modes"],
      cheatSheetGroup: "modes",
      title: "Search Google",
      subtitle: "Type query and press Tab",
      icon: "search",
      shortcut: ["Tab"],
      keywords: ["google", "web", "internet", "search"],
      enabled: context.viewMode === "active",
      disabledReason: "Available in opened tabs view",
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "cycle-window-scope",
      category: "views-modes",
      categoryLabel: CATEGORY_LABELS["views-modes"],
      cheatSheetGroup: "modes",
      title: "Cycle Window Scope",
      badge:
        context.windows.length > 1
          ? context.windowScope === "all"
            ? `All (${context.windows.length})`
            : context.windows.find((w) => w.id === context.windowScope)
                ?.shortLabel || "Window"
          : undefined,
      icon: "window",
      shortcut: ["Shift", "Tab"],
      keywords: ["window", "scope", "switch window", "multi-window"],
      enabled: context.windows.length > 1 && context.viewMode === "active",
      disabledReason:
        context.windows.length <= 1 ? "Only one window open" : undefined,
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "toggle-view-mode",
      category: "views-modes",
      categoryLabel: CATEGORY_LABELS["views-modes"],
      title:
        context.layoutViewMode === "grid"
          ? "Switch to List View"
          : "Switch to Grid View",
      icon: context.layoutViewMode === "grid" ? "list" : "grid",
      keywords: ["layout", "grid", "list", "compact", "thumbnails", "view"],
      enabled: true,
      showInPalette: true,
      showInCheatSheet: false,
    },

    // Cleanup & Filters
    {
      id: "toggle-media-filter",
      category: "cleanup",
      categoryLabel: CATEGORY_LABELS.cleanup,
      title: context.mediaFilterActive
        ? "Show All Tabs (Clear Media Filter)"
        : "Filter Media Tabs",
      badge: mediaTabs.length > 0 ? `${mediaTabs.length}` : undefined,
      icon: "filter",
      keywords: ["media", "audio", "video", "filter", "playing"],
      enabled:
        context.viewMode === "active" &&
        (mediaTabs.length > 0 || context.mediaFilterActive),
      disabledReason: "No media tabs open",
      active: context.mediaFilterActive,
      showInPalette: true,
      showInCheatSheet: false,
    },
    {
      id: "toggle-duplicates-filter",
      category: "cleanup",
      categoryLabel: CATEGORY_LABELS.cleanup,
      title: context.duplicatesFilterActive
        ? "Show All Tabs (Clear Duplicates Filter)"
        : "Filter Duplicate Tabs",
      badge:
        duplicates.duplicateCount > 0
          ? `${duplicates.duplicateCount} extra`
          : undefined,
      icon: "layers",
      keywords: ["duplicate", "dedupe", "copies", "filter", "cleanup"],
      enabled:
        context.viewMode === "active" &&
        (duplicates.duplicateCount > 0 || context.duplicatesFilterActive),
      disabledReason: "No duplicate tabs found",
      active: context.duplicatesFilterActive,
      showInPalette: true,
      showInCheatSheet: false,
    },
    {
      id: "close-duplicates",
      category: "cleanup",
      categoryLabel: CATEGORY_LABELS.cleanup,
      title: "Close Duplicate Tabs",
      subtitle: "Keep most recently accessed copy",
      badge:
        duplicates.duplicateCount > 0
          ? `${duplicates.duplicateCount} to close`
          : undefined,
      icon: "sparkles",
      keywords: ["close", "deduplicate", "clean", "duplicates", "prune"],
      enabled:
        context.viewMode === "active" && duplicates.duplicateCount > 0,
      disabledReason: "No duplicate tabs to close",
      showInPalette: true,
      showInCheatSheet: false,
      danger: duplicates.duplicateCount > 0,
    },
    {
      id: "sleep-inactive-tabs",
      category: "cleanup",
      categoryLabel: CATEGORY_LABELS.cleanup,
      title: "Sleep Inactive Tabs",
      subtitle: "Unload background unpinned tabs from memory",
      badge:
        sleepableIds.length > 0
          ? `${sleepableIds.length} ${sleepableIds.length === 1 ? "tab" : "tabs"}`
          : undefined,
      icon: "moon",
      keywords: [
        "sleep",
        "discard",
        "inactive",
        "background",
        "memory",
        "ram",
        "suspend",
        "hibernate",
      ],
      enabled: context.viewMode === "active" && sleepableIds.length > 0,
      disabledReason: "No inactive tabs to sleep",
      showInPalette: true,
      showInCheatSheet: false,
    },
    {
      id: "clear-filters",
      category: "cleanup",
      categoryLabel: CATEGORY_LABELS.cleanup,
      title: "Clear Active Filters",
      icon: "close",
      keywords: ["reset", "clear", "all tabs", "unfilter"],
      enabled: hasAnyFilter,
      disabledReason: "No filters active",
      showInPalette: hasAnyFilter,
      showInCheatSheet: false,
    },

    // Navigation & Tab Flow
    {
      id: "arrow-nav-ref",
      category: "navigation",
      categoryLabel: CATEGORY_LABELS.navigation,
      cheatSheetGroup: "navigation",
      title: "Move Selection",
      icon: "grid",
      shortcut: ["↑", "↓", "←", "→"],
      keywords: ["arrows", "navigate", "select"],
      enabled: false,
      isReferenceOnly: true,
      showInPalette: false,
      showInCheatSheet: true,
    },
    {
      id: "cycle-tab-flow",
      category: "navigation",
      categoryLabel: CATEGORY_LABELS.navigation,
      cheatSheetGroup: "navigation",
      title: "Open / Cycle Tab Flow",
      icon: "arrow-right",
      shortcut: ["Alt", "W"],
      keywords: ["cycle", "next", "shortcut"],
      enabled: true,
      isReferenceOnly: true,
      showInPalette: false,
      showInCheatSheet: true,
    },
    {
      id: "quick-switch-ref",
      category: "navigation",
      categoryLabel: CATEGORY_LABELS.navigation,
      cheatSheetGroup: "navigation",
      title: "Quick Switch (Hold Alt)",
      icon: "clock",
      shortcut: ["Alt", "Q"],
      keywords: ["quick switch", "alt tab"],
      enabled: false,
      isReferenceOnly: true,
      showInPalette: false,
      showInCheatSheet: true,
    },
    {
      id: "open-shortcuts",
      category: "navigation",
      categoryLabel: CATEGORY_LABELS.navigation,
      cheatSheetGroup: "navigation",
      title: "Keyboard Shortcuts Cheat-Sheet",
      icon: "keyboard",
      shortcut: ["?"],
      keywords: ["help", "shortcuts", "keys", "cheatsheet"],
      enabled: true,
      showInPalette: true,
      showInCheatSheet: true,
    },
    {
      id: "open-settings",
      category: "navigation",
      categoryLabel: CATEGORY_LABELS.navigation,
      title: "Open Tab Flow Settings",
      subtitle: "Host permissions, cache & capture quality",
      icon: "settings",
      keywords: ["options", "preferences", "permissions", "settings", "config"],
      enabled: true,
      showInPalette: true,
      showInCheatSheet: false,
    },
  ];

  // Add dynamic tab group filters when tab groups are open
  if (context.viewMode === "active" && context.groups.length > 0) {
    const groupCounts = new Map<number, number>();
    for (const tab of context.activeTabs) {
      if (typeof tab.groupId === "number" && tab.groupId !== -1) {
        groupCounts.set(tab.groupId, (groupCounts.get(tab.groupId) || 0) + 1);
      }
    }

    for (const group of context.groups) {
      const count = groupCounts.get(group.id) || 0;
      if (count <= 0) continue;
      const label = group.title?.trim() || "Group";
      const isActive = context.selectedGroupId === group.id;
      commands.push({
        id: `filter-group:${group.id}`,
        category: "cleanup",
        categoryLabel: CATEGORY_LABELS.cleanup,
        title: isActive
          ? `Clear Group Filter: ${label}`
          : `Filter Group: ${label}`,
        badge: `${count} ${count === 1 ? "tab" : "tabs"}`,
        groupColor: getGroupColor(group.color),
        icon: "group",
        keywords: ["group", "filter", label.toLowerCase()],
        enabled: true,
        active: isActive,
        showInPalette: true,
        showInCheatSheet: false,
      });
    }
  }

  return commands;
}

function filterCommandSet(
  candidates: ResolvedCommand[],
  query: string,
): ResolvedCommand[] {
  if (!query) {
    // Keep category order, but put enabled/actionable items ahead of disabled ones within each category
    return [...candidates].sort((a, b) => {
      if (a.category === b.category && a.enabled !== b.enabled) {
        return a.enabled ? -1 : 1;
      }
      return 0;
    });
  }

  const scored: Array<{ cmd: ResolvedCommand; score: number }> = [];
  for (const cmd of candidates) {
    const titleMatch = fuzzyMatch(cmd.title, query);
    const shortcutText = cmd.shortcut ? cmd.shortcut.join("+") : "";
    const shortcutMatch = shortcutText
      ? fuzzyMatch(shortcutText, query)
      : { match: false, score: 0 };
    const keywordScores = cmd.keywords.map((kw) => fuzzyMatch(kw, query));
    const bestKeyword = keywordScores.reduce(
      (best, cur) => (cur.score > best.score ? cur : best),
      { match: false, score: 0 },
    );
    const categoryMatch = fuzzyMatch(cmd.categoryLabel, query);
    const subtitleMatch = cmd.subtitle
      ? fuzzyMatch(cmd.subtitle, query)
      : { match: false, score: 0 };

    const bestScore = Math.max(
      titleMatch.match ? titleMatch.score + 20 : 0,
      bestKeyword.match ? bestKeyword.score + 5 : 0,
      shortcutMatch.match ? shortcutMatch.score : 0,
      categoryMatch.match ? categoryMatch.score - 5 : 0,
      subtitleMatch.match ? subtitleMatch.score - 5 : 0,
    );

    if (
      titleMatch.match ||
      bestKeyword.match ||
      shortcutMatch.match ||
      categoryMatch.match ||
      subtitleMatch.match
    ) {
      scored.push({ cmd, score: bestScore });
    }
  }

  scored.sort((a, b) => {
    if (a.cmd.enabled !== b.cmd.enabled) {
      return a.cmd.enabled ? -1 : 1;
    }
    if (Boolean(a.cmd.isReferenceOnly) !== Boolean(b.cmd.isReferenceOnly)) {
      return a.cmd.isReferenceOnly ? 1 : -1;
    }
    return b.score - a.score;
  });

  return scored.map((entry) => entry.cmd);
}

export function filterCommands(
  commands: ResolvedCommand[],
  rawInput: string,
): ResolvedCommand[] {
  const paletteCommands = commands.filter((cmd) => cmd.showInPalette);
  const query = rawInput.replace(/^\s*>/, "").trim();
  return filterCommandSet(paletteCommands, query);
}

export function filterPopoverCommands(
  commands: ResolvedCommand[],
  rawInput: string,
): ResolvedCommand[] {
  const popoverCommands = commands.filter(
    (cmd) =>
      (cmd.showInPalette || cmd.showInCheatSheet) &&
      cmd.id !== "open-shortcuts",
  );
  return filterCommandSet(popoverCommands, rawInput.trim());
}

export function getCheatSheetSections(
  commands: ResolvedCommand[],
): CheatSheetSection[] {
  const cheatItems = commands.filter((cmd) => cmd.showInCheatSheet);
  const byGroup = (group: string) =>
    cheatItems.filter((item) => item.cheatSheetGroup === group);

  const sections: CheatSheetSection[] = [
    {
      id: "selected-tab",
      title: "Selected Tab",
      column: "left",
      items: byGroup("selected-tab"),
    },
    {
      id: "media",
      title: "Media Controls",
      column: "left",
      items: byGroup("media"),
    },
    {
      id: "modes",
      title: "Search & Modes",
      column: "right",
      items: byGroup("modes"),
    },
    {
      id: "navigation",
      title: "Navigation",
      column: "right",
      items: byGroup("navigation"),
    },
  ];

  return sections.filter((section) => section.items.length > 0);
}
