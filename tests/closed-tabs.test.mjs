import assert from "node:assert/strict";
import test from "node:test";

import {
  extractSessionClosedItems,
  getRecentlyClosedItems,
  mergeRecentlyClosedItems,
  recordClosedTabById,
  recordLiveTab,
  upsertTrackedClosedTab,
} from "../src/background/services/closed-tabs.ts";
import { formatRelativeTime } from "../src/shared/time.ts";
import { matchTabFields } from "../src/content/input/tab-filter.ts";

test("extractSessionClosedItems converts session lastModified seconds to ms and expands window tabs", () => {
  const extracted = extractSessionClosedItems([
    {
      lastModified: 1700000100,
      tab: {
        sessionId: "s-tab-1",
        title: "MDN Web Docs",
        url: "https://developer.mozilla.org/",
        favIconUrl: "https://developer.mozilla.org/favicon.ico",
      },
    },
    {
      lastModified: 1700000050,
      window: {
        sessionId: "s-win-1",
        tabs: [
          {
            sessionId: "s-win-tab-1",
            title: "Tab A",
            url: "https://a.example.com",
          },
          {
            sessionId: "s-win-tab-2",
            title: "Tab B",
            url: "https://b.example.com",
          },
        ],
      },
    },
  ]);

  assert.equal(extracted.length, 3);
  assert.equal(extracted[0]?.sessionId, "s-tab-1");
  assert.equal(extracted[0]?.closedAt, 1700000100000);
  assert.equal(extracted[1]?.sessionId, "s-win-tab-1");
  assert.equal(extracted[2]?.sessionId, "s-win-tab-2");
});

test("mergeRecentlyClosedItems extends past Chrome's 25-session limit up to 100 and deduplicates URLs", () => {
  const sessions = Array.from({ length: 25 }, (_, i) => ({
    kind: "tab",
    sessionId: `s-${i}`,
    closedAt: 10000 - i,
    title: `Session ${i}`,
    url: `https://example.com/${i}`,
    favIconUrl: "",
  }));

  const tracked = [
    {
      kind: "tab",
      closedAt: 9999,
      title: "Duplicate of Session 0",
      url: "https://example.com/0",
      favIconUrl: "",
    },
    ...Array.from({ length: 30 }, (_, i) => ({
      kind: "tab",
      closedAt: 5000 - i,
      title: `Older Closed ${i}`,
      url: `https://older.example.com/${i}`,
      favIconUrl: "",
    })),
  ];

  const merged = mergeRecentlyClosedItems(sessions, tracked, 100);
  assert.equal(merged.length, 55);
  assert.equal(merged[0]?.sessionId, "s-0");
  assert.equal(merged[25]?.url, "https://older.example.com/0");
  assert.equal(merged[25]?.sessionId, undefined);
});

test("upsertTrackedClosedTab moves re-closed URLs to the front and caps at maxItems", () => {
  let list = [];
  list = upsertTrackedClosedTab(
    list,
    { kind: "tab", closedAt: 10, title: "A", url: "https://a.test", favIconUrl: "" },
    3,
  );
  list = upsertTrackedClosedTab(
    list,
    { kind: "tab", closedAt: 20, title: "B", url: "https://b.test", favIconUrl: "" },
    3,
  );
  list = upsertTrackedClosedTab(
    list,
    { kind: "tab", closedAt: 30, title: "A2", url: "https://a.test", favIconUrl: "" },
    3,
  );

  assert.equal(list.length, 2);
  assert.equal(list[0]?.title, "A2");
  assert.equal(list[1]?.url, "https://b.test");
});

test("formatRelativeTime formats seconds, minutes, hours, and days cleanly", () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(now - 10_000, now), "Just now");
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), "5m ago");
  assert.equal(formatRelativeTime(now - 3 * 3600_000, now), "3h ago");
  assert.equal(formatRelativeTime(now - 2 * 86400_000, now), "2d ago");
  assert.equal(formatRelativeTime(undefined, now), "");
});

test("matchTabFields matches out-of-order multi-word queries across title and URL", () => {
  const res = matchTabFields(
    [
      { text: "Pull Requests · TabFlow", weight: 5 },
      { text: "https://github.com/octocat/TabFlow/pulls", weight: 0 },
    ],
    "github pulls",
  );
  assert.equal(res.match, true);

  const miss = matchTabFields(
    [
      { text: "Pull Requests", weight: 5 },
      { text: "https://github.com/", weight: 0 },
    ],
    "github missingword",
  );
  assert.equal(miss.match, false);
});

test("concurrent recordClosedTabById calls preserve all closed tabs", async () => {
  const sessionStore = {};
  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    storage: {
      session: {
        async get(keys) {
          const out = {};
          for (const key of keys) {
            if (key in sessionStore) out[key] = sessionStore[key];
          }
          return out;
        },
        async set(values) {
          Object.assign(sessionStore, values);
        },
      },
    },
    sessions: {
      async getRecentlyClosed() {
        return [];
      },
    },
  };

  try {
    recordLiveTab({ id: 101, title: "Tab One", url: "https://one.example/" });
    recordLiveTab({ id: 102, title: "Tab Two", url: "https://two.example/" });
    recordLiveTab({ id: 103, title: "Tab Three", url: "https://three.example/" });

    await Promise.all([
      recordClosedTabById(101),
      recordClosedTabById(102),
      recordClosedTabById(103),
    ]);

    const recent = await getRecentlyClosedItems(10);
    const urls = recent.map((item) => item.url);
    assert.ok(urls.includes("https://one.example/"));
    assert.ok(urls.includes("https://two.example/"));
    assert.ok(urls.includes("https://three.example/"));
  } finally {
    globalThis.chrome = prevChrome;
  }
});
