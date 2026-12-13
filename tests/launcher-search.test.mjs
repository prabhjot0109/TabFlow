import assert from "node:assert/strict";
import test from "node:test";

import {
  flattenBookmarkTree,
  rankBookmarkResults,
} from "../src/background/services/launcher-search.ts";

test("flattenBookmarkTree extracts nested bookmarks with folder paths and skips synthetic root", () => {
  const flat = flattenBookmarkTree([
    {
      id: "0",
      title: "",
      children: [
        {
          id: "1",
          title: "Bookmarks Bar",
          children: [
            {
              id: "10",
              title: "Engineering",
              children: [
                {
                  id: "101",
                  title: "TypeScript Handbook",
                  url: "https://www.typescriptlang.org/docs/",
                  dateAdded: 1200,
                },
                {
                  id: "102",
                  title: "Unsafe Bookmarklet",
                  url: "javascript:alert(1)",
                  dateAdded: 1300,
                },
              ],
            },
          ],
        },
      ],
    },
  ]);

  assert.equal(flat.length, 1);
  assert.equal(flat[0]?.title, "TypeScript Handbook");
  assert.equal(flat[0]?.folderPath, "Bookmarks Bar / Engineering");
});

test("rankBookmarkResults supports multi-word matching across title, URL, and folderPath", () => {
  const bookmarks = flattenBookmarkTree([
    {
      id: "0",
      children: [
        {
          id: "1",
          title: "Work",
          children: [
            {
              id: "11",
              title: "Q4 Planning Notes",
              url: "https://docs.example.com/roadmap",
              dateAdded: 500,
            },
            {
              id: "12",
              title: "Design Tokens",
              url: "https://figma.example.com/tokens",
              dateAdded: 900,
            },
          ],
        },
      ],
    },
  ]);

  const byFolderAndTitle = rankBookmarkResults(bookmarks, "work roadmap", 10);
  assert.equal(byFolderAndTitle.length, 1);
  assert.equal(byFolderAndTitle[0]?.title, "Q4 Planning Notes");
  assert.equal(byFolderAndTitle[0]?.source, "bookmark");
  assert.equal(byFolderAndTitle[0]?.folderPath, "Work");

  const recentOrder = rankBookmarkResults(bookmarks, "", 10);
  assert.equal(recentOrder.length, 2);
  assert.equal(recentOrder[0]?.title, "Design Tokens");
});

test("rankBookmarkResults deduplicates by URL keeping newest dateAdded", () => {
  const results = rankBookmarkResults(
    [
      {
        title: "Old Copy",
        url: "https://example.org/docs",
        folderPath: "Archive",
        dateAdded: 100,
      },
      {
        title: "Fresh Copy",
        url: "https://example.org/docs",
        folderPath: "Active",
        dateAdded: 500,
      },
    ],
    "docs",
    10,
  );

  assert.equal(results.length, 1);
  assert.equal(results[0]?.title, "Fresh Copy");
  assert.equal(results[0]?.folderPath, "Active");
});
