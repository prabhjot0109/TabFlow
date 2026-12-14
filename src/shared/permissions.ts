export interface OptionalPermissionController {
  hasAccess: () => Promise<boolean>;
  // Must be called directly from a user gesture handler — do not await anything
  // before this, or Chrome rejects the request.
  requestAccess: () => Promise<boolean>;
  revokeAccess: () => Promise<boolean>;
}

export function createOptionalPermission(
  permission: chrome.permissions.Permissions,
  label: string,
): OptionalPermissionController {
  return {
    async hasAccess(): Promise<boolean> {
      try {
        return await chrome.permissions.contains(permission);
      } catch {
        return false;
      }
    },

    async requestAccess(): Promise<boolean> {
      try {
        return await chrome.permissions.request(permission);
      } catch (error) {
        console.warn(`[PERMISSIONS] ${label} request failed:`, error);
        return false;
      }
    },

    async revokeAccess(): Promise<boolean> {
      try {
        return await chrome.permissions.remove(permission);
      } catch (error) {
        console.warn(`[PERMISSIONS] ${label} revoke failed:`, error);
        return false;
      }
    },
  };
}
