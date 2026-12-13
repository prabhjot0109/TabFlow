// ============================================================================
// BOOKMARKS ACCESS (optional, opt-in)
// ============================================================================
// Tab Flow works with zero bookmarks permission at install time.
// Users who want to search their full bookmark tree when no open tab matches
// (or via the `@` prefix) can opt in from the Settings page, because
// chrome.permissions.request requires a user gesture.
// ============================================================================

export const BOOKMARKS_PERMISSION = "bookmarks" as const;

export async function hasBookmarksAccess(): Promise<boolean> {
  try {
    return await chrome.permissions.contains({
      permissions: [BOOKMARKS_PERMISSION],
    });
  } catch {
    return false;
  }
}

// Must be called directly from a user gesture handler — do not await anything
// before this, or Chrome rejects the request.
export async function requestBookmarksAccess(): Promise<boolean> {
  try {
    return await chrome.permissions.request({
      permissions: [BOOKMARKS_PERMISSION],
    });
  } catch (error) {
    console.warn("[PERMISSIONS] Bookmarks access request failed:", error);
    return false;
  }
}

export async function revokeBookmarksAccess(): Promise<boolean> {
  try {
    return await chrome.permissions.remove({
      permissions: [BOOKMARKS_PERMISSION],
    });
  } catch (error) {
    console.warn("[PERMISSIONS] Bookmarks access revoke failed:", error);
    return false;
  }
}
