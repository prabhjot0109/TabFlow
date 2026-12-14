import { shortcutUsesAlt } from "../../content/input/quick-switch-alt";
import contentScriptPath from "../../content/index.ts?script";
import {
  getErrorMessage,
  isMissingConnectionError,
  isMissingHostPermissionError,
  isProtectedInjectionError,
} from "../utils/chrome-errors";

// executeScript resolves once the file has evaluated, but the content script's
// onMessage listener can register a tick or two later, and on a busy page that
// gap stretches. Poll briefly instead of dropping straight to the popup fallback.
const INJECTION_HANDSHAKE_ATTEMPTS = 6;
const INJECTION_HANDSHAKE_INTERVAL_MS = 25;

export type QuickSwitchArmResult =
  | "cycled"
  | "armed"
  | "uninjectable"
  | "unknown";

async function tryInjectContentScript(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [contentScriptPath],
    });
    return true;
  } catch (injectErr: unknown) {
    const msg = getErrorMessage(injectErr);
    if (isProtectedInjectionError(msg)) {
      console.warn(
        "[INJECT] Cannot inject on this page (protected URL). Try on a regular webpage.",
      );
      return false;
    }

    if (isMissingHostPermissionError(injectErr)) {
      // `activeTab` only covers the tab the switcher was invoked from, so any
      // other tab needs the optional host permission (requested in Options).
      console.warn(
        "[INJECT] No host access for this tab. Enable full site access in Tab Flow's options to reach tabs you haven't opened the switcher from.",
      );
      return false;
    }

    throw injectErr;
  }
}

async function sendMessageAfterInjection<T>(
  tabId: number,
  message: Record<string, unknown>,
): Promise<T | null> {
  for (let attempt = 0; attempt < INJECTION_HANDSHAKE_ATTEMPTS; attempt++) {
    await new Promise((resolve) =>
      setTimeout(resolve, INJECTION_HANDSHAKE_INTERVAL_MS),
    );

    try {
      return (await chrome.tabs.sendMessage(tabId, message)) as T;
    } catch (err: unknown) {
      // Anything other than "not listening yet" will not fix itself by waiting.
      if (!isMissingConnectionError(err)) return null;
    }
  }

  console.warn("[INJECT] Content script did not respond after injection.");
  return null;
}

async function sendMessageWithRetryResponse<T>(
  tabId: number,
  message: Record<string, unknown>,
  retries = 1,
): Promise<T | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  } catch (err: unknown) {
    if (retries > 0 && isMissingConnectionError(err)) {
      try {
        const injected = await tryInjectContentScript(tabId);
        if (!injected) {
          return null;
        }

        return await sendMessageAfterInjection<T>(tabId, message);
      } catch {
        return null;
      }
    }
    throw err;
  }
}

export async function sendMessageWithRetry(
  tabId: number,
  message: Record<string, unknown>,
  retries = 1,
): Promise<boolean> {
  const response = await sendMessageWithRetryResponse(
    tabId,
    message,
    retries,
  );
  return response !== null;
}

export async function isQuickSwitchAltCommand(): Promise<boolean> {
  try {
    if (typeof chrome === "undefined" || !chrome.commands?.getAll) {
      return true;
    }
    const commands = await chrome.commands.getAll();
    const quickSwitchCmd = commands.find((cmd) => cmd.name === "quick-switch");
    return shortcutUsesAlt(quickSwitchCmd?.shortcut);
  } catch {
    return true;
  }
}

export async function armOrCycleQuickSwitch(
  tabId: number,
): Promise<QuickSwitchArmResult> {
  try {
    const response = await new Promise<
      { advanced?: boolean } | "timeout" | null
    >((resolve, reject) => {
      const timer = setTimeout(() => resolve("timeout"), 80);
      chrome.tabs
        .sendMessage(tabId, { action: "quickSwitchCycleIfOpen" })
        .then((res) => {
          clearTimeout(timer);
          resolve(res as { advanced?: boolean } | null);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });

    if (response === "timeout") {
      return "unknown";
    }
    if (response?.advanced) {
      return "cycled";
    }
    return "armed";
  } catch (err: unknown) {
    if (isMissingConnectionError(err)) {
      try {
        const injected = await tryInjectContentScript(tabId);
        return injected ? "armed" : "uninjectable";
      } catch {
        return "uninjectable";
      }
    }
    return "unknown";
  }
}
