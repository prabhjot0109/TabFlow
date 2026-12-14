// Safe wrappers around chrome.runtime.sendMessage so callers never leak
// unhandled promise rejections or repeat lastError boilerplate.

export function sendRuntimeMessage<TResponse = { success?: boolean; error?: string }>(
  message: Record<string, unknown>,
): Promise<TResponse | null> {
  return new Promise((resolve) => {
    try {
      if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
        resolve(null);
        return;
      }
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime?.lastError) {
          resolve(null);
          return;
        }
        resolve((response as TResponse | undefined) ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

export function postRuntimeMessage(message: Record<string, unknown>): void {
  try {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      return;
    }
    const maybePromise = chrome.runtime.sendMessage(message, () => {
      if (chrome.runtime?.lastError) {
        // Ignore disconnected/missing receiver errors on fire-and-forget messages.
      }
    }) as unknown;
    if (
      maybePromise &&
      typeof (maybePromise as Promise<unknown>).catch === "function"
    ) {
      (maybePromise as Promise<unknown>).catch(() => {});
    }
  } catch {
    // Ignore runtime send errors.
  }
}
