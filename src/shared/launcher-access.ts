// ============================================================================
// BOOKMARKS ACCESS (optional, opt-in)
// ============================================================================
// Tab Flow works with zero bookmarks permission at install time.
// Users who want to search their full bookmark tree when no open tab matches
// (or via the `@` prefix) can opt in from the Settings page, because
// chrome.permissions.request requires a user gesture.
// ============================================================================

import { createOptionalPermission } from "./permissions.ts";

export const BOOKMARKS_PERMISSION = "bookmarks" as const;

const bookmarksPermission = createOptionalPermission(
  { permissions: [BOOKMARKS_PERMISSION] },
  "Bookmarks access",
);

export const hasBookmarksAccess = bookmarksPermission.hasAccess;
export const requestBookmarksAccess = bookmarksPermission.requestAccess;
export const revokeBookmarksAccess = bookmarksPermission.revokeAccess;
